import { evaluateCondition } from "./condition-evaluator.ts";
import type {
  SceneDefinition,
  StoryDefinition,
  StoryRuntimeState,
} from "./types.ts";

export interface SceneDecision {
  /** Sahne şu an tamamlanabilir mi? (zorunlu beat'ler + koşul + minimum turn) */
  canComplete: boolean;
  /** Sahne tamamlanmalı mı? (maksimum turn aşıldı veya koşul sağlandı) */
  mustComplete: boolean;
  nextSceneSlug: string | null;
  reason: string;
}

export function resolveSceneTransition(params: {
  story: StoryDefinition;
  scene: SceneDefinition;
  state: StoryRuntimeState;
  turnNumber: number;
  pendingRequiredBeats: string[];
}): SceneDecision {
  const { story, scene, state, turnNumber, pendingRequiredBeats } = params;

  const reachedMinimum = state.sceneTurnNumber >= scene.directorConfig.minimumTurns;
  const reachedMaximum = state.sceneTurnNumber >= scene.directorConfig.maximumTurns;
  const beatsDone = pendingRequiredBeats.length === 0;
  const conditionMet = evaluateCondition(scene.completionCondition, state, turnNumber);

  const canComplete = reachedMinimum && beatsDone && conditionMet;
  const mustComplete = reachedMaximum && beatsDone;

  let nextSceneSlug: string | null = null;
  if (canComplete || mustComplete) {
    nextSceneSlug = pickNextScene(story, scene, state, turnNumber);
  }

  return {
    canComplete,
    mustComplete,
    nextSceneSlug,
    reason: !reachedMinimum
      ? "MINIMUM_TURNS_NOT_REACHED"
      : !beatsDone
      ? `PENDING_BEATS: ${pendingRequiredBeats.join(",")}`
      : !conditionMet
      ? "COMPLETION_CONDITION_FALSE"
      : "READY",
  };
}

/**
 * Sıradaki sahne, öncelik sırasıyla:
 *   1. `nextSceneSlug` — açık ve tek hedef
 *   2. `nextSceneOptions` — dallanma; entryCondition'ı sağlanan İLK aday
 *   3. order_index sırasında entryCondition'ı sağlanan ilk sahne
 *
 * Hiçbiri yoksa null döner ve hikâye sonu aranır.
 */
export function pickNextScene(
  story: StoryDefinition,
  scene: SceneDefinition,
  state: StoryRuntimeState,
  turnNumber: number,
): string | null {
  const explicit = scene.directorConfig.nextSceneSlug;
  if (explicit) {
    const target = story.scenes.find((s) => s.slug === explicit);
    if (target && evaluateCondition(target.entryCondition, state, turnNumber)) {
      return target.slug;
    }
  }

  // Dallanma: adaylar İÇERİK SIRASINDA denenir, order_index'e göre değil.
  // Yazarın listede yazdığı sıra bir önceliktir.
  for (const candidateSlug of scene.directorConfig.nextSceneOptions ?? []) {
    const candidate = story.scenes.find((s) => s.slug === candidateSlug);
    if (candidate && evaluateCondition(candidate.entryCondition, state, turnNumber)) {
      return candidate.slug;
    }
  }

  const candidates = story.scenes
    .filter((s) => s.orderIndex > scene.orderIndex)
    .sort((a, b) => a.orderIndex - b.orderIndex);

  for (const candidate of candidates) {
    if (evaluateCondition(candidate.entryCondition, state, turnNumber)) {
      return candidate.slug;
    }
  }

  return null;
}

/** Hikâye sonu: en yüksek öncelikli, koşulu sağlanan final. */
export function resolveEnding(
  story: StoryDefinition,
  state: StoryRuntimeState,
  turnNumber: number,
): string | null {
  const matches = story.endings
    .filter((e) => evaluateCondition(e.condition, state, turnNumber))
    .sort((a, b) => b.priority - a.priority);
  return matches[0]?.slug ?? null;
}

/** Sahnede o an bulunan karakterler. */
export function activeCharacterSlugs(scene: SceneDefinition): string[] {
  return scene.directorConfig.participants.filter((p) => p !== "player");
}
