/// <reference lib="deno.ns" />
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Analitik.
 *
 * TEK KURAL: kullanıcının serbest metni buraya ASLA girmez. Gönderilen her
 * şey yapılandırılmış ve kişisel içerik barındırmayan alanlardır — olay adı,
 * girdi türü, gecikme kovası, model katmanı.
 *
 * Bu yüzden `track` bir `properties` nesnesi alır ve içinden şüpheli
 * anahtarları temizler. İnsan hatası tek savunma hattı olmamalı.
 */

export const ANALYTICS_EVENTS = [
  "app_opened",
  "onboarding_started",
  "onboarding_completed",
  "story_impression",
  "story_detail_opened",
  "story_started",
  "player_profile_created",
  "scene_started",
  "turn_sent",
  "turn_completed",
  "turn_failed",
  "choice_selected",
  "custom_input_used",
  "director_control_used",
  "memory_pinned",
  "memory_corrected",
  "checkpoint_created",
  "branch_created",
  "scene_completed",
  "episode_completed",
  "episode_unlocked",
  "free_chat_message",
  "story_abandoned",
  "paywall_viewed",
  "purchase_started",
  "purchase_completed",
  "purchase_failed",
  "subscription_restored",
  "canon_issue_reported",
] as const;

export type AnalyticsEvent = (typeof ANALYTICS_EVENTS)[number];

/** Serbest metin taşıma ihtimali olan anahtarlar — sessizce düşürülür. */
const FORBIDDEN_KEYS = [
  "player_input",
  "playerInput",
  "text",
  "message",
  "content",
  "narration",
  "reply",
  "email",
  "name",
];

export async function track(
  admin: SupabaseClient,
  params: {
    userId: string | null;
    sessionId?: string | null;
    event: AnalyticsEvent;
    properties?: Record<string, unknown>;
  },
): Promise<void> {
  try {
    await admin.from("analytics_events").insert({
      user_id: params.userId,
      session_id: params.sessionId ?? null,
      event_name: params.event,
      properties: sanitize(params.properties ?? {}),
    });
  } catch (error) {
    // Analitik yazımı ASLA kullanıcının işlemini düşürmez.
    console.warn(JSON.stringify({ event: "analytics_failed", error: String(error) }));
  }
}

export function sanitize(properties: Record<string, unknown>): Record<string, unknown> {
  const clean: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(properties)) {
    if (FORBIDDEN_KEYS.includes(key)) continue;
    // Uzun metinler de şüphelidir: yapılandırılmış bir alan 120 karakteri
    // geçmez, geçiyorsa muhtemelen kullanıcı metnidir.
    if (typeof value === "string" && value.length > 120) continue;
    clean[key] = value;
  }

  return clean;
}

/**
 * Gecikmeyi kovaya çevirir. Ham milisaniye analitikte gürültüdür; kova
 * "kullanıcı bekledi mi" sorusunu doğrudan cevaplar.
 */
export function latencyBucket(ms: number): string {
  if (ms < 1000) return "under_1s";
  if (ms < 2000) return "1_2s";
  if (ms < 4000) return "2_4s";
  if (ms < 6000) return "4_6s";
  if (ms < 10000) return "6_10s";
  return "over_10s";
}
