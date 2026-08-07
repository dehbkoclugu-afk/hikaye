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

/**
 * Metin içinde sızdırılmaması gereken sır anahtar kelimeleri var mı?
 *
 * İki Türkçeye özgü zorluk var:
 *
 * 1. Sondan eklemeli dil. Sır metninde "tanır" geçerken karakter
 *    "tanıyorum" der; tam eşleşme kaçırır. Bu yüzden kelime KÖKÜ ile
 *    (ilk 4 harf) eşleştiriyoruz.
 *
 * 2. Serbest sohbette karakter BİRİNCİ TEKİL konuşur ve kendi adını
 *    söylemez. Sır metni "Kerem oyuncuyu tanır" derken cevap "seni
 *    tanıyorum" olur — isimler eşleşmeyi düşürür. Bu yüzden `ignoreWords`
 *    ile karakter adları anahtar kelime kümesinden çıkarılır.
 *
 * Bu bir sezgisel kontroldür, kanıt değil: yanlış pozitifin bedeli tek bir
 * yeniden yazma turudur, yanlış negatifin bedeli ise sırrın sızmasıdır.
 * Bu yüzden hassasiyet tarafında hata yapmayı tercih ediyoruz.
 */
export function detectSecretLeak(
  text: string,
  secrets: SecretDefinition[],
  hiddenSlugs: string[],
  options: { ignoreWords?: string[] } = {},
): string[] {
  const lowered = text.toLocaleLowerCase("tr");
  const ignore = new Set(
    (options.ignoreWords ?? []).map((w) => stem(w.toLocaleLowerCase("tr"))),
  );
  const leaked: string[] = [];

  for (const secret of secrets) {
    if (!hiddenSlugs.includes(secret.slug)) continue;

    const keywords = extractKeywords(secret.truth).filter((k) => !ignore.has(k));
    if (keywords.length === 0) continue;

    const hits = keywords.filter((k) => lowered.includes(k)).length;
    if (hits / keywords.length >= LEAK_THRESHOLD) {
      leaked.push(secret.slug);
    }
  }
  return leaked;
}

export const LEAK_THRESHOLD = 0.6;
const STEM_LENGTH = 4;

function extractKeywords(truth: string): string[] {
  return [
    ...new Set(
      truth
        .toLocaleLowerCase("tr")
        .split(/[^\p{L}\p{N}]+/u)
        .filter((word) => word.length >= 5)
        .map(stem),
    ),
  ].slice(0, 6);
}

function stem(word: string): string {
  return word.slice(0, STEM_LENGTH);
}
