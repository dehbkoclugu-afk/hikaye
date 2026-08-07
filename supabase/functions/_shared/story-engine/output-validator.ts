import {
  CANON_VIOLATIONS,
  InvalidStoryOutputError,
  type CanonContext,
  type CanonViolation,
  type SecretDefinition,
  type StoryTurnOutput,
} from "./types.ts";
import { detectSecretLeak } from "./knowledge-resolver.ts";

export interface ValidationResult {
  output: StoryTurnOutput;
  violations: CanonViolation[];
  /** Modelin uydurduğu, sessizce atılan öneriler (log için). */
  droppedProposals: string[];
}

/**
 * Model çıktısını canon'a karşı doğrular.
 *
 * İki tür ihlal vardır:
 *  - repairable: tek bir düzeltme çağrısı ile giderilebilir (sır sızıntısı,
 *    sahnede olmayan karakterin konuşması, izinsiz sahne bitirme)
 *  - non-repairable değil ama "sessizce düzeltilebilir": metrik taşması,
 *    bilinmeyen metrik, izinsiz beat tamamlama → öneri kırpılır.
 *
 * `strict = true` iken repairable ihlaller hata fırlatır (repair turu için).
 */
export function validateAgainstCanon(
  output: StoryTurnOutput,
  canon: CanonContext,
  secrets: SecretDefinition[],
  options: { strict?: boolean } = {},
): ValidationResult {
  const violations: CanonViolation[] = [];
  const dropped: string[] = [];

  if (!output.messages.length && !output.narration.trim()) {
    violations.push({
      code: CANON_VIOLATIONS.EMPTY_OUTPUT,
      detail: "Model boş sahne üretti.",
      repairable: true,
    });
  }

  // 1) Konuşan karakterler sahnede mi?
  for (const message of output.messages) {
    if (!canon.activeCharacterSlugs.includes(message.characterSlug)) {
      violations.push({
        code: CANON_VIOLATIONS.CHARACTER_NOT_IN_SCENE,
        detail: `${message.characterSlug} bu sahnede bulunmuyor.`,
        repairable: true,
      });
    }
  }

  // 2) İzinsiz sır açıklaması (açık beyan)
  const illegalReveals = output.proposedEffects.revealedSecrets.filter(
    (slug) => !canon.allowedSecretReveals.includes(slug),
  );
  for (const slug of illegalReveals) {
    violations.push({
      code: CANON_VIOLATIONS.ILLEGAL_SECRET_REVEAL,
      detail: `Sır "${slug}" şu anda açılamaz.`,
      repairable: true,
    });
  }

  // 3) Metin içinde örtük sır sızıntısı
  const fullText = [
    output.narration,
    ...output.messages.map((m) => `${m.text} ${m.gesture ?? ""}`),
  ].join("\n");

  // Karakter adları anahtar kelime kümesinden çıkarılır: konuşan kişi
  // kendi adını söylemez, bu da eşleşme oranını haksız yere düşürür.
  const leaked = detectSecretLeak(fullText, secrets, canon.forbiddenSecretReveals, {
    ignoreWords: canon.activeCharacterSlugs,
  });
  for (const slug of leaked) {
    violations.push({
      code: CANON_VIOLATIONS.ILLEGAL_SECRET_REVEAL,
      detail: `Sır "${slug}" metin içinde sızdırıldı.`,
      repairable: true,
    });
  }

  // 4) Sahne bitirme izni
  if (output.sceneControl.shouldCompleteScene && !canon.sceneCanComplete) {
    violations.push({
      code: CANON_VIOLATIONS.ILLEGAL_SCENE_COMPLETION,
      detail: `Eksik zorunlu beat: ${canon.pendingRequiredBeats.join(", ")}`,
      repairable: true,
    });
  }

  // 5) Hafıza kapsamı: model sahnede olmayan bir karaktere anı atayamaz.
  for (const memory of output.proposedEffects.memories) {
    const invalidScope = (memory.visibilityScope ?? ["player"]).filter(
      (scope) => scope !== "player" && !canon.activeCharacterSlugs.includes(scope),
    );
    if (invalidScope.length > 0) {
      violations.push({
        code: CANON_VIOLATIONS.MEMORY_SCOPE_LEAK,
        detail: `Anı, sahnede olmayan ${invalidScope.join(",")} kapsamına verildi.`,
        repairable: false,
      });
    }
  }

  if (options.strict && violations.some((v) => v.repairable)) {
    throw new InvalidStoryOutputError(violations);
  }

  // ── Sessiz düzeltmeler ───────────────────────────────────────────────────
  const sanitized: StoryTurnOutput = {
    ...output,
    messages: output.messages.filter((m) =>
      canon.activeCharacterSlugs.includes(m.characterSlug)
    ),
    proposedEffects: {
      ...output.proposedEffects,
      revealedSecrets: output.proposedEffects.revealedSecrets.filter((slug) =>
        canon.allowedSecretReveals.includes(slug)
      ),
      completedBeats: output.proposedEffects.completedBeats.filter((slug) => {
        const ok = canon.allowedBeatCompletions.includes(slug);
        if (!ok) dropped.push(`beat:${slug}`);
        return ok;
      }),
      metricChanges: clampMetrics(
        output.proposedEffects.metricChanges,
        canon,
        dropped,
      ),
      memories: output.proposedEffects.memories.map((memory) => ({
        ...memory,
        visibilityScope: (memory.visibilityScope ?? ["player"]).filter(
          (scope) => scope === "player" || canon.activeCharacterSlugs.includes(scope),
        ),
      })),
    },
    sceneControl: {
      ...output.sceneControl,
      shouldCompleteScene:
        output.sceneControl.shouldCompleteScene && canon.sceneCanComplete,
      nextSceneSuggestion: canon.sceneCanComplete ? canon.nextSceneSlug : null,
    },
  };

  return { output: sanitized, violations, droppedProposals: dropped };
}

function clampMetrics(
  changes: Record<string, number>,
  canon: CanonContext,
  dropped: string[],
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [key, value] of Object.entries(changes ?? {})) {
    if (!canon.metricKeys.includes(key)) {
      dropped.push(`metric:${key}`);
      continue;
    }
    const clamped = Math.max(
      -canon.maxMetricDelta,
      Math.min(canon.maxMetricDelta, Math.round(value)),
    );
    if (clamped !== value) dropped.push(`metric_clamped:${key}:${value}->${clamped}`);
    out[key] = clamped;
  }
  return out;
}

/** Model iki denemede de canon'u bozarsa gösterilecek güvenli sahne. */
export function safeFallbackOutput(canon: CanonContext): StoryTurnOutput {
  const speaker = canon.activeCharacterSlugs[0] ?? "narrator";
  return {
    narration: "Bir an için kimse konuşmadı. Aradaki sessizlik ağırlaştı.",
    messages: [
      {
        characterSlug: speaker,
        text: "…",
        emotion: "neutral",
        gesture: "Bakışlarını kaçırdı.",
      },
    ],
    suggestedChoices: [
      { id: "fallback_safe", label: "Sessizliği bozma.", tone: "safe", inputType: "action" },
      { id: "fallback_bold", label: "Konuyu sen aç.", tone: "bold", inputType: "dialogue" },
      {
        id: "fallback_thought",
        label: "İçinden ne düşündüğünü yaz.",
        tone: "vulnerable",
        inputType: "inner_thought",
      },
    ],
    proposedEffects: {
      metricChanges: {},
      flagsToSet: {},
      completedBeats: [],
      revealedSecrets: [],
      memories: [],
    },
    sceneControl: {
      shouldCompleteScene: false,
      nextSceneSuggestion: null,
      emotionalPhase: canon.targetEmotion,
    },
  };
}
