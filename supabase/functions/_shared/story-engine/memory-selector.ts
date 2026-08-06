import type { MemoryRecord } from "./types.ts";

/**
 * Hafıza seçimi. Tüm anıları prompt'a koymayız; skorlayıp keseriz.
 *
 * Ağırlıklar `select_relevant_memories` SQL fonksiyonuyla AYNI olmalıdır.
 * (Embedding varsa DB tarafı kullanılır; burası hem fallback hem test yüzeyidir.)
 */
export const MEMORY_WEIGHTS = {
  similarity: 0.40,
  importance: 0.20,
  emotion: 0.15,
  recency: 0.15,
  characterRelevance: 0.10,
} as const;

export const RECENCY_WINDOW_TURNS = 40;

export interface MemorySelection {
  selected: MemoryRecord[];
  pinned: MemoryRecord[];
  scores: Map<string, number>;
}

export function selectRelevantMemories(params: {
  memories: MemoryRecord[];
  queryEmbedding?: number[] | null;
  activeCharacterSlugs: string[];
  currentTurn: number;
  limit?: number;
  pinnedLimit?: number;
}): MemorySelection {
  const {
    memories,
    queryEmbedding = null,
    activeCharacterSlugs,
    currentTurn,
    limit = 8,
    pinnedLimit = 3,
  } = params;

  const scores = new Map<string, number>();
  const active = memories.filter((m) => m !== undefined);

  for (const memory of active) {
    const similarity =
      queryEmbedding && memory.embedding
        ? cosineSimilarity(queryEmbedding, memory.embedding)
        : 0;

    const recency = Math.max(
      0,
      1 - (currentTurn - memory.turnNumber) / RECENCY_WINDOW_TURNS,
    );

    const relevance = memory.visibilityScope.some((s) => activeCharacterSlugs.includes(s))
      ? 1
      : 0;

    const score =
      similarity * MEMORY_WEIGHTS.similarity +
      memory.importance * MEMORY_WEIGHTS.importance +
      Math.abs(memory.emotionalWeight) * MEMORY_WEIGHTS.emotion +
      recency * MEMORY_WEIGHTS.recency +
      relevance * MEMORY_WEIGHTS.characterRelevance;

    scores.set(memory.id, score);
  }

  const pinned = active
    .filter((m) => m.isUserPinned)
    .sort((a, b) => (scores.get(b.id) ?? 0) - (scores.get(a.id) ?? 0))
    .slice(0, pinnedLimit);

  const pinnedIds = new Set(pinned.map((m) => m.id));

  const selected = active
    .filter((m) => !pinnedIds.has(m.id))
    .sort((a, b) => (scores.get(b.id) ?? 0) - (scores.get(a.id) ?? 0))
    .slice(0, limit);

  return { selected, pinned, scores };
}

/**
 * Bir karaktere verilecek anılar: kapsam dışı olanlar KESİNLİKLE elenir.
 * Bu, prompt'a giren son filtredir.
 */
export function filterMemoriesForCharacter(
  memories: MemoryRecord[],
  characterSlug: string,
): MemoryRecord[] {
  return memories.filter((m) => m.visibilityScope.includes(characterSlug));
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/** Sıkıştırma zamanı geldi mi? (her ~12 turn'de bir kuyruğa iş atılır) */
export const COMPACTION_INTERVAL_TURNS = 12;

export function shouldCompactMemory(turnNumber: number): boolean {
  return turnNumber > 0 && turnNumber % COMPACTION_INTERVAL_TURNS === 0;
}
