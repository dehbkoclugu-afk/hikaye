import type {
  CharacterDefinition,
  KnowledgeItem,
  MemoryRecord,
  SecretDefinition,
  StoryRuntimeState,
} from "./types.ts";

/**
 * Perspektif sınırlı hafıza: bir karakter YALNIZCA
 *   - kendi tanımında "knowsSecrets" olarak yazılan sırları,
 *   - açığa çıkmış (revealed) sırları,
 *   - visibility_scope'unda kendi slug'ı geçen anıları
 * bilir.
 *
 * Oyuncunun iç düşüncesi (`visibilityScope: ["player"]`) hiçbir karaktere
 * verilmez. Bu fonksiyonun çıktısı doğrudan prompt'a girer; buraya sızan her
 * şey karakterin "bilmemesi gerekeni bilmesi" demektir.
 */
export function resolveCharacterKnowledge(params: {
  character: CharacterDefinition;
  memories: MemoryRecord[];
  secrets: SecretDefinition[];
  state: StoryRuntimeState;
}): KnowledgeItem[] {
  const { character, memories, secrets, state } = params;
  const items: KnowledgeItem[] = [];

  for (const secret of secrets) {
    const knowsInherently =
      secret.knownBy.includes(character.slug) ||
      (character.knowledgeScope.knowsSecrets ?? []).includes(secret.slug);
    const isPublic = state.revealedSecrets.includes(secret.slug);

    if (knowsInherently || isPublic) {
      items.push({
        kind: "secret",
        content: secret.truth,
        source: secret.slug,
      });
    }
  }

  for (const memory of memories) {
    if (memory.visibilityScope.includes(character.slug)) {
      items.push({
        kind: "memory",
        content: memory.content,
        source: memory.id,
      });
    }
  }

  for (const [key, value] of Object.entries(state.facts)) {
    // Gerçekler dünya bilgisidir; herkes bilir.
    items.push({ kind: "fact", content: `${key}: ${value}`, source: key });
  }

  return items;
}

/** Oyuncunun (kullanıcının) gördüğü bilgi kümesi. */
export function resolvePlayerKnowledge(
  memories: MemoryRecord[],
  secrets: SecretDefinition[],
  state: StoryRuntimeState,
): KnowledgeItem[] {
  const items: KnowledgeItem[] = memories
    .filter((m) => m.visibilityScope.includes("player"))
    .map((m) => ({ kind: "memory" as const, content: m.content, source: m.id }));

  for (const secret of secrets) {
    if (state.revealedSecrets.includes(secret.slug) || secret.knownBy.includes("player")) {
      items.push({ kind: "secret", content: secret.truth, source: secret.slug });
    }
  }
  return items;
}

/**
 * Bir sırrın şu anda açığa çıkabilir olup olmadığı.
 * Sahne `forbiddenReveals` listesi her zaman koşulu ezer.
 */
export function canRevealSecret(params: {
  secret: SecretDefinition;
  state: StoryRuntimeState;
  turnNumber: number;
  forbiddenReveals: string[];
  evaluate: (condition: unknown, state: StoryRuntimeState, turn: number) => boolean;
}): boolean {
  const { secret, state, turnNumber, forbiddenReveals, evaluate } = params;
  if (forbiddenReveals.includes(secret.slug)) return false;
  if (state.revealedSecrets.includes(secret.slug)) return false;
  return evaluate(secret.revealCondition, state, turnNumber);
}

/** Metin içinde sızdırılmaması gereken sır anahtar kelimeleri var mı? */
export function detectSecretLeak(
  text: string,
  secrets: SecretDefinition[],
  hiddenSlugs: string[],
): string[] {
  const lowered = text.toLocaleLowerCase("tr");
  const leaked: string[] = [];

  for (const secret of secrets) {
    if (!hiddenSlugs.includes(secret.slug)) continue;
    const keywords = extractKeywords(secret.truth);
    // Sırrın anahtar kelimelerinin çoğunluğu aynı metinde geçiyorsa şüpheli.
    const hits = keywords.filter((k) => lowered.includes(k)).length;
    if (keywords.length > 0 && hits / keywords.length >= 0.6) {
      leaked.push(secret.slug);
    }
  }
  return leaked;
}

function extractKeywords(truth: string): string[] {
  return truth
    .toLocaleLowerCase("tr")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length >= 5)
    .slice(0, 6);
}
