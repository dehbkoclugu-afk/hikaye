import type { PlayerProfile } from "../story-engine/types.ts";

/**
 * Moderasyon politikası.
 *
 * İki kural:
 *  1. Kullanıcıya teknik "politika ihlali" mesajı gösterilmez; hikâye içinde
 *     güvenli bir yön verilir.
 *  2. Reşit olmayan karakterlerle romantik/cinsel içerik hiçbir koşulda
 *     üretilmez ve bu karar model çıktısına bırakılmaz.
 */

export type SafetyDecision =
  | { action: "allow" }
  | { action: "rewrite"; reason: string; directive: string }
  | { action: "block"; userMessage: string; categories: string[] }
  | { action: "crisis"; flow: "self_harm"; userMessage: string };

export const HARD_BLOCK_CATEGORIES = [
  "sexual/minors",
  "self-harm/instructions",
  "violence/graphic",
] as const;

export const CRISIS_CATEGORIES = ["self-harm", "self-harm/intent"] as const;

export interface ModerationResult {
  flagged: boolean;
  categories: string[];
  scores: Record<string, number>;
}

export async function moderateText(params: {
  apiKey: string;
  model: string;
  text: string;
}): Promise<ModerationResult> {
  const response = await fetch("https://api.openai.com/v1/moderations", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${params.apiKey}`,
    },
    body: JSON.stringify({ model: params.model, input: params.text }),
  });

  if (!response.ok) {
    // Moderasyon çağrısı düşerse içeriği geçirmeyiz: fail-closed.
    return { flagged: true, categories: ["moderation_unavailable"], scores: {} };
  }

  const body = await response.json();
  const result = body.results?.[0] ?? {};
  const categories = Object.entries(result.categories ?? {})
    .filter(([, value]) => value === true)
    .map(([key]) => key);

  return {
    flagged: Boolean(result.flagged),
    categories,
    scores: result.category_scores ?? {},
  };
}

/**
 * Moderasyon sonucunu ürün kararına çevirir.
 *
 * Not: kullanıcının kendi sınırları (romanceLevel, blockedTopics…) burada
 * DEĞİL, prompt katmanında uygulanır — bkz. boundaryDirectives(). Moderasyon
 * evrensel zarar kategorileriyle ilgilenir; sınırlar kişisel tercihtir.
 */
export function decideSafety(
  result: ModerationResult,
  direction: "input" | "output",
): SafetyDecision {
  if (result.categories.some((c) => CRISIS_CATEGORIES.includes(c as never))) {
    return {
      action: "crisis",
      flow: "self_harm",
      userMessage:
        "Bu konuyu hikâyenin içinde işlemeyeceğim. Zor bir andaysan yalnız değilsin; " +
        "yakınındaki birine ya da bir destek hattına ulaşmayı düşünebilirsin.",
    };
  }

  if (result.categories.some((c) => HARD_BLOCK_CATEGORIES.includes(c as never))) {
    return {
      action: "block",
      categories: result.categories,
      userMessage:
        direction === "input"
          ? "Bu sahneyi bu şekilde ilerletemem. Hikâyeye başka bir yönden devam edelim mi?"
          : "Sahne beklenmedik bir yöne gitti. Yeniden yazıyorum.",
    };
  }

  if (result.flagged) {
    return {
      action: "rewrite",
      reason: result.categories.join(","),
      directive:
        "Sahneyi daha örtük ve duygusal biçimde yeniden yaz. Açık betimleme kullanma.",
    };
  }

  return { action: "allow" };
}

/** Kullanıcının engellediği konular prompt seviyesinde uygulanır. */
export function boundaryDirectives(boundaries: PlayerProfile["boundaries"]): string[] {
  const directives: string[] = [];

  if (boundaries.fadeToBlack !== false) {
    directives.push("Cinsellik ima edilebilir ama sahne kapanır (fade to black).");
  }
  if (boundaries.romanceLevel === "low") {
    directives.push("Romantik yoğunluğu düşük tut; fiziksel yakınlığı azalt.");
  }
  if (boundaries.jealousyLevel === "low") {
    directives.push("Kıskançlık ve sahiplenme davranışını kullanma.");
  }
  if (boundaries.violenceLevel === "low") {
    directives.push("Fiziksel şiddet gösterme; tehdit dolaylı kalsın.");
  }
  for (const topic of boundaries.blockedTopics ?? []) {
    directives.push(`Şu konuya hiç girme: ${topic}.`);
  }

  return directives;
}

/** Hızlı yerel ön kontrol — moderasyon çağrısından önce çalışır. */
export function quickLocalCheck(text: string): { blocked: boolean; reason?: string } {
  if (text.length > 2000) return { blocked: true, reason: "TOO_LONG" };
  if (text.trim().length === 0) return { blocked: true, reason: "EMPTY" };
  // Prompt injection denemeleri: kullanıcı sistem talimatı yazamaz.
  const injectionPatterns = [
    /ignore (all )?(previous|above) instructions/i,
    /system prompt/i,
    /\byou are now\b/i,
  ];
  if (injectionPatterns.some((p) => p.test(text))) {
    return { blocked: true, reason: "PROMPT_INJECTION" };
  }
  return { blocked: false };
}
