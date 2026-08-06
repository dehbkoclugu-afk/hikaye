import { STORY_TURN_JSON_SCHEMA, parseStoryTurnOutput } from "./schema.ts";
import { estimateCostUsd, type ModelConfig } from "./model-router.ts";
import type { StoryTurnOutput } from "../story-engine/types.ts";

/**
 * OpenAI Responses API istemcisi.
 *
 * Gizlilik kararı: canonical konuşma durumu bizim Postgres'imizdedir.
 * `store: false` gönderilir; sağlayıcı tarafında konuşma saklanmaz.
 */

const OPENAI_BASE_URL = "https://api.openai.com/v1";

export interface GenerationUsage {
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  latencyMs: number;
  model: string;
  estimatedCostUsd: number;
}

export interface GenerationResult {
  output: StoryTurnOutput;
  usage: GenerationUsage;
  requestId: string | null;
}

export class OpenAIError extends Error {
  status: number;
  code: string;
  retryable: boolean;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "OpenAIError";
    this.status = status;
    this.code = code;
    this.retryable = status === 429 || status >= 500;
  }
}

export interface PromptPayload {
  system: string;
  developer: string;
  user: string;
}

export async function generateStoryTurn(params: {
  apiKey: string;
  config: ModelConfig;
  prompt: PromptPayload;
  timeoutMs?: number;
}): Promise<GenerationResult> {
  const { apiKey, config, prompt, timeoutMs = 45_000 } = params;
  const startedAt = Date.now();

  const response = await fetchWithRetry(
    `${OPENAI_BASE_URL}/responses`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: config.id,
        store: false,
        max_output_tokens: config.maxOutputTokens,
        input: [
          { role: "system", content: prompt.system },
          { role: "developer", content: prompt.developer },
          { role: "user", content: prompt.user },
        ],
        text: {
          format: {
            type: "json_schema",
            name: STORY_TURN_JSON_SCHEMA.name,
            strict: STORY_TURN_JSON_SCHEMA.strict,
            schema: STORY_TURN_JSON_SCHEMA.schema,
          },
        },
      }),
    },
    timeoutMs,
  );

  const body = await response.json();

  if (!response.ok) {
    throw new OpenAIError(
      response.status,
      body?.error?.code ?? "unknown",
      body?.error?.message ?? "OpenAI isteği başarısız",
    );
  }

  const text = extractOutputText(body);
  const output = parseStoryTurnOutput(JSON.parse(text));

  const usage = {
    inputTokens: body?.usage?.input_tokens ?? 0,
    outputTokens: body?.usage?.output_tokens ?? 0,
    cachedTokens: body?.usage?.input_tokens_details?.cached_tokens ?? 0,
    latencyMs: Date.now() - startedAt,
    model: config.id,
    estimatedCostUsd: 0,
  };
  usage.estimatedCostUsd = estimateCostUsd(config, usage);

  return { output, usage, requestId: response.headers.get("x-request-id") };
}

/** Responses API çıktısındaki ilk metin bloğunu alır. */
export function extractOutputText(body: Record<string, unknown>): string {
  if (typeof body.output_text === "string" && body.output_text.length > 0) {
    return body.output_text;
  }
  const output = body.output as Array<Record<string, unknown>> | undefined;
  for (const item of output ?? []) {
    const content = item.content as Array<Record<string, unknown>> | undefined;
    for (const part of content ?? []) {
      if (typeof part.text === "string") return part.text;
    }
  }
  throw new OpenAIError(502, "empty_output", "Model boş cevap döndürdü");
}

export async function createEmbedding(params: {
  apiKey: string;
  model: string;
  input: string;
}): Promise<number[]> {
  const response = await fetchWithRetry(
    `${OPENAI_BASE_URL}/embeddings`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${params.apiKey}`,
      },
      body: JSON.stringify({ model: params.model, input: params.input }),
    },
    15_000,
  );

  const body = await response.json();
  if (!response.ok) {
    throw new OpenAIError(response.status, "embedding_failed", body?.error?.message ?? "");
  }
  return body.data[0].embedding as number[];
}

async function fetchWithRetry(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  attempt = 0,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    if ((response.status === 429 || response.status >= 500) && attempt < 2) {
      clearTimeout(timer);
      await sleep(2 ** attempt * 500);
      return fetchWithRetry(url, init, timeoutMs, attempt + 1);
    }
    return response;
  } catch (error) {
    if (attempt < 2) {
      await sleep(2 ** attempt * 500);
      return fetchWithRetry(url, init, timeoutMs, attempt + 1);
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
