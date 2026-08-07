/**
 * Hikâye motorunun ortak tipleri.
 *
 * Bu dosya ve story-engine/ altındaki tüm modüller SAF TypeScript'tir:
 * Deno, Supabase, OpenAI veya ağ bağımlılığı yoktur. Böylece hem Edge Function
 * içinde hem de testlerde (node --experimental-strip-types) çalışır.
 */

// ── Koşullar ────────────────────────────────────────────────────────────────

export type StoryCondition =
  | { all: StoryCondition[] }
  | { any: StoryCondition[] }
  | { not: StoryCondition }
  | { flag: { key: string; equals: boolean } }
  | { metric: { key: string; gte?: number; lte?: number } }
  | { beatCompleted: string }
  | { beatNotCompleted: string }
  | { secretRevealed: string }
  | { secretNotRevealed: string }
  | { turnNumber: { gte?: number; lte?: number } }
  | { sceneTurnNumber: { gte?: number; lte?: number } }
  | { fact: { key: string; equals: string } }
  | { threadActive: string }
  | { always: true };

// ── Etkiler ─────────────────────────────────────────────────────────────────

export interface StoryEffects {
  setFlags?: Record<string, boolean>;
  metricChanges?: Record<string, number>;
  setFacts?: Record<string, string>;
  completeBeats?: string[];
  revealSecrets?: string[];
  openThreads?: string[];
  closeThreads?: string[];
  setEmotionalPhase?: string;
  addMemories?: ProposedMemory[];
}

export interface ProposedMemory {
  memoryType: MemoryType;
  subjectType?: "player" | "character" | "world";
  subjectSlug?: string | null;
  content: string;
  importance?: number;
  emotionalWeight?: number;
  visibilityScope?: string[];
}

export type MemoryType =
  | "fact"
  | "promise"
  | "preference"
  | "conflict"
  | "romantic_moment"
  | "revelation"
  | "decision"
  | "relationship_change"
  | "character_observation"
  | "world_event";

// ── Çalışma zamanı durumu ───────────────────────────────────────────────────

export interface StoryRuntimeState {
  relationshipMetrics: Record<string, number>; // "kerem_trust" -> 31
  flags: Record<string, boolean>;
  facts: Record<string, string>;
  revealedSecrets: string[];
  completedBeats: string[];
  activeThreads: string[];
  emotionalPhase: string;
  sceneTurnNumber: number;
}

export function emptyRuntimeState(): StoryRuntimeState {
  return {
    relationshipMetrics: {},
    flags: {},
    facts: {},
    revealedSecrets: [],
    completedBeats: [],
    activeThreads: [],
    emotionalPhase: "neutral",
    sceneTurnNumber: 0,
  };
}

// ── İçerik ──────────────────────────────────────────────────────────────────

export interface CharacterDefinition {
  slug: string;
  role: "romance" | "support" | "antagonist" | "family" | "narrator";
  isRomanceRoute: boolean;
  baseProfile: {
    name: string;
    age: number;
    occupation?: string;
    traits: string[];
    speechStyle?: Record<string, string | boolean>;
    goals?: string[];
    fears?: string[];
  };
  knowledgeScope: {
    knowsSecrets?: string[];
    presentInScenes?: string[];
    canLearnFrom?: string[];
  };
  behaviorRules: {
    must?: string[];
    mustNot?: string[];
  };
}

export interface SceneDefinition {
  slug: string;
  /** Sahnenin bağlı olduğu bölüm; bölüm sonu ekranı ve paywall bununla çalışır. */
  episodeSlug?: string | null;
  sceneType: "intro" | "dialogue" | "confrontation" | "montage" | "ending";
  orderIndex: number;
  entryCondition?: StoryCondition;
  completionCondition?: StoryCondition;
  directorConfig: {
    location: string;
    participants: string[];
    openingEmotion: string;
    targetEmotion: string;
    endingEmotion: string;
    minimumTurns: number;
    maximumTurns: number;
    requiredBeats: string[];
    forbiddenReveals: string[];
    nextSceneSlug?: string | null;
    /**
     * Dallanan hikâyeler için sıradaki sahne ADAYLARI.
     *
     * Tek doğrusal yolda `nextSceneSlug` yeterlidir. Ama oyuncu bir rota
     * seçtiğinde (ör. "Kaan'ın tarafı" / "Mira'nın tarafı") aynı sahneden
     * farklı sahnelere gidilir. Motor adayları sırayla dener ve
     * `entryCondition`'ı sağlanan İLKİNİ seçer.
     */
    nextSceneOptions?: string[];
    checkpointLabel?: string;
  };
  staticOpening?: { narration?: string; messages?: unknown[] };
}

export interface BeatDefinition {
  slug: string;
  sceneSlug: string;
  description: string;
  triggerCondition: StoryCondition;
  effects: StoryEffects;
  priority: number;
  isRequired: boolean;
}

export interface SecretDefinition {
  slug: string;
  truth: string;
  knownBy: string[]; // karakter slug'ları; "player" da olabilir
  revealCondition: StoryCondition;
}

export interface EpisodeDefinition {
  slug: string;
  orderIndex: number;
  title: string;
  isFree: boolean;
  unlockCostCrystals: number;
}

export interface StoryDefinition {
  slug: string;
  version: number;
  metrics: string[];
  entrySceneSlug: string;
  episodes: EpisodeDefinition[];
  characters: CharacterDefinition[];
  scenes: SceneDefinition[];
  beats: BeatDefinition[];
  secrets: SecretDefinition[];
  endings: { slug: string; title: string; condition: StoryCondition; priority: number }[];
}

// ── Oyuncu ve oturum ────────────────────────────────────────────────────────

export interface PlayerProfile {
  name: string;
  pronouns: string;
  age?: number | null;
  occupation?: string | null;
  personality: Record<string, string>;
  boundaries: {
    romanceLevel?: "low" | "medium" | "high";
    jealousyLevel?: "low" | "medium" | "high";
    violenceLevel?: "low" | "medium" | "high";
    fadeToBlack?: boolean;
    blockedTopics?: string[];
  };
}

export interface RelationshipSnapshot {
  characterSlug: string;
  trust: number;
  attraction: number;
  respect: number;
  resentment: number;
  fear: number;
  intimacyStage: string;
}

export interface MemoryRecord {
  id: string;
  content: string;
  memoryType: MemoryType;
  importance: number;
  emotionalWeight: number;
  visibilityScope: string[];
  turnNumber: number;
  isUserPinned: boolean;
  embedding?: number[] | null;
}

export interface StoryMessageRecord {
  role: "player" | "character" | "narrator" | "system";
  characterSlug?: string | null;
  content: string;
  messageType: string;
}

/** Turn işlenirken taşınan tam bağlam. */
export interface StoryContext {
  sessionId: string;
  userId: string;
  storyVersion: number;
  turnNumber: number;
  stateVersion: number;
  locale: string;
  story: StoryDefinition;
  currentScene: SceneDefinition;
  /** DB uuid'i — motor kullanmaz, yalnızca kayıt katmanı için taşınır. */
  currentSceneId: string;
  runtimeState: StoryRuntimeState;
  relationships: RelationshipSnapshot[];
  player: PlayerProfile;
  recentMessages: StoryMessageRecord[];
  memories: MemoryRecord[];
  isPremium: boolean;
  /** Kristalle açılmış bölümler (abonelikten bağımsız kalıcı erişim). */
  unlockedEpisodeSlugs: string[];
}

// ── Oyuncu girdisi ──────────────────────────────────────────────────────────

export type PlayerInputType =
  | "dialogue"
  | "action"
  | "inner_thought"
  | "choice"
  | "director_action";

export interface PlayerInput {
  type: PlayerInputType;
  text: string;
  choiceId?: string;
}

export type DirectorMode =
  | "automatic"
  | "stay_in_moment"
  | "progress_story"
  | "increase_tension"
  | "soften_tone";

// ── Model çıktısı ───────────────────────────────────────────────────────────

export type Emotion =
  | "neutral"
  | "amused"
  | "angry"
  | "hurt"
  | "jealous"
  | "vulnerable"
  | "affectionate"
  | "shocked";

export interface StoryTurnOutput {
  narration: string;
  messages: {
    characterSlug: string;
    text: string;
    emotion: Emotion;
    gesture: string | null;
  }[];
  suggestedChoices: {
    id: string;
    label: string;
    tone: "safe" | "bold" | "vulnerable" | "unexpected";
    inputType: "dialogue" | "action" | "inner_thought";
  }[];
  proposedEffects: {
    metricChanges: Record<string, number>;
    flagsToSet: Record<string, boolean>;
    completedBeats: string[];
    revealedSecrets: string[];
    memories: ProposedMemory[];
  };
  sceneControl: {
    shouldCompleteScene: boolean;
    nextSceneSuggestion: string | null;
    emotionalPhase: string;
  };
}

// ── Canon bağlamı ───────────────────────────────────────────────────────────

/** Model çağrısından ÖNCE hesaplanır; çıktıyı doğrulamak için kullanılır. */
export interface CanonContext {
  sceneSlug: string;
  activeCharacterSlugs: string[];
  allowedSecretReveals: string[];
  forbiddenSecretReveals: string[];
  allowedBeatCompletions: string[];
  characterKnowledge: Record<string, KnowledgeItem[]>;
  metricKeys: string[];
  maxMetricDelta: number;
  sceneCanComplete: boolean;
  nextSceneSlug: string | null;
  targetEmotion: string;
  pendingRequiredBeats: string[];
}

export interface KnowledgeItem {
  kind: "secret" | "memory" | "fact" | "relationship";
  content: string;
  source: string;
}

// ── Hata ────────────────────────────────────────────────────────────────────

export const CANON_VIOLATIONS = {
  ILLEGAL_SECRET_REVEAL: "ILLEGAL_SECRET_REVEAL",
  UNKNOWN_CHARACTER: "UNKNOWN_CHARACTER",
  CHARACTER_NOT_IN_SCENE: "CHARACTER_NOT_IN_SCENE",
  ILLEGAL_BEAT_COMPLETION: "ILLEGAL_BEAT_COMPLETION",
  METRIC_DELTA_TOO_LARGE: "METRIC_DELTA_TOO_LARGE",
  UNKNOWN_METRIC: "UNKNOWN_METRIC",
  ILLEGAL_SCENE_COMPLETION: "ILLEGAL_SCENE_COMPLETION",
  ILLEGAL_SCENE_TRANSITION: "ILLEGAL_SCENE_TRANSITION",
  MEMORY_SCOPE_LEAK: "MEMORY_SCOPE_LEAK",
  EMPTY_OUTPUT: "EMPTY_OUTPUT",
} as const;

export type CanonViolationCode =
  (typeof CANON_VIOLATIONS)[keyof typeof CANON_VIOLATIONS];

export interface CanonViolation {
  code: CanonViolationCode;
  detail: string;
  /** true ise çıktı düzeltilebilir; false ise tamamen reddedilir. */
  repairable: boolean;
}

export class InvalidStoryOutputError extends Error {
  violations: CanonViolation[];
  constructor(violations: CanonViolation[]) {
    super(`CANON_VIOLATION: ${violations.map((v) => v.code).join(", ")}`);
    this.name = "InvalidStoryOutputError";
    this.violations = violations;
  }
}
