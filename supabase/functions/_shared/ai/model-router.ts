/**
 * Model seçimi ve maliyet hesabı.
 * Model adları KOD İÇİNE SABİTLENMEZ; environment'tan okunur ve
 * her turn'de `ai_usage_logs` tablosuna yazılır.
 */

export type ModelTier = "economy" | "standard" | "premium";

export interface ModelRoutingContext {
  isPremiumScene: boolean;
  isSubscriber: boolean;
  isCanonRepair: boolean;
  isMemoryExtraction: boolean;
  isEmbedding?: boolean;
  sceneType: string;
}

export function selectModelTier(context: ModelRoutingContext): ModelTier {
  if (context.isMemoryExtraction) return "economy";
  // Kullanıcının kristal harcadığı "premium sahne" en iyi modeli hak eder.
  if (context.isPremiumScene) return "premium";
  // Canon onarımı ucuz modelle yapılırsa ikinci kez bozulur.
  if (context.isCanonRepair) return "premium";
  if (context.sceneType === "ending") return "premium";
  return "standard";
}

export interface ModelConfig {
  id: string;
  inputCostPerMillion: number;
  outputCostPerMillion: number;
  cachedInputCostPerMillion: number;
  maxOutputTokens: number;
}

export function loadModelConfig(env: Record<string, string | undefined>): Record<ModelTier, ModelConfig> {
  return {
    economy: {
      id: required(env, "OPENAI_MODEL_ECONOMY"),
      inputCostPerMillion: num(env.OPENAI_COST_ECONOMY_IN, 0.10),
      outputCostPerMillion: num(env.OPENAI_COST_ECONOMY_OUT, 0.60),
      cachedInputCostPerMillion: num(env.OPENAI_COST_ECONOMY_CACHED, 0.01),
      maxOutputTokens: 1200,
    },
    standard: {
      id: required(env, "OPENAI_MODEL_STANDARD"),
      inputCostPerMillion: num(env.OPENAI_COST_STANDARD_IN, 1.00),
      outputCostPerMillion: num(env.OPENAI_COST_STANDARD_OUT, 6.00),
      cachedInputCostPerMillion: num(env.OPENAI_COST_STANDARD_CACHED, 0.10),
      maxOutputTokens: 2000,
    },
    premium: {
      id: required(env, "OPENAI_MODEL_PREMIUM"),
      inputCostPerMillion: num(env.OPENAI_COST_PREMIUM_IN, 2.50),
      outputCostPerMillion: num(env.OPENAI_COST_PREMIUM_OUT, 15.00),
      cachedInputCostPerMillion: num(env.OPENAI_COST_PREMIUM_CACHED, 0.25),
      maxOutputTokens: 2400,
    },
  };
}

export function estimateCostUsd(
  config: ModelConfig,
  usage: { inputTokens: number; outputTokens: number; cachedTokens?: number },
): number {
  const cached = usage.cachedTokens ?? 0;
  const freshInput = Math.max(0, usage.inputTokens - cached);
  const cost =
    (freshInput / 1_000_000) * config.inputCostPerMillion +
    (cached / 1_000_000) * config.cachedInputCostPerMillion +
    (usage.outputTokens / 1_000_000) * config.outputCostPerMillion;
  return Number(cost.toFixed(6));
}

function required(env: Record<string, string | undefined>, key: string): string {
  const value = env[key];
  if (!value) throw new Error(`MISSING_ENV: ${key}`);
  return value;
}

function num(value: string | undefined, fallback: number): number {
  const parsed = value ? Number(value) : NaN;
  return Number.isFinite(parsed) ? parsed : fallback;
}
