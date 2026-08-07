/// <reference lib="deno.ns" />
import type { SupabaseClient } from "@supabase/supabase-js";
import { AppError } from "./http.ts";
import { emptyRuntimeState, type StoryContext, type StoryDefinition } from "./story-engine/types.ts";
import { relationshipsToMetrics } from "./story-engine/effect-applier.ts";
import { one } from "./db.ts";

/**
 * Turn için gereken TÜM veriyi tek yerde toplar.
 * Not: içerik tabloları (beats, secrets, director_config) istemciye kapalıdır;
 * buraya service_role client ile erişilir.
 */
export async function loadStoryContext(params: {
  admin: SupabaseClient;
  userId: string;
  sessionId: string;
  recentMessageLimit?: number;
}): Promise<StoryContext> {
  const { admin, userId, sessionId, recentMessageLimit = 12 } = params;

  const { data: session, error } = await admin
    .from("story_sessions")
    .select("*, stories(*), player_profiles(*), scenes!story_sessions_current_scene_id_fkey(*)")
    .eq("id", sessionId)
    .eq("user_id", userId)
    .maybeSingle();

  if (error) throw error;
  if (!session) throw new AppError("SESSION_NOT_FOUND", "Hikâye oturumu bulunamadı.");

  const storyId = session.story_id as string;

  const [
    characters,
    scenes,
    beats,
    secrets,
    endings,
    relationships,
    memories,
    messages,
    entitlement,
    episodes,
    episodeProgress,
  ] = await Promise.all([
      admin.from("characters").select("*").eq("story_id", storyId),
      admin
        .from("scenes")
        .select("*, episodes(slug)")
        .eq("story_id", storyId)
        .order("order_index"),
      admin.from("story_beats").select("*, scenes!inner(slug, story_id)").eq("scenes.story_id", storyId),
      admin.from("story_secrets").select("*").eq("story_id", storyId),
      admin.from("story_endings").select("*").eq("story_id", storyId),
      admin.from("relationship_states").select("*, characters(slug)").eq("session_id", sessionId),
      admin
        .from("session_memories")
        .select("*")
        .eq("session_id", sessionId)
        .eq("is_active", true)
        .order("importance", { ascending: false })
        .limit(120),
      admin
        .from("story_messages")
        .select("role, message_type, content, characters(slug)")
        .eq("session_id", sessionId)
        .order("created_at", { ascending: false })
        .order("sequence_index", { ascending: false })
        .limit(recentMessageLimit),
      admin.from("entitlement_snapshots").select("*").eq("user_id", userId).maybeSingle(),
      admin.from("episodes").select("*").eq("story_id", storyId).order("order_index"),
      admin
        .from("episode_progress")
        .select("status, episodes(slug)")
        .eq("session_id", sessionId),
    ]);

  const story: StoryDefinition = {
    slug: session.stories.slug,
    version: session.stories.version,
    metrics: session.stories.config?.metrics ?? ["trust", "attraction", "respect", "resentment"],
    entrySceneSlug: session.stories.entry_scene_slug,
    episodes: (episodes.data ?? []).map((e) => ({
      slug: e.slug,
      orderIndex: e.order_index,
      title: e.title,
      isFree: e.is_free,
      unlockCostCrystals: e.unlock_cost_crystals,
    })),
    characters: (characters.data ?? []).map((c) => ({
      slug: c.slug,
      role: c.role,
      isRomanceRoute: c.is_romance_route,
      baseProfile: c.base_profile,
      knowledgeScope: c.knowledge_scope ?? {},
      behaviorRules: c.behavior_rules ?? {},
    })),
    scenes: (scenes.data ?? []).map(mapScene),
    beats: (beats.data ?? []).map((b) => ({
      slug: b.slug,
      sceneSlug: b.scenes.slug,
      description: b.description,
      triggerCondition: b.trigger_condition ?? {},
      effects: b.effects ?? {},
      priority: b.priority,
      isRequired: b.is_required,
    })),
    secrets: (secrets.data ?? []).map((s) => ({
      slug: s.slug,
      truth: s.truth,
      knownBy: s.known_by ?? [],
      revealCondition: s.reveal_condition ?? {},
    })),
    endings: (endings.data ?? []).map((e) => ({
      slug: e.slug,
      title: e.title,
      condition: e.condition ?? {},
      priority: e.priority,
    })),
  };

  const currentScene = story.scenes.find((s) => s.slug === session.scenes.slug);
  if (!currentScene) throw new AppError("INTERNAL", "Sahne içerikte bulunamadı.");

  const relationshipSnapshots = (relationships.data ?? []).map((r) => ({
    characterSlug: r.characters.slug as string,
    trust: r.trust,
    attraction: r.attraction,
    respect: r.respect,
    resentment: r.resentment,
    fear: r.fear,
    intimacyStage: r.intimacy_stage,
  }));

  const runtimeState = {
    ...emptyRuntimeState(),
    ...(session.runtime_state ?? {}),
    // İlişki metrikleri her zaman tablodan tazelenir; jsonb kopyası yalnızca cache'tir.
    relationshipMetrics: relationshipsToMetrics(relationshipSnapshots),
  };

  return {
    sessionId,
    userId,
    storyVersion: session.story_version,
    turnNumber: session.turn_number,
    stateVersion: session.state_version,
    locale: session.player_profiles.locale ?? "tr",
    story,
    currentScene,
    currentSceneId: session.current_scene_id,
    runtimeState,
    relationships: relationshipSnapshots,
    player: {
      name: session.player_profiles.name,
      pronouns: session.player_profiles.pronouns,
      age: session.player_profiles.age,
      occupation: session.player_profiles.occupation,
      personality: session.player_profiles.personality ?? {},
      boundaries: session.player_profiles.boundaries ?? {},
    },
    recentMessages: (messages.data ?? []).reverse().map((m) => ({
      role: m.role,
      characterSlug: one<{ slug: string }>(m.characters)?.slug ?? null,
      content: m.content,
      messageType: m.message_type,
    })),
    memories: (memories.data ?? []).map((m) => ({
      id: m.id,
      content: m.content,
      memoryType: m.memory_type,
      importance: Number(m.importance),
      emotionalWeight: Number(m.emotional_weight),
      visibilityScope: m.visibility_scope ?? ["player"],
      turnNumber: m.turn_number,
      isUserPinned: m.is_user_pinned,
      embedding: null,
    })),
    isPremium: Boolean(entitlement.data?.is_premium) &&
      (!entitlement.data?.expires_at || new Date(entitlement.data.expires_at) > new Date()),
    // Kristalle açılmış bölümler. Abonelik bunları geçersiz kılmaz —
    // kullanıcı ödediğini aboneliği bitince de görebilmeli.
    unlockedEpisodeSlugs: (episodeProgress.data ?? [])
      .filter((row) => ["unlocked", "in_progress", "completed"].includes(row.status as string))
      .map((row) => one<{ slug: string }>(row.episodes)?.slug)
      .filter((slug): slug is string => Boolean(slug)),
  };
}

function mapScene(s: Record<string, unknown>) {
  const config = (s.director_config ?? {}) as Record<string, unknown>;
  return {
    slug: s.slug as string,
    episodeSlug: one<{ slug: string }>(s.episodes)?.slug ?? null,
    sceneType: s.scene_type as "intro" | "dialogue" | "confrontation" | "montage" | "ending",
    orderIndex: s.order_index as number,
    entryCondition: (s.entry_condition ?? {}) as never,
    completionCondition: (s.completion_condition ?? {}) as never,
    directorConfig: {
      location: (config.location as string) ?? "",
      participants: (config.participants as string[]) ?? [],
      openingEmotion: (config.openingEmotion as string) ?? "neutral",
      targetEmotion: (config.targetEmotion as string) ?? "neutral",
      endingEmotion: (config.endingEmotion as string) ?? "neutral",
      minimumTurns: (config.minimumTurns as number) ?? 4,
      maximumTurns: (config.maximumTurns as number) ?? 12,
      requiredBeats: (config.requiredBeats as string[]) ?? [],
      forbiddenReveals: (config.forbiddenReveals as string[]) ?? [],
      nextSceneSlug: (config.nextSceneSlug as string) ?? null,
      nextSceneOptions: (config.nextSceneOptions as string[]) ?? [],
      checkpointLabel: config.checkpointLabel as string | undefined,
    },
    staticOpening: (s.static_opening ?? {}) as never,
  };
}

/**
 * Erişim kontrolü: bölüm ücretsiz mi, kullanıcı abone mi, kotası var mı?
 * İstemciye asla güvenilmez.
 */
export async function enforceStoryAccess(params: {
  admin: SupabaseClient;
  userId: string;
  context: StoryContext;
}): Promise<{ dailyRemaining: number | null }> {
  const { admin, userId, context } = params;

  if (context.isPremium) return { dailyRemaining: null };

  const freeLimit = Number(Deno.env.get("FREE_DAILY_TURNS") ?? 20);
  const { data, error } = await admin.rpc("consume_daily_quota", {
    p_user_id: userId,
    p_counter_key: "story_turn",
    p_limit: freeLimit,
  });

  if (error?.message?.includes("DAILY_QUOTA_EXCEEDED")) {
    throw new AppError(
      "DAILY_QUOTA_EXCEEDED",
      "Bugünlük ücretsiz mesaj hakkın doldu. Yarın devam edebilir ya da abone olabilirsin.",
      { resetsAt: nextUtcMidnight() },
    );
  }
  if (error) throw error;

  return { dailyRemaining: Number(data ?? 0) };
}

function nextUtcMidnight(): string {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)).toISOString();
}
