/// <reference lib="deno.ns" />
/**
 * POST /functions/v1/analytics-event
 * { events: [{ event, properties, sessionId, clientTs }] }
 *
 * İstemci tarafı olaylar (paywall görüntüleme, hikâye kartı gösterimi,
 * seçenek tıklaması). Sunucu tarafı olaylar kendi uçlarında yazılır.
 *
 * Toplu gönderim: istemci olayları biriktirip tek istekte yollar; her
 * dokunuş için ağ isteği atmak pil ve veri israfıdır.
 */
import {
  AppError,
  errorResponse,
  handleOptions,
  jsonResponse,
  newRequestId,
  requireAuthenticatedUser,
  serviceClient,
} from "../_shared/http.ts";
import { ANALYTICS_EVENTS, sanitize, type AnalyticsEvent } from "../_shared/analytics.ts";

const MAX_BATCH = 50;

Deno.serve(async (request) => {
  const preflight = handleOptions(request);
  if (preflight) return preflight;

  const requestId = newRequestId();

  try {
    const user = await requireAuthenticatedUser(request);
    const body = await request.json();
    const events = Array.isArray(body.events) ? body.events.slice(0, MAX_BATCH) : [];

    if (events.length === 0) {
      throw new AppError("INVALID_REQUEST", "events dizisi gerekli.");
    }

    // Bilinmeyen olay adları SESSİZCE düşürülür, istek reddedilmez:
    // eski bir istemci sürümü yeni sunucuyu hataya düşürmemeli.
    const rows = events
      .filter((e: { event?: string }) =>
        typeof e.event === "string" && ANALYTICS_EVENTS.includes(e.event as AnalyticsEvent)
      )
      .map((e: { event: string; properties?: Record<string, unknown>; sessionId?: string; clientTs?: string }) => ({
        user_id: user.id,
        session_id: e.sessionId ?? null,
        event_name: e.event,
        properties: sanitize(e.properties ?? {}),
        client_ts: e.clientTs ?? null,
      }));

    if (rows.length > 0) {
      await serviceClient().from("analytics_events").insert(rows);
    }

    return jsonResponse({ accepted: rows.length, dropped: events.length - rows.length });
  } catch (error) {
    return errorResponse(error, requestId);
  }
});
