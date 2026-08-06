/// <reference lib="deno.ns" />
/**
 * POST /functions/v1/revenuecat-webhook
 *
 * Satın alma gerçeğinin TEK kaynağı budur. İstemcinin bildirdiği satın alma
 * asla doğrudan yetki vermez.
 *
 * Kurallar:
 *  - Authorization header'ı RevenueCat panelinde tanımlı gizli değerle karşılaştırılır.
 *  - Aynı event.id iki kez işlenmez (processed_webhooks).
 *  - Abonelik → entitlement_snapshots
 *  - Tüketilebilir (kristal) → wallets. Kristal ASLA entitlement'a bağlanmaz.
 */
import { jsonResponse, log, newRequestId, requireEnv, serviceClient } from "../_shared/http.ts";

const CRYSTAL_PRODUCTS: Record<string, number> = {
  crystals_100: 100,
  crystals_300: 330,
  crystals_1000: 1200,
};

const SUBSCRIPTION_EVENTS = new Set([
  "INITIAL_PURCHASE",
  "RENEWAL",
  "PRODUCT_CHANGE",
  "UNCANCELLATION",
  "SUBSCRIPTION_EXTENDED",
]);

const REVOCATION_EVENTS = new Set(["EXPIRATION", "REFUND", "SUBSCRIPTION_PAUSED"]);

Deno.serve(async (request) => {
  const requestId = newRequestId();

  if (request.headers.get("Authorization") !== requireEnv("REVENUECAT_WEBHOOK_SECRET")) {
    return jsonResponse({ error: "unauthorized" }, 401);
  }

  const admin = serviceClient();
  const body = await request.json();
  const event = body.event ?? {};
  const eventId = String(event.id ?? "");
  const eventType = String(event.type ?? "");
  const userId = String(event.app_user_id ?? "");

  if (!eventId || !userId) return jsonResponse({ error: "invalid_payload" }, 400);

  // Idempotency: aynı webhook iki kez kristal vermez.
  const { error: dupError } = await admin.from("processed_webhooks").insert({
    provider: "revenuecat",
    event_id: eventId,
    event_type: eventType,
    payload: body,
  });

  if (dupError?.code === "23505") {
    log("info", requestId, { event: "webhook_duplicate", eventId });
    return jsonResponse({ status: "duplicate" });
  }
  if (dupError) throw dupError;

  const productId = String(event.product_id ?? "");

  try {
    if (CRYSTAL_PRODUCTS[productId] !== undefined) {
      await admin.rpc("credit_crystals", {
        p_user_id: userId,
        p_amount: CRYSTAL_PRODUCTS[productId],
        p_source: "purchase",
        p_external_transaction_id: String(event.transaction_id ?? eventId),
        p_metadata: { productId, store: event.store },
      });
    } else if (SUBSCRIPTION_EVENTS.has(eventType)) {
      await admin.from("entitlement_snapshots").upsert({
        user_id: userId,
        is_premium: true,
        entitlement_id: (event.entitlement_ids ?? [])[0] ?? "premium",
        product_id: productId,
        store: event.store,
        period_type: event.period_type,
        expires_at: event.expiration_at_ms
          ? new Date(Number(event.expiration_at_ms)).toISOString()
          : null,
        will_renew: eventType !== "CANCELLATION",
        updated_at: new Date().toISOString(),
      });
    } else if (REVOCATION_EVENTS.has(eventType)) {
      await admin.from("entitlement_snapshots").upsert({
        user_id: userId,
        is_premium: false,
        will_renew: false,
        updated_at: new Date().toISOString(),
      });
    }
    // CANCELLATION: kullanıcı iptal etti ama dönem sonuna kadar premium kalır.
    // Bu yüzden burada erişimi kapatmıyoruz; yalnızca will_renew düşer.

    log("info", requestId, { event: "webhook_processed", eventType, userId });
    return jsonResponse({ status: "ok" });
  } catch (error) {
    // İşlem başarısızsa kaydı sil ki RevenueCat retry'ı işe yarasın.
    await admin
      .from("processed_webhooks")
      .delete()
      .eq("provider", "revenuecat")
      .eq("event_id", eventId);
    log("error", requestId, { event: "webhook_failed", error: String(error) });
    return jsonResponse({ error: "processing_failed" }, 500);
  }
});
