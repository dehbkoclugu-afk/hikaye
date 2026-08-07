import type { StoryCondition, StoryRuntimeState } from "./types.ts";

/**
 * Koşul değerlendirici. Tamamen deterministiktir; AI burada devrede değildir.
 * Boş nesne `{}` daima true kabul edilir (koşulsuz beat/sahne).
 */
export function evaluateCondition(
  condition: StoryCondition | Record<string, never> | null | undefined,
  state: StoryRuntimeState,
  turnNumber: number,
): boolean {
  if (!condition || Object.keys(condition).length === 0) return true;

  const c = condition as StoryCondition;

  if ("all" in c) return c.all.every((x) => evaluateCondition(x, state, turnNumber));
  if ("any" in c) return c.any.some((x) => evaluateCondition(x, state, turnNumber));
  if ("not" in c) return !evaluateCondition(c.not, state, turnNumber);
  if ("always" in c) return true;

  if ("flag" in c) {
    return (state.flags[c.flag.key] ?? false) === c.flag.equals;
  }

  if ("metric" in c) {
    const value = state.relationshipMetrics[c.metric.key] ?? 0;
    if (c.metric.gte !== undefined && value < c.metric.gte) return false;
    if (c.metric.lte !== undefined && value > c.metric.lte) return false;
    return true;
  }

  if ("beatCompleted" in c) return state.completedBeats.includes(c.beatCompleted);
  if ("beatNotCompleted" in c) return !state.completedBeats.includes(c.beatNotCompleted);
  if ("secretRevealed" in c) return state.revealedSecrets.includes(c.secretRevealed);
  if ("secretNotRevealed" in c) return !state.revealedSecrets.includes(c.secretNotRevealed);
  if ("threadActive" in c) return state.activeThreads.includes(c.threadActive);

  if ("fact" in c) return state.facts[c.fact.key] === c.fact.equals;

  if ("turnNumber" in c) return inRange(turnNumber, c.turnNumber);
  if ("sceneTurnNumber" in c) return inRange(state.sceneTurnNumber, c.sceneTurnNumber);

  // Bilinmeyen koşul tipi: içerik hatasıdır, sessizce true dönmek tehlikelidir.
  throw new Error(`UNKNOWN_CONDITION: ${JSON.stringify(condition)}`);
}

function inRange(value: number, bounds: { gte?: number; lte?: number }): boolean {
  if (bounds.gte !== undefined && value < bounds.gte) return false;
  if (bounds.lte !== undefined && value > bounds.lte) return false;
  return true;
}

/** İçerik doğrulama scripti için: koşulda geçen tüm referansları toplar. */
export function collectConditionReferences(
  condition: StoryCondition | Record<string, never> | null | undefined,
  acc: { beats: Set<string>; secrets: Set<string>; flags: Set<string>; metrics: Set<string> } = {
    beats: new Set(),
    secrets: new Set(),
    flags: new Set(),
    metrics: new Set(),
  },
) {
  if (!condition || Object.keys(condition).length === 0) return acc;
  const c = condition as StoryCondition;

  if ("all" in c) c.all.forEach((x) => collectConditionReferences(x, acc));
  else if ("any" in c) c.any.forEach((x) => collectConditionReferences(x, acc));
  else if ("not" in c) collectConditionReferences(c.not, acc);
  else if ("flag" in c) acc.flags.add(c.flag.key);
  else if ("metric" in c) acc.metrics.add(c.metric.key);
  else if ("beatCompleted" in c) acc.beats.add(c.beatCompleted);
  else if ("beatNotCompleted" in c) acc.beats.add(c.beatNotCompleted);
  else if ("secretRevealed" in c) acc.secrets.add(c.secretRevealed);
  else if ("secretNotRevealed" in c) acc.secrets.add(c.secretNotRevealed);

  return acc;
}
