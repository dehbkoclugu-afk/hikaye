/// <reference lib="deno.ns" />
/**
 * Hikâye Defteri uçları.
 *
 *   GET   ?sessionId=…            → defterin tamamı
 *   PATCH { memoryId, action }    → pin | unpin | forget | edit
 *
 * Rakiplerin en büyük şikâyeti hafıza. Bu yüzden hafıza kullanıcıya
 * GÖRÜNÜR ve DÜZELTİLEBİLİR: yanlış kaydedilmiş bir bilgiyi düzeltebilir ya da
 * "bunu unut" diyebilir. Düzeltme geçmişi silinmez, izlenebilir kalır.
 */
import {
  AppError,
  errorResponse,
  handleOptions,
  jsonResponse,
  newRequestId,
  requireAuthenticatedUser,
  serviceClient,
  userClient,
} from "../_shared/http.ts";
import { one, requireOne } from "../_shared/db.ts";

const ACTIONS = ["pin", "unpin", "forget", "edit"];

Deno.serve(async (request) => {
  const preflight = handleOptions(request);
  if (preflight) return preflight;

  const requestId = newRequestId();

  try {
    const user = await requireAuthenticatedUser(request);

    if (request.method === "GET") {
      const sessionId = new URL(request.url).searchParams.get("sessionId");
      if (!sessionId) throw new AppError("INVALID_REQUEST", "sessionId gerekli.");
      return jsonResponse(await buildJournal(user.id, sessionId));
    }

    if (request.method === "PATCH") {
      const body = await request.json();
      const action = String(body.action ?? "");
      if (!ACTIONS.includes(action)) {
        throw new AppError("INVALID_REQUEST", "Geçersiz işlem.");
      }
      if (action === "edit" && !String(body.content ?? "").trim()) {
        throw new AppError("INVALID_REQUEST", "Düzeltilmiş metin boş olamaz.");
      }

      // correct_memory SECURITY DEFINER'dır ama içinde auth.uid() ile sahiplik
      // kontrolü yapar; bu yüzden KULLANICI client'ı ile çağrılır.
      const { data, error } = await userClient(request).rpc("correct_memory", {
        p_memory_id: String(body.memoryId ?? ""),
        p_action: action,
        p_new_content: action === "edit" ? String(body.content).slice(0, 240) : null,
      });

      if (error?.message?.includes("MEMORY_NOT_FOUND")) {
        throw new AppError("SESSION_NOT_FOUND", "Bu anı bulunamadı.");
      }
      if (error) throw error;

      return jsonResponse({ memoryId: data, action });
    }

    throw new AppError("INVALID_REQUEST", "Desteklenmeyen metot.");
  } catch (error) {
    return errorResponse(error, requestId);
  }
});

/**
 * Defter sekmeleri: Senin Hakkında / İlişkiler / Açılan Sırlar / Önemli Anlar.
 *
 * Oyuncunun özel iç düşünceleri ("player" kapsamı) burada gösterilir —
 * kullanıcı kendi hafızasını görebilmelidir. Karakterlere giden filtre
 * ayrıdır (knowledge-resolver).
 */
async function buildJournal(userId: string, sessionId: string) {
  const admin = serviceClient();

  const { data: session } = await admin
    .from("story_sessions")
    .select("id, runtime_state, turn_number, stories(slug)")
    .eq("id", sessionId)
    .eq("user_id", userId)
    .maybeSingle();

  if (!session) throw new AppError("SESSION_NOT_FOUND", "Hikâye oturumu bulunamadı.");

  const [memories, relationships, secrets] = await Promise.all([
    admin
      .from("session_memories")
      .select("id, memory_type, content, importance, is_user_pinned, turn_number, characters(slug)")
      .eq("session_id", sessionId)
      .eq("is_active", true)
      .order("is_user_pinned", { ascending: false })
      .order("importance", { ascending: false })
      .limit(100),
    admin
      .from("relationship_states")
      .select("trust, attraction, respect, resentment, intimacy_stage, characters(slug, base_profile)")
      .eq("session_id", sessionId),
    admin
      .from("story_secrets")
      .select("slug, truth, stories!inner(slug)")
      .eq("stories.slug", requireOne<{ slug: string }>(session.stories, "stories").slug),
  ]);

  const revealed: string[] = session.runtime_state?.revealedSecrets ?? [];

  return {
    sessionId,
    turnNumber: session.turn_number,

    // "Senin hakkında" — oyuncuya dair tercih ve gerçekler.
    aboutPlayer: (memories.data ?? [])
      .filter((m) => ["preference", "fact", "decision"].includes(m.memory_type))
      .map(toJournalEntry),

    importantMoments: (memories.data ?? [])
      .filter((m) => ["romantic_moment", "promise", "conflict", "revelation"].includes(m.memory_type))
      .map(toJournalEntry),

    relationships: (relationships.data ?? []).map((r) => ({
      characterSlug: character(r).slug,
      characterName: character(r).baseProfile?.name,
      // Ham sayı yerine bant: oyunlaştırma hissi romantik tonu bozar.
      trust: toBand(r.trust),
      attraction: toBand(r.attraction),
      resentment: toBand(r.resentment),
      intimacyStage: r.intimacy_stage,
    })),

    // Yalnızca AÇILMIŞ sırlar gösterilir; açılmamışın metni istemciye gitmez.
    secrets: {
      revealed: (secrets.data ?? [])
        .filter((s) => revealed.includes(s.slug))
        .map((s) => ({ slug: s.slug, truth: s.truth })),
      totalCount: (secrets.data ?? []).length,
      revealedCount: revealed.length,
    },

    storyFacts: session.runtime_state?.facts ?? {},
  };
}

/** relationship_states satırındaki gömülü karakter kaydı. */
function character(row: Record<string, unknown>): { slug: string; baseProfile?: { name?: string } } {
  const embedded = one<{ slug: string; base_profile?: { name?: string } }>(row.characters);
  return { slug: embedded?.slug ?? "", baseProfile: embedded?.base_profile };
}

interface MemoryRow {
  id: string;
  memory_type: string;
  content: string;
  is_user_pinned: boolean;
  turn_number: number;
  characters?: unknown;
}

function toJournalEntry(memory: MemoryRow) {
  return {
    id: memory.id,
    type: memory.memory_type,
    content: memory.content,
    isPinned: memory.is_user_pinned,
    characterSlug: one<{ slug: string }>(memory.characters)?.slug ?? null,
    turnNumber: memory.turn_number,
  };
}

function toBand(value: number): string {
  if (value >= 70) return "çok yüksek";
  if (value >= 45) return "yüksek";
  if (value >= 20) return "orta";
  if (value > 0) return "düşük";
  if (value === 0) return "yok";
  return "negatif";
}
