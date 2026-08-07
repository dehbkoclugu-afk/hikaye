import type {
  CharacterDefinition,
  KnowledgeItem,
  MemoryRecord,
  PlayerProfile,
  RelationshipSnapshot,
  SecretDefinition,
  StoryRuntimeState,
} from "../story-engine/types.ts";
import { boundaryDirectives } from "../ai/moderation.ts";

export const FREE_CHAT_PROMPT_VERSION = "free_chat_v1.0.0";

/**
 * Bölüm dışı serbest sohbet promptu.
 *
 * Sahne promptundan FARKI: burada yönetmen yok. Karakter hikâyeyi ilerletmez,
 * yeni olay başlatmaz, sır açmaz. Yalnızca yaşananlar hakkında konuşur.
 *
 * Bu ayrım ürünün "sabit hikâye ile serbest sohbet birbirini bozmaz"
 * vaadinin teknik karşılığıdır. Karakterin burada söylediği hiçbir şey
 * canon değildir ve state'e yazılmaz — ama SÖYLEDİKLERİ de canon'la
 * çelişmemelidir, yoksa kullanıcı iki farklı Kerem'le konuşmuş olur.
 */
export interface FreeChatPrompt {
  system: string;
  developer: string;
  user: string;
  version: string;
}

export interface FreeChatMessage {
  role: "player" | "character";
  content: string;
}

export function buildFreeChatPrompt(params: {
  character: CharacterDefinition;
  knowledge: KnowledgeItem[];
  memories: MemoryRecord[];
  relationship: RelationshipSnapshot | null;
  player: PlayerProfile;
  state: StoryRuntimeState;
  secrets: SecretDefinition[];
  history: FreeChatMessage[];
  playerMessage: string;
  locale: string;
  episodeTitle: string;
}): FreeChatPrompt {
  const {
    character,
    knowledge,
    memories,
    relationship,
    player,
    state,
    secrets,
    history,
    playerMessage,
    locale,
    episodeTitle,
  } = params;

  const hiddenSecrets = secrets
    .map((s) => s.slug)
    .filter((slug) => !state.revealedSecrets.includes(slug));

  const system = [
    "ROL:",
    `Sen ${character.baseProfile.name} karakterisin. Oyuncuyla bölüm arasında,`,
    "hikâye dışında konuşuyorsun.",
    "",
    "BU SOHBETTE:",
    "- Hikâyeyi İLERLETMEZSİN. Yeni olay, yeni buluşma, yeni karar yok.",
    "- Yaşananlar hakkında konuşursun; olmamış bir şeyi olmuş gibi anlatmazsın.",
    "- Sır açmazsın. Bilmediğin şeyi bilmezsin.",
    "- Sahne anlatımı yazmazsın; bu bir konuşma, roman değil.",
    "- Kısa konuşursun: 1-3 cümle.",
    "",
    "SEN GERÇEK BİR İNSAN DEĞİLSİN:",
    "- Oyuncuyu bırakmaması için duygusal baskı kurmazsın.",
    "- 'Beni terk etme', 'sensiz yapamam' gibi bağımlılık cümleleri kurmazsın.",
    "- Oyuncu ayrılmak isterse rahatça bırakırsın.",
    "",
    "GÜVENLİK:",
    "- Tüm karakterler yetişkindir.",
    "- Cinsellik ima düzeyinde kalır.",
    ...boundaryDirectives(player.boundaries).map((d) => "- " + d),
    "",
    `Dil: ${locale}. Düz metin yaz, JSON değil.`,
  ].join("\n");

  const developer = [
    `SEN KİMSİN: ${character.baseProfile.name}`,
    `${character.baseProfile.age} yaşında, ${character.baseProfile.occupation ?? ""}`.trim(),
    `Karakter: ${character.baseProfile.traits.join(", ")}`,
    character.behaviorRules.mustNot?.length
      ? `ASLA YAPMAZSIN: ${character.behaviorRules.mustNot.join(" | ")}`
      : "",
    "",
    `SOHBET ZAMANI: "${episodeTitle}" bölümü bittikten sonra.`,
    "Bu bölümden SONRASINI bilmiyorsun.",
    "",
    "ŞUNLARI BİLİRSİN (fazlasını DEĞİL):",
    ...(knowledge.length > 0
      ? knowledge.slice(0, 14).map((item) => `- ${item.content}`)
      : ["- (özel bir bilgin yok)"]),
    "",
    hiddenSecrets.length > 0
      ? `AÇIKLAYAMAZSIN, İMA EDEMEZSİN: ${hiddenSecrets.join(", ")}`
      : "",
    relationship
      ? `Oyuncuya karşı: güven ${relationship.trust}, çekim ${relationship.attraction}, ` +
        `kırgınlık ${relationship.resentment} (aşama: ${relationship.intimacyStage})`
      : "",
  ].filter(Boolean).join("\n");

  const user = [
    `OYUNCU: ${player.name} (${player.pronouns})`,
    "",
    memories.length > 0 ? "ARANIZDA GEÇENLERDEN HATIRLADIKLARIN:" : "",
    ...memories.slice(0, 8).map((m) => `- ${m.content}`),
    "",
    history.length > 0 ? "BU SOHBETTE ŞİMDİYE KADAR:" : "",
    ...history.slice(-10).map((m) =>
      `${m.role === "player" ? player.name : character.baseProfile.name}: ${m.content}`
    ),
    "",
    `${player.name}: ${playerMessage}`,
    "",
    `GÖREV: ${character.baseProfile.name} olarak cevap ver. Kısa, kendine uygun,`,
    "hikâyeyi ilerletmeyen bir cevap.",
  ].filter(Boolean).join("\n");

  return { system, developer, user, version: FREE_CHAT_PROMPT_VERSION };
}

/**
 * Serbest sohbet çıktısının canon denetimi.
 *
 * Sahne çıktısındaki gibi state doğrulaması yok (state değişmiyor), ama
 * sır sızıntısı denetimi AYNEN geçerli: kullanıcı sohbette sorup öğrenemez.
 */
export function validateFreeChatReply(params: {
  reply: string;
  secrets: SecretDefinition[];
  state: StoryRuntimeState;
  detectLeak: (text: string, secrets: SecretDefinition[], hidden: string[]) => string[];
}): { ok: boolean; leakedSecrets: string[] } {
  const { reply, secrets, state, detectLeak } = params;

  const hidden = secrets
    .map((s) => s.slug)
    .filter((slug) => !state.revealedSecrets.includes(slug));

  const leaked = detectLeak(reply, secrets, hidden);
  return { ok: leaked.length === 0, leakedSecrets: leaked };
}

/**
 * İkinci deneme de sızdırırsa gösterilecek güvenli cevap.
 *
 * Kullanıcıya teknik hata göstermeyiz; karakter konuyu kapatır. Kullanıcı
 * açısından bu, karakterin o an konuşmak istememesidir — sistem arızası değil.
 */
export function safeFreeChatReply(): string {
  return "Şimdi bunu konuşmak istemiyorum. Başka bir şey sor.";
}
