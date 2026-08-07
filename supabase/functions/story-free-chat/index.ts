/// <reference lib="deno.ns" />
/**
 * POST /functions/v1/story-free-chat
 * { sessionId, characterSlug, message }
 *
 * GET  /functions/v1/story-free-chat?sessionId=…&characterSlug=…
 *   → sohbet geçmişi
 *
 * Bölüm dışı serbest sohbet. Ana hikâyeden AYRI çalışır:
 *   - runtime_state değişmez
 *   - beat tetiklenmez, sır açılmaz, metrik oynamaz
 *   - mesajlar story_messages'a YAZILMAZ (turn hattının penceresine sızmasın)
 *
 * Buna rağmen perspektif sınırı aynen geçerlidir: karakter burada da
 * bilmediğini bilemez ve açılmamış sırrı söyleyemez. Yoksa kullanıcı
 * hikâyede kapalı olan bilgiyi sohbette sorup öğrenirdi.
 */
import {
  AppError,
  enforceRateLimit,
  envRecord,
  errorResponse,
  handleOptions,
  jsonResponse,
  log,
  newRequestId,
  requireAuthenticatedUser,
  requireEnv,
  serviceClient,
} from "../_shared/http.ts";
import { enforceStoryAccess, loadStoryContext } from "../_shared/context-loader.ts";
import {
  detectSecretLeak,
  resolveCharacterKnowledge,
} from "../_shared/story-engine/knowledge-resolver.ts";
import { selectRelevantMemories } from "../_shared/story-engine/memory-selector.ts";
import {
  buildFreeChatPrompt,
  type FreeChatMessage,
  safeFreeChatReply,
  validateFreeChatReply,
} from "../_shared/prompts/free-chat-prompt.ts";
import { loadModelConfig } from "../_shared/ai/model-router.ts";
import { OpenAIError } from "../_shared/ai/openai-client.ts";
import { decideSafety, moderateText, quickLocalCheck } from "../_shared/ai/moderation.ts";
import { one } from "../_shared/db.ts";
import { track } from "../_shared/analytics.ts";

Deno.serve(async (request) => {
  const preflight = handleOptions(request);
  if (preflight) return preflight;

  const requestId = newRequestId();
  const admin = serviceClient();

  try {
    const user = await requireAuthenticatedUser(request);

    if (request.method === "GET") {
      const url = new URL(request.url);
      return jsonResponse(
        await loadHistory(
          admin,
          user.id,
          url.searchParams.get("sessionId") ?? "",
          url.searchParams.get("characterSlug") ?? "",
        ),
      );
    }

    const body = await request.json();
    const sessionId = String(body.sessionId ?? "");
    const characterSlug = String(body.characterSlug ?? "");
    const message = String(body.message ?? "").trim().slice(0, 1000);

    if (!sessionId || !characterSlug || !message) {
      throw new AppError("INVALID_REQUEST", "sessionId, characterSlug ve message gerekli.");
    }

    await enforceRateLimit(admin, user.id, "story-turn");

    const local = quickLocalCheck(message);
    if (local.blocked && local.reason !== "EMPTY") {
      throw new AppError("CONTENT_BLOCKED", "Bunu konuşamam. Başka bir şey sor.");
    }

    const context = await loadStoryContext({ admin, userId: user.id, sessionId });

    // Serbest sohbet de günlük kotadan düşer — ücretsiz kullanıcı sınırsız
    // sohbet edip maliyeti patlatmamalı.
    await enforceStoryAccess({ admin, userId: user.id, context });

    const character = context.story.characters.find((c) => c.slug === characterSlug);
    if (!character) throw new AppError("SESSION_NOT_FOUND", "Karakter bulunamadı.");

    const openAiKey = requireEnv("OPENAI_API_KEY");
    const inputModeration = await moderateText({
      apiKey: openAiKey,
      model: Deno.env.get("OPENAI_MODEL_MODERATION") ?? "omni-moderation-latest",
      text: message,
    });
    const decision = decideSafety(inputModeration, "input");
    if (decision.action === "block" || decision.action === "crisis") {
      throw new AppError("CONTENT_BLOCKED", decision.userMessage, {
        flow: decision.action === "crisis" ? "self_harm" : null,
      });
    }

    // Perspektif sınırı sahnedekiyle AYNI fonksiyondan gelir.
    const knowledge = resolveCharacterKnowledge({
      character,
      memories: context.memories,
      secrets: context.story.secrets,
      state: context.runtimeState,
    });

    const memories = selectRelevantMemories({
      memories: context.memories,
      activeCharacterSlugs: [characterSlug],
      currentTurn: context.turnNumber,
      limit: 8,
    });

    const history = await loadHistory(admin, user.id, sessionId, characterSlug);

    const prompt = buildFreeChatPrompt({
      character,
      knowledge,
      memories: [...memories.pinned, ...memories.selected],
      relationship: context.relationships.find((r) => r.characterSlug === characterSlug) ?? null,
      player: context.player,
      state: context.runtimeState,
      secrets: context.story.secrets,
      history: history.messages as FreeChatMessage[],
      playerMessage: message,
      locale: context.locale,
      episodeTitle: context.currentScene.slug,
    });

    // Serbest sohbet ekonomik modelle çalışır: burada canon üretilmiyor,
    // yalnızca karakter tonu korunuyor.
    const models = loadModelConfig(envRecord());
    const config = models.economy;

    let reply: string;
    let repaired = false;

    try {
      reply = await generatePlainReply(openAiKey, config.id, prompt);

      const check = validateFreeChatReply({
        reply,
        secrets: context.story.secrets,
        state: context.runtimeState,
        detectLeak: (text, list, hidden) =>
          detectSecretLeak(text, list, hidden, { ignoreWords: [characterSlug] }),
      });

      if (!check.ok) {
        repaired = true;
        log("warn", requestId, {
          event: "free_chat_leak",
          secrets: check.leakedSecrets,
        });

        reply = await generatePlainReply(openAiKey, config.id, {
          ...prompt,
          user: `${prompt.user}\n\nDÜZELTME: Önceki cevabın açıklamaman gereken bir ` +
            `bilgiyi ima etti. Bu konuya hiç girmeden, kısa bir cevap ver.`,
        });

        const recheck = validateFreeChatReply({
          reply,
          secrets: context.story.secrets,
          state: context.runtimeState,
          detectLeak: (text, list, hidden) =>
            detectSecretLeak(text, list, hidden, { ignoreWords: [characterSlug] }),
        });
        if (!recheck.ok) reply = safeFreeChatReply();
      }
    } catch (error) {
      throw new AppError("AI_GENERATION_FAILED", "Cevap oluşturulamadı. Tekrar dener misin?", {
        canRetry: true,
        code: error instanceof OpenAIError ? error.code : "unknown",
      });
    }

    const characterId = await resolveCharacterId(admin, sessionId, characterSlug);

    await admin.from("free_chat_messages").insert([
      {
        session_id: sessionId,
        character_id: characterId,
        role: "player",
        content: message,
        after_turn_number: context.turnNumber,
      },
      {
        session_id: sessionId,
        character_id: characterId,
        role: "character",
        content: reply,
        after_turn_number: context.turnNumber,
        metadata: { promptVersion: prompt.version, repaired },
      },
    ]);

    await track(admin, {
      userId: user.id,
      sessionId,
      event: "free_chat_message",
      properties: { character_slug: characterSlug, repaired },
    });

    log("info", requestId, { event: "free_chat_reply", repaired });

    return jsonResponse({ reply, characterSlug, repaired });
  } catch (error) {
    return errorResponse(error, requestId);
  }
});

async function resolveCharacterId(
  admin: ReturnType<typeof serviceClient>,
  sessionId: string,
  slug: string,
): Promise<string> {
  const { data } = await admin
    .from("story_sessions")
    .select("stories(characters(id, slug))")
    .eq("id", sessionId)
    .single();

  const story = one<{ characters: { id: string; slug: string }[] }>(data?.stories);
  const character = (story?.characters ?? []).find((c) => c.slug === slug);
  if (!character) throw new AppError("SESSION_NOT_FOUND", "Karakter bulunamadı.");
  return character.id;
}

async function loadHistory(
  admin: ReturnType<typeof serviceClient>,
  userId: string,
  sessionId: string,
  characterSlug: string,
): Promise<{ messages: { role: string; content: string; createdAt: string }[] }> {
  if (!sessionId || !characterSlug) {
    throw new AppError("INVALID_REQUEST", "sessionId ve characterSlug gerekli.");
  }

  const { data: session } = await admin
    .from("story_sessions")
    .select("id")
    .eq("id", sessionId)
    .eq("user_id", userId)
    .maybeSingle();

  if (!session) throw new AppError("SESSION_NOT_FOUND", "Oturum bulunamadı.");

  const { data } = await admin
    .from("free_chat_messages")
    .select("role, content, created_at, characters!inner(slug)")
    .eq("session_id", sessionId)
    .eq("characters.slug", characterSlug)
    .order("created_at")
    .limit(60);

  return {
    messages: (data ?? []).map((m) => ({
      role: m.role as string,
      content: m.content as string,
      createdAt: m.created_at as string,
    })),
  };
}

/** Serbest sohbet düz metin döner; structured output gerekmez. */
async function generatePlainReply(
  apiKey: string,
  model: string,
  prompt: { system: string; developer: string; user: string },
): Promise<string> {
  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      store: false,
      max_output_tokens: 400,
      input: [
        { role: "system", content: prompt.system },
        { role: "developer", content: prompt.developer },
        { role: "user", content: prompt.user },
      ],
    }),
  });

  const body = await response.json();
  if (!response.ok) {
    throw new OpenAIError(
      response.status,
      body?.error?.code ?? "unknown",
      body?.error?.message ?? "",
    );
  }

  const text = body.output_text ??
    body.output?.[0]?.content?.[0]?.text ??
    "";

  if (!text) throw new OpenAIError(502, "empty_output", "Model boş cevap döndürdü");
  return String(text).trim();
}
