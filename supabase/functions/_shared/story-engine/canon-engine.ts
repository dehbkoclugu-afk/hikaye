import { evaluateCondition } from "./condition-evaluator.ts";
import { resolveBeats, type BeatPlan } from "./beat-resolver.ts";
import { activeCharacterSlugs, resolveSceneTransition } from "./scene-resolver.ts";
import { canRevealSecret, resolveCharacterKnowledge } from "./knowledge-resolver.ts";
import type {
  CanonContext,
  DirectorMode,
  StoryContext,
} from "./types.ts";

export const MAX_METRIC_DELTA_PER_TURN = 10;

/**
 * Canon Engine: model çağrısından ÖNCE çalışır.
 *
 * Görevi, "bu turn'de neyin olması mümkün" sorusunu deterministik olarak
 * cevaplamaktır. Sonuç hem prompt'a girer (modele ne yapabileceğini söyler)
 * hem de çıktı doğrulamasında kullanılır (modelin ne yaptığını denetler).
 */
export function buildCanonContext(
  context: StoryContext,
  directorMode: DirectorMode,
): CanonContext & { beatPlan: BeatPlan } {
  const { story, currentScene, runtimeState, turnNumber } = context;

  const beatPlan = resolveBeats({
    scene: currentScene,
    beats: story.beats,
    state: runtimeState,
    turnNumber,
    directorMode,
  });

  const sceneDecision = resolveSceneTransition({
    story,
    scene: currentScene,
    state: runtimeState,
    turnNumber,
    pendingRequiredBeats: beatPlan.pendingRequiredBeats,
  });

  const active = activeCharacterSlugs(currentScene);

  const allowedSecretReveals = story.secrets
    .filter((secret) =>
      canRevealSecret({
        secret,
        state: runtimeState,
        turnNumber,
        forbiddenReveals: currentScene.directorConfig.forbiddenReveals,
        evaluate: evaluateCondition as never,
      })
    )
    .map((s) => s.slug);

  const forbiddenSecretReveals = story.secrets
    .map((s) => s.slug)
    .filter((slug) => !allowedSecretReveals.includes(slug))
    .filter((slug) => !runtimeState.revealedSecrets.includes(slug));

  const characterKnowledge: Record<string, ReturnType<typeof resolveCharacterKnowledge>> = {};
  for (const slug of active) {
    const character = story.characters.find((c) => c.slug === slug);
    if (!character) continue;
    characterKnowledge[slug] = resolveCharacterKnowledge({
      character,
      memories: context.memories,
      secrets: story.secrets,
      state: runtimeState,
    });
  }

  const metricKeys = story.characters.flatMap((c) =>
    story.metrics.map((m) => `${c.slug}_${m}`)
  );

  return {
    sceneSlug: currentScene.slug,
    activeCharacterSlugs: active,
    allowedSecretReveals,
    forbiddenSecretReveals,
    allowedBeatCompletions: beatPlan.allowedBeatCompletions,
    characterKnowledge,
    metricKeys,
    maxMetricDelta: MAX_METRIC_DELTA_PER_TURN,
    sceneCanComplete: sceneDecision.canComplete || sceneDecision.mustComplete,
    nextSceneSlug: sceneDecision.nextSceneSlug,
    targetEmotion: currentScene.directorConfig.targetEmotion,
    pendingRequiredBeats: beatPlan.pendingRequiredBeats,
    beatPlan,
  };
}
