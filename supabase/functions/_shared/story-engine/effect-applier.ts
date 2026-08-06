import type {
  ProposedMemory,
  RelationshipSnapshot,
  StoryEffects,
  StoryRuntimeState,
} from "./types.ts";

export const METRIC_MIN = -100;
export const METRIC_MAX = 100;

export interface AppliedEffects {
  runtimeState: StoryRuntimeState;
  relationshipChanges: RelationshipDelta[];
  memories: ProposedMemory[];
}

export interface RelationshipDelta {
  characterSlug: string;
  trust: number;
  attraction: number;
  respect: number;
  resentment: number;
  fear: number;
  intimacyStage?: string;
}

/**
 * Etkileri saf biçimde uygular: girdi state'i mutasyona uğratmaz.
 * Metrik anahtarları "<characterSlug>_<metric>" biçimindedir.
 */
export function applyEffects(
  state: StoryRuntimeState,
  effects: StoryEffects,
): AppliedEffects {
  const next: StoryRuntimeState = {
    relationshipMetrics: { ...state.relationshipMetrics },
    flags: { ...state.flags },
    facts: { ...state.facts },
    revealedSecrets: [...state.revealedSecrets],
    completedBeats: [...state.completedBeats],
    activeThreads: [...state.activeThreads],
    emotionalPhase: state.emotionalPhase,
    sceneTurnNumber: state.sceneTurnNumber,
  };

  const deltas = new Map<string, RelationshipDelta>();

  for (const [key, rawDelta] of Object.entries(effects.metricChanges ?? {})) {
    const current = next.relationshipMetrics[key] ?? 0;
    const clamped = clamp(current + rawDelta, METRIC_MIN, METRIC_MAX);
    next.relationshipMetrics[key] = clamped;

    const parsed = parseMetricKey(key);
    if (parsed) {
      const delta = deltas.get(parsed.characterSlug) ?? emptyDelta(parsed.characterSlug);
      // Gerçekte uygulanan fark (clamp sonrası) kaydedilir.
      (delta as unknown as Record<string, number>)[parsed.metric] = clamped - current;
      deltas.set(parsed.characterSlug, delta);
    }
  }

  for (const [key, value] of Object.entries(effects.setFlags ?? {})) {
    next.flags[key] = value;
  }
  for (const [key, value] of Object.entries(effects.setFacts ?? {})) {
    next.facts[key] = value;
  }
  for (const beat of effects.completeBeats ?? []) {
    if (!next.completedBeats.includes(beat)) next.completedBeats.push(beat);
  }
  for (const secret of effects.revealSecrets ?? []) {
    if (!next.revealedSecrets.includes(secret)) next.revealedSecrets.push(secret);
  }
  for (const thread of effects.openThreads ?? []) {
    if (!next.activeThreads.includes(thread)) next.activeThreads.push(thread);
  }
  if (effects.closeThreads?.length) {
    next.activeThreads = next.activeThreads.filter(
      (t) => !effects.closeThreads!.includes(t),
    );
  }
  if (effects.setEmotionalPhase) {
    next.emotionalPhase = effects.setEmotionalPhase;
  }

  // İlişki aşamasını metriklerden türet (deterministik).
  for (const delta of deltas.values()) {
    delta.intimacyStage = deriveIntimacyStage(delta.characterSlug, next);
  }

  return {
    runtimeState: next,
    relationshipChanges: [...deltas.values()],
    memories: effects.addMemories ?? [],
  };
}

/** Birden fazla etki kümesini sırayla uygular. */
export function applyEffectChain(
  state: StoryRuntimeState,
  chain: StoryEffects[],
): AppliedEffects {
  let current = state;
  const allDeltas = new Map<string, RelationshipDelta>();
  const allMemories: ProposedMemory[] = [];

  for (const effects of chain) {
    const applied = applyEffects(current, effects);
    current = applied.runtimeState;
    allMemories.push(...applied.memories);
    for (const delta of applied.relationshipChanges) {
      const existing = allDeltas.get(delta.characterSlug);
      allDeltas.set(
        delta.characterSlug,
        existing ? mergeDelta(existing, delta) : delta,
      );
    }
  }

  return {
    runtimeState: current,
    relationshipChanges: [...allDeltas.values()],
    memories: allMemories,
  };
}

export function deriveIntimacyStage(
  characterSlug: string,
  state: StoryRuntimeState,
): string {
  const trust = state.relationshipMetrics[`${characterSlug}_trust`] ?? 0;
  const attraction = state.relationshipMetrics[`${characterSlug}_attraction`] ?? 0;
  const resentment = state.relationshipMetrics[`${characterSlug}_resentment`] ?? 0;

  if (resentment > 60) return "hostile";
  if (trust >= 70 && attraction >= 70) return "devoted";
  if (trust >= 50 && attraction >= 50) return "lovers";
  if (attraction >= 40 && trust >= 20) return "charged";
  if (trust >= 30) return "trusted_ally";
  if (attraction >= 20) return "adversarial_interest";
  if (trust > 0 || attraction > 0) return "acquaintance";
  return "stranger";
}

export function parseMetricKey(
  key: string,
): { characterSlug: string; metric: string } | null {
  const index = key.lastIndexOf("_");
  if (index <= 0) return null;
  const metric = key.slice(index + 1);
  const known = ["trust", "attraction", "respect", "resentment", "fear"];
  if (!known.includes(metric)) return null;
  return { characterSlug: key.slice(0, index), metric };
}

export function relationshipsToMetrics(
  relationships: RelationshipSnapshot[],
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of relationships) {
    out[`${r.characterSlug}_trust`] = r.trust;
    out[`${r.characterSlug}_attraction`] = r.attraction;
    out[`${r.characterSlug}_respect`] = r.respect;
    out[`${r.characterSlug}_resentment`] = r.resentment;
    out[`${r.characterSlug}_fear`] = r.fear;
  }
  return out;
}

function emptyDelta(characterSlug: string): RelationshipDelta {
  return {
    characterSlug,
    trust: 0,
    attraction: 0,
    respect: 0,
    resentment: 0,
    fear: 0,
  };
}

function mergeDelta(a: RelationshipDelta, b: RelationshipDelta): RelationshipDelta {
  return {
    characterSlug: a.characterSlug,
    trust: a.trust + b.trust,
    attraction: a.attraction + b.attraction,
    respect: a.respect + b.respect,
    resentment: a.resentment + b.resentment,
    fear: a.fear + b.fear,
    intimacyStage: b.intimacyStage ?? a.intimacyStage,
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
