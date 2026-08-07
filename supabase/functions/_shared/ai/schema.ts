import type { StoryTurnOutput } from "../story-engine/types.ts";

/**
 * Model çıktısının sözleşmesi.
 *
 * Aynı tanım iki yerde kullanılır:
 *  1. OpenAI Responses API'ye `text.format = {type:"json_schema", strict:true}`
 *     olarak gönderilir (modelin şemaya uyması zorunlu kılınır).
 *  2. Gelen cevap ayrıca burada RUNTIME'da doğrulanır — sağlayıcıya güvenmeyiz.
 *
 * Not: strict mode tüm alanların `required` olmasını ve
 * `additionalProperties:false` olmasını ister. Opsiyonellik `nullable` ile ifade edilir.
 */

export const EMOTIONS = [
  "neutral",
  "amused",
  "angry",
  "hurt",
  "jealous",
  "vulnerable",
  "affectionate",
  "shocked",
] as const;

export const CHOICE_TONES = ["safe", "bold", "vulnerable", "unexpected"] as const;
export const INPUT_TYPES = ["dialogue", "action", "inner_thought"] as const;
export const MEMORY_TYPES = [
  "fact",
  "promise",
  "preference",
  "conflict",
  "romantic_moment",
  "revelation",
  "decision",
  "relationship_change",
  "character_observation",
  "world_event",
] as const;

export const STORY_TURN_JSON_SCHEMA = {
  name: "story_turn_output",
  strict: true,
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["narration", "messages", "suggestedChoices", "proposedEffects", "sceneControl"],
    properties: {
      narration: { type: "string", maxLength: 1200 },
      messages: {
        type: "array",
        minItems: 1,
        maxItems: 4,
        items: {
          type: "object",
          additionalProperties: false,
          required: ["characterSlug", "text", "emotion", "gesture"],
          properties: {
            characterSlug: { type: "string" },
            text: { type: "string", maxLength: 600 },
            emotion: { type: "string", enum: [...EMOTIONS] },
            gesture: { type: ["string", "null"], maxLength: 300 },
          },
        },
      },
      suggestedChoices: {
        type: "array",
        minItems: 2,
        maxItems: 4,
        items: {
          type: "object",
          additionalProperties: false,
          required: ["id", "label", "tone", "inputType"],
          properties: {
            id: { type: "string" },
            label: { type: "string", maxLength: 140 },
            tone: { type: "string", enum: [...CHOICE_TONES] },
            inputType: { type: "string", enum: [...INPUT_TYPES] },
          },
        },
      },
      proposedEffects: {
        type: "object",
        additionalProperties: false,
        required: ["metricChanges", "flagsToSet", "completedBeats", "revealedSecrets", "memories"],
        properties: {
          metricChanges: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["key", "delta"],
              properties: {
                key: { type: "string" },
                delta: { type: "integer", minimum: -10, maximum: 10 },
              },
            },
          },
          flagsToSet: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["key", "value"],
              properties: { key: { type: "string" }, value: { type: "boolean" } },
            },
          },
          completedBeats: { type: "array", items: { type: "string" } },
          revealedSecrets: { type: "array", items: { type: "string" } },
          memories: {
            type: "array",
            maxItems: 4,
            items: {
              type: "object",
              additionalProperties: false,
              required: ["memoryType", "content", "importance", "emotionalWeight", "visibleTo"],
              properties: {
                memoryType: { type: "string", enum: [...MEMORY_TYPES] },
                content: { type: "string", maxLength: 240 },
                importance: { type: "number", minimum: 0, maximum: 1 },
                emotionalWeight: { type: "number", minimum: -1, maximum: 1 },
                visibleTo: { type: "array", items: { type: "string" } },
              },
            },
          },
        },
      },
      sceneControl: {
        type: "object",
        additionalProperties: false,
        required: ["shouldCompleteScene", "nextSceneSuggestion", "emotionalPhase"],
        properties: {
          shouldCompleteScene: { type: "boolean" },
          nextSceneSuggestion: { type: ["string", "null"] },
          emotionalPhase: { type: "string", maxLength: 60 },
        },
      },
    },
  },
} as const;

export class SchemaValidationError extends Error {
  issues: string[];
  constructor(issues: string[]) {
    super(`INVALID_MODEL_OUTPUT: ${issues.join("; ")}`);
    this.name = "SchemaValidationError";
    this.issues = issues;
  }
}

/**
 * Ham model cevabını doğrular ve iç tiplere çevirir.
 * `metricChanges`/`flagsToSet` modelden dizi olarak gelir (strict şema Record
 * desteklemez), burada Record'a dönüştürülür.
 */
export function parseStoryTurnOutput(raw: unknown): StoryTurnOutput {
  const issues: string[] = [];
  const obj = expectObject(raw, "root", issues);
  if (!obj) throw new SchemaValidationError(issues);

  const narration = expectString(obj.narration, "narration", issues, 1200) ?? "";

  const messages = expectArray(obj.messages, "messages", issues, 1, 4).map((item, i) => {
    const m = expectObject(item, `messages[${i}]`, issues) ?? {};
    return {
      characterSlug: expectString(m.characterSlug, `messages[${i}].characterSlug`, issues) ?? "",
      text: expectString(m.text, `messages[${i}].text`, issues, 600) ?? "",
      emotion: expectEnum(m.emotion, EMOTIONS, `messages[${i}].emotion`, issues) ?? "neutral",
      gesture: typeof m.gesture === "string" ? m.gesture.slice(0, 300) : null,
    };
  });

  const suggestedChoices = expectArray(
    obj.suggestedChoices,
    "suggestedChoices",
    issues,
    2,
    4,
  ).map((item, i) => {
    const c = expectObject(item, `suggestedChoices[${i}]`, issues) ?? {};
    return {
      id: expectString(c.id, `suggestedChoices[${i}].id`, issues) ?? `choice_${i}`,
      label: expectString(c.label, `suggestedChoices[${i}].label`, issues, 140) ?? "",
      tone: expectEnum(c.tone, CHOICE_TONES, `suggestedChoices[${i}].tone`, issues) ?? "safe",
      inputType:
        expectEnum(c.inputType, INPUT_TYPES, `suggestedChoices[${i}].inputType`, issues) ??
        "dialogue",
    };
  });

  const effectsRaw = expectObject(obj.proposedEffects, "proposedEffects", issues) ?? {};
  const sceneRaw = expectObject(obj.sceneControl, "sceneControl", issues) ?? {};

  if (issues.length > 0) throw new SchemaValidationError(issues);

  return {
    narration,
    messages,
    suggestedChoices,
    proposedEffects: {
      metricChanges: pairsToRecord(effectsRaw.metricChanges, "key", "delta"),
      flagsToSet: pairsToRecord(effectsRaw.flagsToSet, "key", "value"),
      completedBeats: toStringArray(effectsRaw.completedBeats),
      revealedSecrets: toStringArray(effectsRaw.revealedSecrets),
      memories: Array.isArray(effectsRaw.memories)
        ? effectsRaw.memories.slice(0, 4).map((item) => {
          const m = item as Record<string, unknown>;
          return {
            memoryType: (m.memoryType as StoryTurnOutput["proposedEffects"]["memories"][number]["memoryType"]) ??
              "fact",
            content: String(m.content ?? "").slice(0, 240),
            importance: clampNumber(m.importance, 0, 1, 0.5),
            emotionalWeight: clampNumber(m.emotionalWeight, -1, 1, 0),
            visibilityScope: toStringArray(m.visibleTo ?? m.visibilityScope),
          };
        })
        : [],
    },
    sceneControl: {
      shouldCompleteScene: sceneRaw.shouldCompleteScene === true,
      nextSceneSuggestion:
        typeof sceneRaw.nextSceneSuggestion === "string" ? sceneRaw.nextSceneSuggestion : null,
      emotionalPhase: String(sceneRaw.emotionalPhase ?? "neutral").slice(0, 60),
    },
  };
}

// ── küçük doğrulama yardımcıları (bağımlılıksız) ─────────────────────────────

function expectObject(
  value: unknown,
  path: string,
  issues: string[],
): Record<string, unknown> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    issues.push(`${path}: nesne bekleniyordu`);
    return null;
  }
  return value as Record<string, unknown>;
}

function expectString(
  value: unknown,
  path: string,
  issues: string[],
  maxLength?: number,
): string | null {
  if (typeof value !== "string") {
    issues.push(`${path}: metin bekleniyordu`);
    return null;
  }
  return maxLength ? value.slice(0, maxLength) : value;
}

function expectArray(
  value: unknown,
  path: string,
  issues: string[],
  min: number,
  max: number,
): unknown[] {
  if (!Array.isArray(value)) {
    issues.push(`${path}: dizi bekleniyordu`);
    return [];
  }
  if (value.length < min) issues.push(`${path}: en az ${min} eleman gerekli`);
  return value.slice(0, max);
}

function expectEnum<T extends readonly string[]>(
  value: unknown,
  allowed: T,
  path: string,
  issues: string[],
): T[number] | null {
  if (typeof value !== "string" || !allowed.includes(value)) {
    issues.push(`${path}: geçersiz değer "${String(value)}"`);
    return null;
  }
  return value as T[number];
}

function pairsToRecord<V>(value: unknown, keyField: string, valueField: string): Record<string, V> {
  const out: Record<string, V> = {};
  if (!Array.isArray(value)) return out;
  for (const item of value) {
    if (typeof item !== "object" || item === null) continue;
    const record = item as Record<string, unknown>;
    const key = record[keyField];
    if (typeof key === "string") out[key] = record[valueField] as V;
  }
  return out;
}

function toStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === "number" && Number.isFinite(value) ? value : fallback;
  return Math.min(max, Math.max(min, n));
}
