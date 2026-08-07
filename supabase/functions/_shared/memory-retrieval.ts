/// <reference lib="deno.ns" />
import type { SupabaseClient } from "@supabase/supabase-js";

import { selectRelevantMemories } from "./story-engine/memory-selector.ts";
import type { MemoryRecord, StoryContext } from "./story-engine/types.ts";
import { createEmbedding } from "./ai/openai-client.ts";

/**
 * Hafıza getirme.
 *
 * BURASI ÜRÜNÜN ANA VAADİ: "karakter doğru şeyi hatırlar". Skorun %40'ı
 * semantik benzerliktir — yani oyuncunun ŞU ANKİ mesajına anlamca yakın
 * anılar öne çıkar. Bu olmadan hafıza yalnızca "önemli ve yeni olan" demektir;
 * oyuncu beş bölüm önce verdiği sözü sorduğunda o anı geri gelmez.
 *
 * İki yol:
 *   1. Embedding üretilebiliyorsa → pgvector araması (select_relevant_memories)
 *   2. Üretilemiyorsa → TypeScript skorlayıcı (benzerlik bileşeni 0)
 *
 * İkinci yol bir düşüş modudur, varsayılan değil. Embedding çağrısı turn'ün
 * gecikmesine eklenmesin diye moderasyon çağrısıyla PARALEL yapılır.
 */
export interface RetrievedMemories {
  selected: MemoryRecord[];
  pinned: MemoryRecord[];
  usedSemanticSearch: boolean;
}

export async function retrieveMemories(params: {
  admin: SupabaseClient;
  context: StoryContext;
  activeCharacterSlugs: string[];
  queryEmbedding: number[] | null;
  limit?: number;
}): Promise<RetrievedMemories> {
  const { admin, context, activeCharacterSlugs, queryEmbedding, limit = 8 } = params;

  // Sabitlenen anılar her koşulda gelir; kullanıcı "bunu unutma" dediyse
  // semantik skor ne olursa olsun prompt'a girer.
  const pinned = context.memories.filter((m) => m.isUserPinned).slice(0, 3);
  const pinnedIds = new Set(pinned.map((m) => m.id));

  if (queryEmbedding) {
    try {
      const { data, error } = await admin.rpc("select_relevant_memories", {
        p_session_id: context.sessionId,
        p_query_embedding: queryEmbedding,
        p_character_slugs: activeCharacterSlugs,
        p_current_turn: context.turnNumber,
        p_limit: limit + pinned.length,
      });

      if (!error && data && data.length > 0) {
        const byId = new Map(context.memories.map((m) => [m.id, m]));
        const selected = (data as { id: string }[])
          .map((row) => byId.get(row.id))
          .filter((m): m is MemoryRecord => Boolean(m) && !pinnedIds.has(m!.id))
          .slice(0, limit);

        return { selected, pinned, usedSemanticSearch: true };
      }
    } catch {
      // Sessizce düşüş moduna geçeriz: hafıza araması başarısız diye
      // kullanıcının sahnesi düşmemeli.
    }
  }

  const fallback = selectRelevantMemories({
    memories: context.memories,
    queryEmbedding,
    activeCharacterSlugs,
    currentTurn: context.turnNumber,
    limit,
  });

  return {
    selected: fallback.selected,
    pinned: fallback.pinned,
    usedSemanticSearch: false,
  };
}

/**
 * Sorgu embedding'i. Hata YUTULUR: embedding üretilemezse hafıza araması
 * düşüş moduna geçer ama turn devam eder.
 */
export async function embedQuery(params: {
  apiKey: string;
  text: string;
}): Promise<number[] | null> {
  if (!params.text.trim()) return null;

  try {
    return await createEmbedding({
      apiKey: params.apiKey,
      model: Deno.env.get("OPENAI_MODEL_EMBEDDING") ?? "text-embedding-3-small",
      input: params.text,
    });
  } catch {
    return null;
  }
}
