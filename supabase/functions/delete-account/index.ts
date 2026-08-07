/// <reference lib="deno.ns" />
/**
 * POST /functions/v1/delete-account
 *
 * Hesabı ve ona bağlı HER ŞEYİ siler.
 *
 * İstemci kendi auth kaydını silemez (ve silmemelidir) — bu yüzden işlem
 * service_role ile burada yapılır. `auth.users` silindiğinde public
 * tablolardaki satırlar `on delete cascade` ile gider; kalan tek şey
 * kullanıcıya bağlanamayan anonim loglardır (ai_usage_logs.user_id null olur).
 */
import {
  errorResponse,
  handleOptions,
  jsonResponse,
  log,
  newRequestId,
  requireAuthenticatedUser,
  serviceClient,
} from "../_shared/http.ts";

Deno.serve(async (request) => {
  const preflight = handleOptions(request);
  if (preflight) return preflight;

  const requestId = newRequestId();

  try {
    const user = await requireAuthenticatedUser(request);
    const admin = serviceClient();

    // Kullanıcıya bağlı ama cascade edilmeyen kayıtları anonimleştir:
    // maliyet ve moderasyon istatistikleri kimliksiz olarak kalabilir.
    await Promise.all([
      admin.from("ai_usage_logs").update({ user_id: null }).eq("user_id", user.id),
      admin.from("moderation_events").update({ user_id: null }).eq("user_id", user.id),
      admin.from("analytics_events").update({ user_id: null }).eq("user_id", user.id),
    ]);

    const { error } = await admin.auth.admin.deleteUser(user.id);
    if (error) throw error;

    log("info", requestId, { event: "account_deleted" });
    return jsonResponse({ status: "deleted" });
  } catch (error) {
    return errorResponse(error, requestId);
  }
});
