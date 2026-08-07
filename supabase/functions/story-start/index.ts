/// <reference lib="deno.ns" />
/**
 * POST /functions/v1/story-start
 * { storyId, playerProfileId }
 *
 * Yeni bir hikâye oturumu açar ve sahnenin STATİK açılışını döndürür.
 * İlk sahne AI ile üretilmez: her oyuncu aynı güçlü açılışı görür, maliyet sıfırdır.
 */
import {
  AppError,
  enforceRateLimit,
  errorResponse,
  handleOptions,
  jsonResponse,
  newRequestId,
  requireAuthenticatedUser,
  serviceClient,
} from "../_shared/http.ts";
import { emptyRuntimeState } from "../_shared/story-engine/types.ts";
import { track } from "../_shared/analytics.ts";

Deno.serve(async (request) => {
  const preflight = handleOptions(request);
  if (preflight) return preflight;

  const requestId = newRequestId();
  const admin = serviceClient();

  try {
    const user = await requireAuthenticatedUser(request);
    await enforceRateLimit(admin, user.id, "story-start");

    const body = await request.json();
    const storyId = String(body.storyId ?? "");
    const playerProfileId = String(body.playerProfileId ?? "");

    const { data: story } = await admin
      .from("stories")
      .select("id, slug, version, entry_scene_slug, status, is_premium")
      .eq("id", storyId)
      .eq("status", "published")
      .maybeSingle();

    if (!story) throw new AppError("SESSION_NOT_FOUND", "Hikâye bulunamadı.");

    const { data: profile } = await admin
      .from("player_profiles")
      .select("id")
      .eq("id", playerProfileId)
      .eq("user_id", user.id)
      .maybeSingle();

    if (!profile) throw new AppError("FORBIDDEN", "Oyuncu profili bulunamadı.");

    if (story.is_premium) {
      const { data: entitlement } = await admin
        .from("entitlement_snapshots")
        .select("is_premium, expires_at")
        .eq("user_id", user.id)
        .maybeSingle();
      const active = entitlement?.is_premium &&
        (!entitlement.expires_at || new Date(entitlement.expires_at) > new Date());
      if (!active) {
        throw new AppError("PREMIUM_REQUIRED", "Bu hikâye abonelik gerektiriyor.");
      }
    }

    const { data: entryScene } = await admin
      .from("scenes")
      .select("id, slug, static_opening, episode_id")
      .eq("story_id", storyId)
      .eq("slug", story.entry_scene_slug)
      .maybeSingle();

    // İçerik import'u eksikse burada patlamalı: oyuncuya boş sahne açmaktansa
    // hata döneriz. validate_story_content bunu zaten CI'da yakalar.
    if (!entryScene) {
      throw new AppError("INTERNAL", "Hikâyenin giriş sahnesi bulunamadı.");
    }

    // Aynı hikâye için aktif oturum varsa yenisini açmayız; devam ettiririz.
    const { data: existing } = await admin
      .from("story_sessions")
      .select("id, state_version, turn_number")
      .eq("user_id", user.id)
      .eq("story_id", storyId)
      .eq("status", "active")
      .is("parent_session_id", null)
      .maybeSingle();

    if (existing) {
      return jsonResponse({ sessionId: existing.id, resumed: true, ...existing });
    }

    const { data: session, error } = await admin
      .from("story_sessions")
      .insert({
        user_id: user.id,
        story_id: storyId,
        player_profile_id: playerProfileId,
        current_scene_id: entryScene.id,
        story_version: story.version,
        runtime_state: emptyRuntimeState(),
      })
      .select("id, state_version, turn_number")
      .single();

    if (error) throw error;

    // Statik açılışı mesaj olarak yaz (AI çağrısı yok).
    const opening = (entryScene.static_opening ?? {}) as {
      narration?: string;
      messages?: { characterSlug: string; text: string; emotion?: string }[];
      choices?: unknown[];
    };
    const rows = [];
    if (opening.narration) {
      rows.push({
        session_id: session.id,
        role: "narrator",
        message_type: "narration",
        content: opening.narration,
        sequence_index: 0,
      });
    }
    for (const [index, message] of (opening.messages ?? []).entries()) {
      const { data: character } = await admin
        .from("characters")
        .select("id")
        .eq("story_id", storyId)
        .eq("slug", message.characterSlug)
        .maybeSingle();

      rows.push({
        session_id: session.id,
        role: "character",
        message_type: "dialogue",
        character_id: character?.id ?? null,
        content: message.text,
        metadata: { emotion: message.emotion ?? "neutral" },
        sequence_index: index + 1,
      });
    }
    if (rows.length > 0) await admin.from("story_messages").insert(rows);

    if (entryScene.episode_id) {
      await admin.from("episode_progress").insert({
        session_id: session.id,
        episode_id: entryScene.episode_id,
        status: "in_progress",
        unlocked_at: new Date().toISOString(),
      });
    }

    await track(admin, {
      userId: user.id,
      sessionId: session.id,
      event: "story_started",
      properties: { story_slug: story.slug, is_premium: story.is_premium },
    });

    return jsonResponse({
      sessionId: session.id,
      stateVersion: session.state_version,
      turnNumber: session.turn_number,
      opening,
      suggestedChoices: opening.choices ?? [],
      resumed: false,
    }, 201);
  } catch (error) {
    return errorResponse(error, requestId);
  }
});
