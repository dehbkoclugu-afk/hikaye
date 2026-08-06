/// <reference lib="deno.ns" />
import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";

// ── CORS ────────────────────────────────────────────────────────────────────

export const corsHeaders = {
  "Access-Control-Allow-Origin": Deno.env.get("ALLOWED_ORIGIN") ?? "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-app-version",
  "Access-Control-Allow-Methods": "POST, PATCH, DELETE, OPTIONS",
};

// ── Hata modeli ─────────────────────────────────────────────────────────────

/** İstemcinin karşılayabildiği hata kodları — packages/app_contracts ile aynı. */
export const ERROR_CODES = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  SESSION_NOT_FOUND: 404,
  SESSION_STATE_CONFLICT: 409,
  IDEMPOTENCY_IN_PROGRESS: 409,
  RATE_LIMITED: 429,
  DAILY_QUOTA_EXCEEDED: 402,
  INSUFFICIENT_CRYSTALS: 402,
  PREMIUM_REQUIRED: 402,
  CONTENT_BLOCKED: 422,
  INVALID_REQUEST: 400,
  AI_GENERATION_FAILED: 503,
  INTERNAL: 500,
} as const;

export type ErrorCode = keyof typeof ERROR_CODES;

export class AppError extends Error {
  code: ErrorCode;
  details: Record<string, unknown>;
  constructor(code: ErrorCode, message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.details = details;
  }
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

export function errorResponse(error: unknown, requestId: string): Response {
  if (error instanceof AppError) {
    return jsonResponse(
      { error: { code: error.code, message: error.message, details: error.details, requestId } },
      ERROR_CODES[error.code],
    );
  }

  console.error(JSON.stringify({ level: "error", requestId, error: String(error) }));
  return jsonResponse(
    { error: { code: "INTERNAL", message: "Beklenmeyen bir hata oluştu.", requestId } },
    500,
  );
}

export function handleOptions(request: Request): Response | null {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  return null;
}

// ── Supabase istemcileri ────────────────────────────────────────────────────

/** RLS'i BYPASS eder. Yalnızca doğrulanmış kullanıcı kimliğiyle kullanılır. */
export function serviceClient(): SupabaseClient {
  return createClient(
    requireEnv("SUPABASE_URL"),
    requireEnv("SUPABASE_SERVICE_ROLE_KEY"),
    { auth: { persistSession: false } },
  );
}

/** Kullanıcının JWT'siyle çalışır; RLS uygulanır. */
export function userClient(request: Request): SupabaseClient {
  return createClient(requireEnv("SUPABASE_URL"), requireEnv("SUPABASE_ANON_KEY"), {
    global: { headers: { Authorization: request.headers.get("Authorization") ?? "" } },
    auth: { persistSession: false },
  });
}

export interface AuthenticatedUser {
  id: string;
  email: string | null;
}

export async function requireAuthenticatedUser(request: Request): Promise<AuthenticatedUser> {
  const authHeader = request.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    throw new AppError("UNAUTHENTICATED", "Oturum bulunamadı.");
  }

  const { data, error } = await serviceClient().auth.getUser(authHeader.replace("Bearer ", ""));
  if (error || !data.user) {
    throw new AppError("UNAUTHENTICATED", "Oturum geçersiz.");
  }
  return { id: data.user.id, email: data.user.email ?? null };
}

export function requireEnv(key: string): string {
  const value = Deno.env.get(key);
  if (!value) throw new Error(`MISSING_ENV: ${key}`);
  return value;
}

export function envRecord(): Record<string, string | undefined> {
  return Deno.env.toObject();
}

// ── Rate limit ──────────────────────────────────────────────────────────────

const RATE_LIMITS: Record<string, { windowSeconds: number; max: number }> = {
  "story-turn": { windowSeconds: 60, max: 20 },
  "story-start": { windowSeconds: 300, max: 10 },
  "story-branch": { windowSeconds: 300, max: 20 },
};

/**
 * Postgres tabanlı sabit pencere sayacı. Edge Function örnekleri arasında
 * paylaşıldığı için in-memory sayaç kullanılamaz.
 */
export async function enforceRateLimit(
  client: SupabaseClient,
  userId: string,
  key: string,
): Promise<void> {
  const limit = RATE_LIMITS[key];
  if (!limit) return;

  const windowStart = Math.floor(Date.now() / 1000 / limit.windowSeconds);
  const counterKey = `rl:${key}:${windowStart}`;

  const { data, error } = await client.rpc("consume_daily_quota", {
    p_user_id: userId,
    p_counter_key: counterKey,
    p_limit: limit.max,
  });

  if (error?.message?.includes("DAILY_QUOTA_EXCEEDED")) {
    throw new AppError("RATE_LIMITED", "Çok hızlı gidiyorsun. Birkaç saniye bekle.", {
      retryAfterSeconds: limit.windowSeconds,
    });
  }
  if (error) throw error;
  void data;
}

// ── Log ─────────────────────────────────────────────────────────────────────

export function log(level: "info" | "warn" | "error", requestId: string, payload: Record<string, unknown>) {
  console.log(JSON.stringify({ level, requestId, ts: new Date().toISOString(), ...payload }));
}

export function newRequestId(): string {
  return crypto.randomUUID();
}
