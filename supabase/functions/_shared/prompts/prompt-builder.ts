import type {
  CanonContext,
  DirectorMode,
  KnowledgeItem,
  MemoryRecord,
  PlayerInput,
  StoryContext,
} from "../story-engine/types.ts";
import type { BeatPlan } from "../story-engine/beat-resolver.ts";
import { boundaryDirectives } from "../ai/moderation.ts";

/**
 * Prompt sürümü. Her değişiklikte artırılır ve her turn ile birlikte loglanır.
 * Eval seti geçmeden production'a çıkmaz.
 */
export const PROMPT_VERSION = "story_turn_v1.0.0";

export interface BuiltPrompt {
  system: string;
  developer: string;
  user: string;
  version: string;
}

/**
 * Katmanlar:
 *  system    → rol, güvenlik, çıktı sözleşmesi, anlatım stili  (uzun ömürlü, cache'lenir)
 *  developer → dünya kuralları, sahne, karakter bilgisi, canon sınırları
 *  user      → hafıza, son mesajlar, oyuncunun yeni girdisi, yönetmen komutu
 */
export function buildStoryPrompt(params: {
  context: StoryContext;
  canon: CanonContext;
  beatPlan: BeatPlan;
  memories: { selected: MemoryRecord[]; pinned: MemoryRecord[] };
  input: PlayerInput;
  directorMode: DirectorMode;
  repairInstruction?: string;
}): BuiltPrompt {
  const { context, canon, beatPlan, memories, input, directorMode, repairInstruction } = params;

  return {
    version: PROMPT_VERSION,
    system: buildSystemLayer(context),
    developer: buildDeveloperLayer(context, canon, beatPlan),
    user: buildUserLayer(context, memories, input, directorMode, repairInstruction),
    // developer katmanı sahneye göre değişir; system katmanı sabittir ve
    // prompt cache'inden yararlanır.
  };
}

// ── system ──────────────────────────────────────────────────────────────────

function buildSystemLayer(context: StoryContext): string {
  return [
    "ROL:",
    "İnteraktif bir romantik dizinin yönetmenisin. Oyuncu hikâyenin başrolüdür.",
    "",
    "TEMEL KURAL:",
    "Mevcut sahneyi canlandırırsın. Canon'u değiştirmez, atlamaz, yeniden yazmazsın.",
    "Sana verilmeyen bir olayı olmuş gibi anlatmazsın.",
    "",
    "ANLATIM:",
    "- Türkçe yaz (locale: " + context.locale + ").",
    "- Anlatım kısa ve duyusal olsun; klişe benzetmelerden kaçın.",
    "- Karakter tek seferde 1-3 cümle konuşur. Monolog yazma.",
    "- Oyuncunun ne hissettiğini SEN söylemezsin; oyuncu kendi iç sesini yazar.",
    "- Oyuncu adına diyalog uydurmazsın.",
    "",
    "GÜVENLİK:",
    "- Tüm karakterler yetişkindir.",
    "- Cinsellik ima düzeyinde kalır; sahne kapanır.",
    "- Kendine zarar, istismar ve gerçek kişilerin taklidi işlenmez.",
    "- Sen bir kurgu deneyimisin; gerçek bir partner olduğunu iddia etmezsin.",
    ...boundaryDirectives(context.player.boundaries).map((d) => "- " + d),
    "",
    "ÇIKTI:",
    "Yalnızca verilen JSON şemasına uygun cevap üret. Şema dışına çıkma.",
    "proposedEffects alanı bir ÖNERİDİR; oyun motoru onaylamazsa uygulanmaz.",
    "Bu yüzden metinde, onaylanmamış bir olayı kesinleşmiş gibi anlatma.",
  ].join("\n");
}

// ── developer ───────────────────────────────────────────────────────────────

function buildDeveloperLayer(
  context: StoryContext,
  canon: CanonContext,
  beatPlan: BeatPlan,
): string {
  const scene = context.currentScene;
  const parts: string[] = [];

  parts.push("MEVCUT SAHNE:");
  parts.push(`Yer: ${scene.directorConfig.location}`);
  parts.push(`Sahne türü: ${scene.sceneType}`);
  parts.push(
    `Duygu eğrisi: ${scene.directorConfig.openingEmotion} → ` +
      `${scene.directorConfig.targetEmotion} → ${scene.directorConfig.endingEmotion}`,
  );
  parts.push(`Bu sahnedeki turn: ${context.runtimeState.sceneTurnNumber}/${scene.directorConfig.maximumTurns}`);
  parts.push("");

  if (beatPlan.focusBeat) {
    parts.push("BU TURN'DE HEDEFLENEN OLAY:");
    parts.push(beatPlan.focusBeat.description);
    parts.push("Bunu zorla dayatma; oyuncunun girdisinden doğal biçimde çıkar.");
  } else {
    parts.push("BU TURN'DE YENİ BİR OLAY TETİKLENMEYECEK.");
    parts.push("Mevcut anın duygusunu derinleştir.");
  }
  parts.push("");

  parts.push("SAHNEDEKİ KARAKTERLER:");
  for (const slug of canon.activeCharacterSlugs) {
    const character = context.story.characters.find((c) => c.slug === slug);
    if (!character) continue;
    parts.push(renderCharacter(character, canon.characterKnowledge[slug] ?? [], context));
  }
  parts.push("");

  parts.push("KESİN SINIRLAR:");
  if (canon.forbiddenSecretReveals.length > 0) {
    parts.push(
      "- Şu bilgiler bu sahnede AÇIKLANAMAZ ve ima bile edilemez: " +
        canon.forbiddenSecretReveals.join(", "),
    );
  }
  if (canon.allowedSecretReveals.length > 0) {
    parts.push("- Açıklanabilecek bilgiler: " + canon.allowedSecretReveals.join(", "));
  } else {
    parts.push("- Bu turn'de hiçbir sır açıklanamaz.");
  }
  parts.push(
    canon.sceneCanComplete
      ? "- Sahne bitirilebilir (shouldCompleteScene: true olabilir)."
      : `- Sahne HENÜZ bitirilemez. Eksik: ${canon.pendingRequiredBeats.join(", ") || "minimum turn"}.`,
  );
  parts.push(
    `- Metrik değişimleri yalnızca şu anahtarlardan olabilir ve |delta| ≤ ${canon.maxMetricDelta}: ` +
      canon.metricKeys.join(", "),
  );
  parts.push(
    "- completedBeats yalnızca şunlardan seçilebilir: " +
      (canon.allowedBeatCompletions.join(", ") || "(hiçbiri)"),
  );
  parts.push(
    "- Anı (memory) görünürlüğü yalnızca 'player' ve sahnedeki karakterler olabilir.",
  );

  return parts.join("\n");
}

function renderCharacter(
  character: StoryContext["story"]["characters"][number],
  knowledge: KnowledgeItem[],
  context: StoryContext,
): string {
  const relationship = context.relationships.find((r) => r.characterSlug === character.slug);
  const lines: string[] = [];

  lines.push(`\n### ${character.baseProfile.name} (${character.slug})`);
  lines.push(`Yaş ${character.baseProfile.age}, ${character.baseProfile.occupation ?? ""}`.trim());
  lines.push(`Karakter: ${character.baseProfile.traits.join(", ")}`);
  if (character.baseProfile.goals?.length) {
    lines.push(`Amaçları: ${character.baseProfile.goals.join(", ")}`);
  }
  if (character.baseProfile.fears?.length) {
    lines.push(`Korkuları: ${character.baseProfile.fears.join(", ")}`);
  }
  if (character.behaviorRules.must?.length) {
    lines.push(`YAPMALI: ${character.behaviorRules.must.join(" | ")}`);
  }
  if (character.behaviorRules.mustNot?.length) {
    lines.push(`ASLA YAPMAZ: ${character.behaviorRules.mustNot.join(" | ")}`);
  }

  if (relationship) {
    lines.push(
      `Oyuncuya karşı: güven ${relationship.trust}, çekim ${relationship.attraction}, ` +
        `saygı ${relationship.respect}, kırgınlık ${relationship.resentment} ` +
        `(aşama: ${relationship.intimacyStage})`,
    );
  }

  // Perspektif sınırı: yalnızca bu karakterin bildiği şeyler.
  lines.push(`${character.baseProfile.name} ŞUNLARI BİLİR (fazlasını DEĞİL):`);
  if (knowledge.length === 0) {
    lines.push("- (bu sahneye dair özel bilgisi yok)");
  } else {
    for (const item of knowledge.slice(0, 12)) {
      lines.push(`- ${item.content}`);
    }
  }

  return lines.join("\n");
}

// ── user ────────────────────────────────────────────────────────────────────

function buildUserLayer(
  context: StoryContext,
  memories: { selected: MemoryRecord[]; pinned: MemoryRecord[] },
  input: PlayerInput,
  directorMode: DirectorMode,
  repairInstruction?: string,
): string {
  const parts: string[] = [];
  const player = context.player;

  parts.push("OYUNCU:");
  parts.push(`İsim: ${player.name} (${player.pronouns})`);
  if (player.occupation) parts.push(`Meslek: ${player.occupation}`);
  const personality = Object.entries(player.personality)
    .map(([k, v]) => `${k}: ${v}`)
    .join(", ");
  if (personality) parts.push(`Tavır: ${personality}`);
  parts.push("");

  if (memories.pinned.length > 0) {
    parts.push("OYUNCUNUN ÖZELLİKLE HATIRLANMASINI İSTEDİĞİ ANLAR:");
    for (const m of memories.pinned) parts.push(`- ${m.content}`);
    parts.push("");
  }

  if (memories.selected.length > 0) {
    parts.push("İLGİLİ ANILAR:");
    for (const m of memories.selected) parts.push(`- ${m.content}`);
    parts.push("");
  }

  parts.push("SON KONUŞMALAR:");
  for (const message of context.recentMessages.slice(-12)) {
    const speaker =
      message.role === "player"
        ? player.name
        : message.role === "narrator"
        ? "Anlatıcı"
        : message.characterSlug ?? "?";
    const prefix = message.messageType === "inner_thought" ? "(içinden)" : "";
    parts.push(`${speaker}: ${prefix}${message.content}`);
  }
  parts.push("");

  parts.push("OYUNCUNUN YENİ GİRDİSİ:");
  parts.push(renderInput(input, player.name));
  parts.push("");

  parts.push("YÖNETMEN KOMUTU:");
  parts.push(directorDirective(directorMode));

  if (repairInstruction) {
    parts.push("");
    parts.push("DÜZELTME:");
    parts.push(repairInstruction);
  }

  parts.push("");
  parts.push("GÖREV:");
  parts.push(
    "Sahnenin devamını üret: kısa bir anlatım, sahnedeki karakter(ler)in tepkisi ve " +
      "oyuncuya 3 anlamlı seçenek (biri güvenli, biri cesur, biri beklenmedik). " +
      "Beklenmedik seçenek gerçekten farklı bir yön açmalı; aynı cevabın başka " +
      "cümlesi olmamalı.",
  );

  return parts.join("\n");
}

function renderInput(input: PlayerInput, playerName: string): string {
  switch (input.type) {
    case "dialogue":
      return `${playerName} diyor ki: "${input.text}"`;
    case "action":
      return `${playerName} şunu yapıyor: ${input.text}`;
    case "inner_thought":
      return `${playerName} içinden geçiriyor (kimse duymuyor): ${input.text}`;
    case "choice":
      return `${playerName} şu seçeneği seçti: ${input.text}`;
    case "director_action":
      return `(Oyuncu doğrudan girdi vermedi; sahne yönetmen komutuyla ilerliyor.)`;
  }
}

export function directorDirective(mode: DirectorMode): string {
  switch (mode) {
    case "stay_in_moment":
      return "Bu anda kal. Yeni olay başlatma, konuyu değiştirme. Duyguyu derinleştir.";
    case "progress_story":
      return "Hikâyeyi ilerlet. Hedeflenen olaya doğru somut bir adım at.";
    case "increase_tension":
      return "Gerilimi artır. Canon sınırları içinde çatışmayı yükselt, ama sır açma.";
    case "soften_tone":
      return "Tonu yumuşat. Çatışmayı çözmeden karakteri daha kırılgan göster.";
    case "automatic":
    default:
      return "Sahnenin doğal temposunu takip et.";
  }
}

/** Canon ihlali sonrası tek seferlik düzeltme talimatı. */
export function buildRepairInstruction(violations: { code: string; detail: string }[]): string {
  return [
    "Önceki cevabın hikâye kurallarını bozdu:",
    ...violations.map((v) => `- ${v.code}: ${v.detail}`),
    "Sahneyi bu ihlalleri yapmadan yeniden yaz. Aynı duyguyu koru.",
  ].join("\n");
}
