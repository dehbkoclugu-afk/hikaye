/// <reference lib="deno.ns" />
/**
 * POST /functions/v1/story-turn
 *
 * Bir oyuncu girdisini alır, canon'a uygun sahneyi üretir ve tüm sonucu
 * tek transaction içinde kaydeder.
 *
 * İşlem hattı (docs/story-engine.md ile aynı sıra):
 *   1  JWT doğrula
 *   2  İstek şemasını doğrula
 *   3  Rate limit
 *   4  Bağlamı yükle (oturum + içerik + hafıza)
 *   5  Erişim / kota kontrolü
 *   6  Optimistic concurrency
 *   7  Idempotency
 *   8  Girdi moderasyonu
 *   9  Canon context
 *  10  Hafıza seçimi
 *  11  Prompt
 *  12  Pending turn
 *  13  Model çağrısı
 *  14  Şema doğrulaması
 *  15  Canon doğrulaması (+ tek onarım turu)
 *  16  Çıktı moderasyonu
 *  17  Etkilerin deterministik uygulanması
 *  18  Atomik kayıt (RPC)
 *  19  Turn sonrası asenkron işler
 */
import {
  AppError,
  enforceRateLimit,
  errorResponse,
  envRecord,
  handleOptions,
  jsonResponse,
  log,
  newRequestId,
  requireAuthenticatedUser,
  requireEnv,
  serviceClient,
} from "../_shared/http.ts";
import { enforceStoryAccess, loadStoryContext } from "../_shared/context-loader.ts";
import { buildCanonContext } from "../_shared/story-engine/canon-engine.ts";
import { shouldCompactMemory } from "../_shared/story-engine/memory-selector.ts";
import { applyEffectChain } from "../_shared/story-engine/effect-applier.ts";
import { resolveSceneTransition } from "../_shared/story-engine/scene-resolver.ts";
import { resolveEpisodeBoundary } from "../_shared/story-engine/episode-resolver.ts";
import { safeFallbackOutput, validateAgainstCanon } from "../_shared/story-engine/output-validator.ts";
import { InvalidStoryOutputError, type DirectorMode, type PlayerInput, type StoryEffects } from "../_shared/story-engine/types.ts";
import { buildRepairInstruction, buildStoryPrompt } from "../_shared/prompts/prompt-builder.ts";
import { generateStoryTurn, OpenAIError } from "../_shared/ai/openai-client.ts";
import { loadModelConfig, selectModelTier } from "../_shared/ai/model-router.ts";
import { decideSafety, moderateText, quickLocalCheck } from "../_shared/ai/moderation.ts";
import { one } from "../_shared/db.ts";
import { embedQuery, retrieveMemories } from "../_shared/memory-retrieval.ts";
import { latencyBucket, track } from "../_shared/analytics.ts";

const INPUT_TYPES = ["dialogue", "action", "inner_thought", "choice", "director_action"];
const DIRECTOR_MODES = [
  "automatic",
  "stay_in_moment",
  "progress_story",
  "increase_tension",
  "soften_tone",
];

interface StoryTurnRequest {
  sessionId: string;
  idempotencyKey: string;
  input: PlayerInput;
  directorMode: DirectorMode;
  clientStateVersion: number;
}

Deno.serve(async (request) => {
  const preflight = handleOptions(request);
  if (preflight) return preflight;

  const requestId = newRequestId();
  const admin = serviceClient();

  try {
    // 1 ─ kimlik
    const user = await requireAuthenticatedUser(request);

    // 2 ─ istek şeması
    const body = parseRequest(await request.json());

    // 3 ─ rate limit
    await enforceRateLimit(admin, user.id, "story-turn");

    // 7a ─ idempotency: aynı anahtar daha önce tamamlandıysa sonucu döndür
    const existing = await findCompletedTurn(admin, body.sessionId, body.idempotencyKey);
    if (existing) {
      log("info", requestId, { event: "idempotent_replay", turnId: existing.id });
      return jsonResponse(await buildTurnResponse(admin, body.sessionId, existing.id));
    }

    // 4 ─ bağlam
    const context = await loadStoryContext({ admin, userId: user.id, sessionId: body.sessionId });

    // 5 ─ erişim / kota
    const access = await enforceStoryAccess({ admin, userId: user.id, context });

    // 6 ─ optimistic concurrency
    if (body.clientStateVersion !== context.stateVersion) {
      throw new AppError("SESSION_STATE_CONFLICT", "Hikâye başka bir cihazda ilerlemiş.", {
        serverStateVersion: context.stateVersion,
        serverTurnNumber: context.turnNumber,
      });
    }

    // 8 ─ girdi moderasyonu
    const local = quickLocalCheck(body.input.text);
    if (local.blocked && local.reason !== "EMPTY") {
      throw new AppError("CONTENT_BLOCKED", "Bu mesajı hikâyeye taşıyamam. Başka bir yol deneyelim mi?", {
        reason: local.reason,
      });
    }

    const openAiKey = requireEnv("OPENAI_API_KEY");

    // Moderasyon ve sorgu embedding'i PARALEL: ikisi de üretimden önce
    // gerekli, sıraya dizmek turn'e boşuna gecikme ekler.
    const [inputModeration, queryEmbedding] = await Promise.all([
      moderateText({
        apiKey: openAiKey,
        model: Deno.env.get("OPENAI_MODEL_MODERATION") ?? "omni-moderation-latest",
        text: body.input.text,
      }),
      embedQuery({ apiKey: openAiKey, text: body.input.text }),
    ]);

    const inputDecision = decideSafety(inputModeration, "input");

    if (inputDecision.action === "block" || inputDecision.action === "crisis") {
      await admin.from("moderation_events").insert({
        user_id: user.id,
        session_id: body.sessionId,
        direction: "input",
        decision: inputDecision.action,
        categories: inputModeration.categories,
        content_hash: await sha256(body.input.text),
      });
      throw new AppError("CONTENT_BLOCKED", inputDecision.userMessage, {
        flow: inputDecision.action === "crisis" ? "self_harm" : null,
      });
    }

    // 9 ─ canon
    const canon = buildCanonContext(context, body.directorMode);

    // 10 ─ hafıza getirme (semantik arama; embedding yoksa düşüş modu)
    const memories = await retrieveMemories({
      admin,
      context,
      activeCharacterSlugs: canon.activeCharacterSlugs,
      queryEmbedding,
    });

    // 11 ─ prompt
    let prompt = buildStoryPrompt({
      context,
      canon,
      beatPlan: canon.beatPlan,
      memories,
      input: body.input,
      directorMode: body.directorMode,
      repairInstruction:
        inputDecision.action === "rewrite" ? inputDecision.directive : undefined,
    });

    // 12 ─ pending turn
    const turnId = crypto.randomUUID();
    const { error: insertError } = await admin.from("story_turns").insert({
      id: turnId,
      session_id: body.sessionId,
      turn_number: context.turnNumber + 1,
      idempotency_key: body.idempotencyKey,
      input_type: body.input.type,
      player_input: body.input.text,
      director_mode: body.directorMode,
      scene_id: context.currentSceneId,
      status: "pending",
    });
    if (insertError?.code === "23505") {
      // Aynı anahtarla eşzamanlı ikinci istek.
      throw new AppError("IDEMPOTENCY_IN_PROGRESS", "Bu mesaj zaten işleniyor.");
    }
    if (insertError) throw insertError;

    // 13-15 ─ üretim + doğrulama + tek onarım turu
    const models = loadModelConfig(envRecord());
    const tier = selectModelTier({
      isPremiumScene: false,
      isSubscriber: context.isPremium,
      isCanonRepair: false,
      isMemoryExtraction: false,
      sceneType: context.currentScene.sceneType,
    });

    let generation;
    let validation;
    let repairCount = 0;

    try {
      generation = await generateStoryTurn({ apiKey: openAiKey, config: models[tier], prompt });

      try {
        validation = validateAgainstCanon(generation.output, canon, context.story.secrets, {
          strict: true,
        });
      } catch (error) {
        if (!(error instanceof InvalidStoryOutputError)) throw error;

        repairCount = 1;
        log("warn", requestId, {
          event: "canon_repair",
          violations: error.violations.map((v) => v.code),
        });

        prompt = buildStoryPrompt({
          context,
          canon,
          beatPlan: canon.beatPlan,
          memories,
          input: body.input,
          directorMode: body.directorMode,
          repairInstruction: buildRepairInstruction(error.violations),
        });

        const repairTier = selectModelTier({
          isPremiumScene: false,
          isSubscriber: context.isPremium,
          isCanonRepair: true,
          isMemoryExtraction: false,
          sceneType: context.currentScene.sceneType,
        });

        generation = await generateStoryTurn({
          apiKey: openAiKey,
          config: models[repairTier],
          prompt,
        });

        // İkinci deneme de bozuksa: hata verme, güvenli sahneye düş.
        validation = validateAgainstCanon(generation.output, canon, context.story.secrets, {
          strict: false,
        });
        if (validation.violations.some((v) => v.repairable)) {
          log("warn", requestId, { event: "canon_fallback" });
          validation = {
            output: safeFallbackOutput(canon),
            violations: validation.violations,
            droppedProposals: [],
          };
        }
      }
    } catch (error) {
      await admin
        .from("story_turns")
        .update({
          status: "failed",
          failure_code: error instanceof OpenAIError ? error.code : "generation_failed",
        })
        .eq("id", turnId);

      await track(admin, {
        userId: user.id,
        sessionId: body.sessionId,
        event: "turn_failed",
        properties: {
          story_slug: context.story.slug,
          scene_slug: context.currentScene.slug,
          error_code: error instanceof OpenAIError ? error.code : "generation_failed",
          model_tier: tier,
        },
      });

      throw new AppError("AI_GENERATION_FAILED", "Sahne şu an oluşturulamadı. Tekrar dener misin?", {
        canRetry: true,
        requestId,
      });
    }

    // 16 ─ çıktı moderasyonu
    const outputText = [
      validation.output.narration,
      ...validation.output.messages.map((m) => m.text),
    ].join("\n");

    const outputModeration = await moderateText({
      apiKey: openAiKey,
      model: Deno.env.get("OPENAI_MODEL_MODERATION") ?? "omni-moderation-latest",
      text: outputText,
    });
    const outputDecision = decideSafety(outputModeration, "output");
    if (outputDecision.action === "block" || outputDecision.action === "crisis") {
      validation = {
        output: safeFallbackOutput(canon),
        violations: validation.violations,
        droppedProposals: validation.droppedProposals,
      };
      await admin.from("moderation_events").insert({
        user_id: user.id,
        session_id: body.sessionId,
        turn_id: turnId,
        direction: "output",
        decision: outputDecision.action,
        categories: outputModeration.categories,
      });
    }

    // 17 ─ etkiler: önce tetiklenen beat'lerin SABİT etkileri, sonra modelin önerisi
    const output = validation.output;
    const triggeredBeats = canon.beatPlan.readyBeats.filter((b) =>
      output.proposedEffects.completedBeats.includes(b.slug)
    );

    // Sahne uzadıysa zorunlu beat model onaylamasa da uygulanır; aksi hâlde
    // hiçbir şey seçmeyen oyuncu sahneyi kilitleyebilir.
    const forced = canon.beatPlan.forcedBeat;
    const forcedApplied = forced && !triggeredBeats.some((b) => b.slug === forced.slug)
      ? [forced]
      : [];

    const effectChain: StoryEffects[] = [
      ...triggeredBeats.map((b) => b.effects),
      ...forcedApplied.map((b) => b.effects),
      {
        metricChanges: output.proposedEffects.metricChanges,
        setFlags: output.proposedEffects.flagsToSet,
        completeBeats: [
          ...output.proposedEffects.completedBeats,
          ...forcedApplied.map((b) => b.slug),
        ],
        revealSecrets: output.proposedEffects.revealedSecrets,
        setEmotionalPhase: output.sceneControl.emotionalPhase,
        addMemories: output.proposedEffects.memories,
      },
    ];

    const applied = applyEffectChain(context.runtimeState, effectChain);
    applied.runtimeState.sceneTurnNumber += 1;

    // Sahne geçişi motorda yeniden hesaplanır; modelin önerisi bağlayıcı değildir.
    const transition = resolveSceneTransition({
      story: context.story,
      scene: context.currentScene,
      state: applied.runtimeState,
      turnNumber: context.turnNumber + 1,
      pendingRequiredBeats: canon.pendingRequiredBeats.filter(
        (slug) => !applied.runtimeState.completedBeats.includes(slug),
      ),
    });

    const sceneComplete =
      output.sceneControl.shouldCompleteScene && (transition.canComplete || transition.mustComplete);

    // Bölüm sınırı: sıradaki sahne başka bir bölümdeyse kullanıcı burada durur.
    // Kilitliyse sahne geçişi YAPILMAZ — paywall sahnenin ortasında değil,
    // bölüm sonunda gösterilir.
    const episodeBoundary = sceneComplete
      ? resolveEpisodeBoundary({
        story: context.story,
        currentScene: context.currentScene,
        nextSceneSlug: transition.nextSceneSlug,
        unlockedEpisodeSlugs: context.unlockedEpisodeSlugs,
        isPremium: context.isPremium,
      })
      : null;

    const willTransition = sceneComplete && !(episodeBoundary?.isLocked ?? false);

    if (willTransition) applied.runtimeState.sceneTurnNumber = 0;

    // 18 ─ atomik kayıt
    const { error: rpcError } = await admin.rpc("complete_story_turn", {
      p_payload: {
        turnId,
        sessionId: body.sessionId,
        expectedStateVersion: context.stateVersion,
        messages: buildMessageRows(body.input, output),
        runtimeState: applied.runtimeState,
        relationshipChanges: applied.relationshipChanges,
        memories: applied.memories.map((m) => ({
          memoryType: m.memoryType,
          subjectType: m.subjectType ?? "player",
          subjectSlug: m.subjectSlug ?? null,
          content: m.content,
          importance: m.importance ?? 0.5,
          emotionalWeight: m.emotionalWeight ?? 0,
          visibilityScope: m.visibilityScope ?? ["player"],
        })),
        sceneTransition: willTransition ? { nextSceneSlug: transition.nextSceneSlug } : null,
        checkpoint: willTransition
          ? { label: context.currentScene.directorConfig.checkpointLabel ?? "Sahne sonu", isAuto: true }
          : null,
        usage: {
          model: generation.usage.model,
          modelTier: tier,
          promptVersion: prompt.version,
          inputTokens: generation.usage.inputTokens,
          outputTokens: generation.usage.outputTokens,
          cachedTokens: generation.usage.cachedTokens,
          latencyMs: generation.usage.latencyMs,
          estimatedCostUsd: generation.usage.estimatedCostUsd,
          canonRepairCount: repairCount,
        },
      },
    });

    if (rpcError) {
      if (rpcError.message?.includes("SESSION_STATE_CONFLICT")) {
        throw new AppError("SESSION_STATE_CONFLICT", "Hikâye başka bir cihazda ilerlemiş.");
      }
      throw rpcError;
    }

    // 18b ─ bölüm ilerlemesi
    // Bölüm bitti bilgisi state'ten AYRI tutulur: kullanıcı alternatif bir
    // zaman çizgisi açtığında da hangi bölümleri gördüğü korunmalı.
    if (episodeBoundary?.completedEpisode) {
      await markEpisodeCompleted(
        admin,
        body.sessionId,
        context.story.slug,
        episodeBoundary.completedEpisode.slug,
      );
    }
    if (willTransition && episodeBoundary?.nextEpisode) {
      await markEpisodeStarted(
        admin,
        body.sessionId,
        context.story.slug,
        episodeBoundary.nextEpisode.slug,
      );
    }

    // 19 ─ turn sonrası asenkron işler (embedding, hafıza sıkıştırma, analitik)
    await enqueuePostTurnJobs(admin, {
      sessionId: body.sessionId,
      turnId,
      turnNumber: context.turnNumber + 1,
    });

    log("info", requestId, {
      event: "turn_completed",
      tier,
      repairCount,
      latencyMs: generation.usage.latencyMs,
      semanticMemory: memories.usedSemanticSearch,
      dropped: validation.droppedProposals,
    });

    await track(admin, {
      userId: user.id,
      sessionId: body.sessionId,
      event: "turn_completed",
      properties: {
        story_slug: context.story.slug,
        scene_slug: context.currentScene.slug,
        turn_number: context.turnNumber + 1,
        input_type: body.input.type,
        director_mode: body.directorMode,
        model_tier: tier,
        canon_repaired: repairCount > 0,
        semantic_memory: memories.usedSemanticSearch,
        latency_bucket: latencyBucket(generation.usage.latencyMs),
        is_subscriber: context.isPremium,
        dropped_proposals: validation.droppedProposals.length,
      },
    });

    if (episodeBoundary?.completedEpisode) {
      await track(admin, {
        userId: user.id,
        sessionId: body.sessionId,
        event: "episode_completed",
        properties: {
          story_slug: context.story.slug,
          episode_slug: episodeBoundary.completedEpisode.slug,
          next_locked: episodeBoundary.isLocked,
          is_story_end: episodeBoundary.isStoryEnd,
        },
      });
    }

    return jsonResponse({
      turnNumber: context.turnNumber + 1,
      stateVersion: context.stateVersion + 1,
      narration: output.narration,
      messages: output.messages,
      suggestedChoices: output.suggestedChoices,
      relationshipChanges: applied.relationshipChanges,
      sceneTransition: willTransition
        ? { nextSceneSlug: transition.nextSceneSlug, checkpointCreated: true }
        : null,
      // İstemci bölüm sonu ekranını bu bilgiyle açar. Kilitliyse "kilidi aç"
      // seçeneği, değilse "sıradaki bölüm" seçeneği gösterilir.
      episode: episodeBoundary?.crossesBoundary || episodeBoundary?.isStoryEnd
        ? {
          completedTitle: episodeBoundary.completedEpisode?.title ?? null,
          nextTitle: episodeBoundary.nextEpisode?.title ?? null,
          nextSlug: episodeBoundary.nextEpisode?.slug ?? null,
          isLocked: episodeBoundary.isLocked,
          unlockCostCrystals: episodeBoundary.unlockCostCrystals,
          isStoryEnd: episodeBoundary.isStoryEnd,
        }
        : null,
      dailyRemaining: access.dailyRemaining,
    });
  } catch (error) {
    return errorResponse(error, requestId);
  }
});

// ── yardımcılar ─────────────────────────────────────────────────────────────

function parseRequest(raw: unknown): StoryTurnRequest {
  const body = raw as Record<string, unknown>;
  const input = (body.input ?? {}) as Record<string, unknown>;

  const errors: string[] = [];
  if (!isUuid(body.sessionId)) errors.push("sessionId");
  if (!isUuid(body.idempotencyKey)) errors.push("idempotencyKey");
  if (typeof input.type !== "string" || !INPUT_TYPES.includes(input.type)) errors.push("input.type");
  if (typeof input.text !== "string") errors.push("input.text");
  if (typeof body.clientStateVersion !== "number") errors.push("clientStateVersion");

  const directorMode = typeof body.directorMode === "string" && DIRECTOR_MODES.includes(body.directorMode)
    ? (body.directorMode as DirectorMode)
    : "automatic";

  if (errors.length > 0) {
    throw new AppError("INVALID_REQUEST", "Geçersiz istek.", { fields: errors });
  }

  return {
    sessionId: body.sessionId as string,
    idempotencyKey: body.idempotencyKey as string,
    input: {
      type: input.type as PlayerInput["type"],
      text: (input.text as string).trim().slice(0, 2000),
      choiceId: typeof input.choiceId === "string" ? input.choiceId : undefined,
    },
    directorMode,
    clientStateVersion: body.clientStateVersion as number,
  };
}

function buildMessageRows(input: PlayerInput, output: { narration: string; messages: { characterSlug: string; text: string; emotion: string; gesture: string | null }[]; suggestedChoices: unknown[] }) {
  const rows: Record<string, unknown>[] = [];
  let index = 0;

  rows.push({
    role: "player",
    messageType: input.type === "inner_thought" ? "inner_thought" : input.type === "action" ? "narration" : "dialogue",
    content: input.text,
    metadata: { inputType: input.type },
    sequenceIndex: index++,
  });

  if (output.narration.trim()) {
    rows.push({
      role: "narrator",
      messageType: "narration",
      content: output.narration,
      sequenceIndex: index++,
    });
  }

  for (const message of output.messages) {
    rows.push({
      role: "character",
      messageType: "dialogue",
      characterSlug: message.characterSlug,
      content: message.text,
      metadata: { emotion: message.emotion, gesture: message.gesture },
      sequenceIndex: index++,
    });
  }

  return rows;
}

async function findCompletedTurn(admin: ReturnType<typeof serviceClient>, sessionId: string, key: string) {
  const { data } = await admin
    .from("story_turns")
    .select("id, status")
    .eq("session_id", sessionId)
    .eq("idempotency_key", key)
    .eq("status", "completed")
    .maybeSingle();
  return data;
}

async function buildTurnResponse(admin: ReturnType<typeof serviceClient>, sessionId: string, turnId: string) {
  const [{ data: messages }, { data: session }] = await Promise.all([
    admin
      .from("story_messages")
      .select("role, message_type, content, metadata, characters(slug)")
      .eq("turn_id", turnId)
      .order("sequence_index"),
    admin.from("story_sessions").select("turn_number, state_version").eq("id", sessionId).single(),
  ]);

  return {
    replayed: true,
    turnNumber: session?.turn_number ?? 0,
    stateVersion: session?.state_version ?? 0,
    narration: messages?.find((m) => m.message_type === "narration")?.content ?? "",
    messages: (messages ?? [])
      .filter((m) => m.role === "character")
      .map((m) => ({
        characterSlug: one<{ slug: string }>(m.characters)?.slug,
        text: m.content,
        emotion: m.metadata?.emotion ?? "neutral",
        gesture: m.metadata?.gesture ?? null,
      })),
    suggestedChoices: [],
  };
}

async function markEpisodeCompleted(
  admin: ReturnType<typeof serviceClient>,
  sessionId: string,
  storySlug: string,
  episodeSlug: string,
) {
  const episodeId = await findEpisodeId(admin, storySlug, episodeSlug);
  if (!episodeId) return;

  await admin.from("episode_progress").upsert({
    session_id: sessionId,
    episode_id: episodeId,
    status: "completed",
    completed_at: new Date().toISOString(),
  }, { onConflict: "session_id,episode_id" });
}

async function markEpisodeStarted(
  admin: ReturnType<typeof serviceClient>,
  sessionId: string,
  storySlug: string,
  episodeSlug: string,
) {
  const episodeId = await findEpisodeId(admin, storySlug, episodeSlug);
  if (!episodeId) return;

  // Tamamlanmış bir bölümü "in_progress"e DÜŞÜRMEYİZ: kullanıcı alternatif
  // zaman çizgisinde aynı bölüme tekrar girebilir.
  const { data: existing } = await admin
    .from("episode_progress")
    .select("status")
    .eq("session_id", sessionId)
    .eq("episode_id", episodeId)
    .maybeSingle();

  if (existing?.status === "completed") return;

  await admin.from("episode_progress").upsert({
    session_id: sessionId,
    episode_id: episodeId,
    status: "in_progress",
    unlocked_at: new Date().toISOString(),
  }, { onConflict: "session_id,episode_id" });
}

async function findEpisodeId(
  admin: ReturnType<typeof serviceClient>,
  storySlug: string,
  episodeSlug: string,
): Promise<string | null> {
  const { data } = await admin
    .from("episodes")
    .select("id, stories!inner(slug)")
    .eq("slug", episodeSlug)
    .eq("stories.slug", storySlug)
    .maybeSingle();

  return (data?.id as string) ?? null;
}

async function enqueuePostTurnJobs(
  admin: ReturnType<typeof serviceClient>,
  job: { sessionId: string; turnId: string; turnNumber: number },
) {
  // Kuyruk hatası turn'ü DÜŞÜRMEZ: sahne zaten kaydedildi, kullanıcı onu
  // görmeli. PostgREST builder bir Promise değil "thenable"dır; .catch()
  // çağrılamaz, bu yüzden try/catch ile sarılır.
  try {
    await admin.rpc("pgmq_send", {
      queue_name: "memory_embedding",
      msg: { sessionId: job.sessionId, turnId: job.turnId },
    });

    if (shouldCompactMemory(job.turnNumber)) {
      await admin.rpc("pgmq_send", {
        queue_name: "memory_compaction",
        msg: { sessionId: job.sessionId, upToTurn: job.turnNumber },
      });
    }
  } catch (error) {
    console.warn(JSON.stringify({ event: "enqueue_failed", error: String(error) }));
  }
}

function isUuid(value: unknown): boolean {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

async function sha256(text: string): Promise<string> {
  const buffer = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
