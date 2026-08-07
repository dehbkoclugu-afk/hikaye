/// <reference lib="deno.ns" />
/**
 * POST /functions/v1/story-episode-unlock
 * { sessionId, episodeSlug }
 *
 * Bir bölümün kilidini kristalle açar.
 *
 * Kurallar:
 *  - Fiyat İSTEMCİDEN alınmaz; içerikten okunur.
 *  - Zaten açık bir bölüm için kristal harcanmaz (çift ödeme koruması).
 *  - Bakiye düşürme ve erişim kaydı ayrı adımlar değil: spend_crystals
 *    atomiktir, kayıt onun ardından yazılır ve hata hâlinde iade edilir.
 */
import {
  AppError,
  errorResponse,
  handleOptions,
  jsonResponse,
  log,
  newRequestId,
  requireAuthenticatedUser,
  serviceClient,
} from "../_shared/http.ts";
import { loadStoryContext } from "../_shared/context-loader.ts";
import { isEpisodeAccessible } from "../_shared/story-engine/episode-resolver.ts";
import { one } from "../_shared/db.ts";
import { track } from "../_shared/analytics.ts";

Deno.serve(async (request) => {
  const preflight = handleOptions(request);
  if (preflight) return preflight;

  const requestId = newRequestId();
  const admin = serviceClient();

  try {
    const user = await requireAuthenticatedUser(request);
    const body = await request.json();
    const sessionId = String(body.sessionId ?? "");
    const episodeSlug = String(body.episodeSlug ?? "");

    if (!sessionId || !episodeSlug) {
      throw new AppError("INVALID_REQUEST", "sessionId ve episodeSlug gerekli.");
    }

    const context = await loadStoryContext({ admin, userId: user.id, sessionId });
    const episode = context.story.episodes.find((e) => e.slug === episodeSlug);
    if (!episode) throw new AppError("SESSION_NOT_FOUND", "Bölüm bulunamadı.");

    // Zaten erişilebilirse kristal harcamayız.
    if (
      isEpisodeAccessible({
        episode,
        unlockedEpisodeSlugs: context.unlockedEpisodeSlugs,
        isPremium: context.isPremium,
      })
    ) {
      return jsonResponse({ episodeSlug, alreadyUnlocked: true, spent: 0 });
    }

    const { data: episodeRow } = await admin
      .from("episodes")
      .select("id, stories!inner(slug)")
      .eq("slug", episodeSlug)
      .eq("stories.slug", context.story.slug)
      .maybeSingle();

    const episodeId = episodeRow?.id as string | undefined;
    if (!episodeId) throw new AppError("SESSION_NOT_FOUND", "Bölüm bulunamadı.");
    void one;

    // Fiyat içerikten gelir; istemcinin gönderdiği değere bakılmaz.
    const { error: spendError } = await admin.rpc("spend_crystals", {
      p_user_id: user.id,
      p_amount: episode.unlockCostCrystals,
      p_source: "bonus_episode",
      p_metadata: { storySlug: context.story.slug, episodeSlug },
    });

    if (spendError?.message?.includes("INSUFFICIENT_CRYSTALS")) {
      throw new AppError("INSUFFICIENT_CRYSTALS", "Bu bölüm için yeterli kristalin yok.", {
        required: episode.unlockCostCrystals,
      });
    }
    if (spendError) throw spendError;

    const { error: progressError } = await admin.from("episode_progress").upsert({
      session_id: sessionId,
      episode_id: episodeId,
      status: "unlocked",
      unlocked_at: new Date().toISOString(),
    }, { onConflict: "session_id,episode_id" });

    if (progressError) {
      // Kayıt yazılamadıysa kristali İADE ederiz: kullanıcı ödeyip
      // bölümü açamamış olmamalı.
      await admin.rpc("credit_crystals", {
        p_user_id: user.id,
        p_amount: episode.unlockCostCrystals,
        p_source: "refund",
        p_external_transaction_id: `${sessionId}:${episodeSlug}:${Date.now()}`,
        p_metadata: { reason: "episode_unlock_failed" },
      });
      throw progressError;
    }

    await track(admin, {
      userId: user.id,
      sessionId,
      event: "episode_unlocked",
      properties: {
        story_slug: context.story.slug,
        episode_slug: episodeSlug,
        cost_crystals: episode.unlockCostCrystals,
      },
    });

    log("info", requestId, {
      event: "episode_unlocked",
      episodeSlug,
      cost: episode.unlockCostCrystals,
    });

    return jsonResponse({
      episodeSlug,
      alreadyUnlocked: false,
      spent: episode.unlockCostCrystals,
    });
  } catch (error) {
    return errorResponse(error, requestId);
  }
});
