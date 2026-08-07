import type {
  BeatDefinition,
  CharacterDefinition,
  MemoryRecord,
  SceneDefinition,
  SecretDefinition,
  StoryContext,
  StoryDefinition,
  StoryRuntimeState,
} from "../functions/_shared/story-engine/types.ts";
import { emptyRuntimeState } from "../functions/_shared/story-engine/types.ts";

export const kerem: CharacterDefinition = {
  slug: "kerem",
  role: "romance",
  isRomanceRoute: true,
  baseProfile: {
    name: "Kerem Arslan",
    age: 31,
    occupation: "Holding varisi",
    traits: ["kontrollü", "gururlu"],
    goals: ["şirketi kurtarmak"],
    fears: ["terk edilmek"],
  },
  knowledgeScope: { knowsSecrets: ["kerem_childhood_connection", "father_debt"] },
  behaviorRules: { mustNot: ["Yalvarmaz"] },
};

export const selin: CharacterDefinition = {
  slug: "selin",
  role: "antagonist",
  isRomanceRoute: false,
  baseProfile: { name: "Selin Arslan", age: 58, traits: ["hesapçı"] },
  knowledgeScope: { knowsSecrets: ["father_debt"] },
  behaviorRules: {},
};

export const secrets: SecretDefinition[] = [
  {
    slug: "father_debt",
    truth: "Oyuncunun babası holdinge borçludur.",
    knownBy: ["kerem", "selin"],
    revealCondition: { sceneTurnNumber: { gte: 2 } },
  },
  {
    slug: "kerem_childhood_connection",
    truth:
      "Kerem oyuncuyu çocukluğundan tanır, cenazede görmüş ve unutmamıştır.",
    knownBy: ["kerem"],
    revealCondition: { metric: { key: "kerem_trust", gte: 55 } },
  },
];

export const boardroomScene: SceneDefinition = {
  slug: "boardroom_contract",
  sceneType: "intro",
  orderIndex: 1,
  entryCondition: {},
  completionCondition: { beatCompleted: "beat_contract_signed" },
  directorConfig: {
    location: "toplantı odası",
    participants: ["player", "kerem"],
    openingEmotion: "cold_tension",
    targetEmotion: "curiosity",
    endingEmotion: "shock",
    minimumTurns: 5,
    maximumTurns: 12,
    requiredBeats: ["beat_contract_signed"],
    forbiddenReveals: ["kerem_childhood_connection"],
    nextSceneSlug: "elevator_aftermath",
    checkpointLabel: "Sözleşme",
  },
};

export const elevatorScene: SceneDefinition = {
  ...boardroomScene,
  slug: "elevator_aftermath",
  orderIndex: 2,
  entryCondition: { flag: { key: "contract_signed", equals: true } },
  completionCondition: {},
  directorConfig: {
    ...boardroomScene.directorConfig,
    requiredBeats: [],
    nextSceneSlug: null,
    minimumTurns: 2,
    maximumTurns: 6,
  },
};

export const beats: BeatDefinition[] = [
  {
    slug: "beat_contract_presented",
    sceneSlug: "boardroom_contract",
    description: "Kerem teklifi sunar.",
    triggerCondition: { sceneTurnNumber: { gte: 1 } },
    effects: { setFlags: { contract_offered: true } },
    priority: 100,
    isRequired: false,
  },
  {
    slug: "beat_contract_signed",
    sceneSlug: "boardroom_contract",
    description: "Oyuncu imzalar.",
    triggerCondition: {
      all: [{ beatCompleted: "beat_contract_presented" }, { sceneTurnNumber: { gte: 5 } }],
    },
    effects: {
      setFlags: { contract_signed: true },
      metricChanges: { kerem_respect: 5 },
    },
    priority: 80,
    isRequired: true,
  },
];

export const story: StoryDefinition = {
  slug: "contract_marriage",
  version: 1,
  metrics: ["trust", "attraction", "respect", "resentment"],
  entrySceneSlug: "boardroom_contract",
  episodes: [],
  characters: [kerem, selin],
  scenes: [boardroomScene, elevatorScene],
  beats,
  secrets,
  endings: [
    { slug: "ending_cold", title: "Sadece İş", condition: { always: true }, priority: 10 },
  ],
};

export function stateWith(overrides: Partial<StoryRuntimeState> = {}): StoryRuntimeState {
  return { ...emptyRuntimeState(), ...overrides };
}

export function memory(overrides: Partial<MemoryRecord> = {}): MemoryRecord {
  return {
    id: overrides.id ?? crypto.randomUUID(),
    content: overrides.content ?? "bir anı",
    memoryType: overrides.memoryType ?? "fact",
    importance: overrides.importance ?? 0.5,
    emotionalWeight: overrides.emotionalWeight ?? 0,
    visibilityScope: overrides.visibilityScope ?? ["player"],
    turnNumber: overrides.turnNumber ?? 0,
    isUserPinned: overrides.isUserPinned ?? false,
    embedding: overrides.embedding ?? null,
  };
}

export function contextWith(overrides: Partial<StoryContext> = {}): StoryContext {
  return {
    sessionId: "session-1",
    userId: "user-1",
    storyVersion: 1,
    turnNumber: 3,
    stateVersion: 3,
    locale: "tr",
    story,
    currentScene: boardroomScene,
    currentSceneId: "scene-uuid-1",
    runtimeState: stateWith({ sceneTurnNumber: 3 }),
    relationships: [],
    player: {
      name: "Elif",
      pronouns: "o",
      personality: { tavır: "cesur" },
      boundaries: { fadeToBlack: true },
    },
    recentMessages: [],
    memories: [],
    isPremium: false,
    unlockedEpisodeSlugs: [],
    ...overrides,
  };
}
