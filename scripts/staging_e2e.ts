/**
 * Deployed Supabase staging ortamında gerçek bir hikâye turu smoke testi.
 * Geçici kullanıcı oluşturur ve finally bloğunda siler; kalıcı test verisi bırakmaz.
 */
import { createClient } from "@supabase/supabase-js";

const url = requireEnv("SUPABASE_URL");
const anonKey = requireEnv("SUPABASE_ANON_KEY");
const serviceKey = requireEnv("SUPABASE_SERVICE_ROLE_KEY");

const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
const client = createClient(url, anonKey, { auth: { persistSession: false } });
const suffix = crypto.randomUUID();
const email = `staging-smoke-${suffix}@example.invalid`;
const password = `Smoke-${suffix}-aA1!`;
let userId: string | undefined;

try {
  const created = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { display_name: "Staging Smoke", age_verified: true },
  });
  if (created.error || !created.data.user) throw created.error ?? new Error("TEST_USER_CREATE_FAILED");
  userId = created.data.user.id;

  const signedIn = await client.auth.signInWithPassword({ email, password });
  if (signedIn.error) throw signedIn.error;

  const profileUpdate = await admin
    .from("profiles")
    .update({ age_verified_at: new Date().toISOString() })
    .eq("id", userId);
  assertOk(profileUpdate, "profile age verification");

  const storyResult = await client
    .from("stories")
    .select("id, slug")
    .eq("status", "published")
    .order("published_at", { ascending: false })
    .limit(1)
    .single();
  assertOk(storyResult, "published story lookup");
  const story = storyResult.data!;

  const profileResult = await client
    .from("player_profiles")
    .insert({
      user_id: userId,
      name: "Smoke",
      age: 25,
      pronouns: "o",
      personality: { tone: "calm" },
      boundaries: { fade_to_black: true },
    })
    .select("id")
    .single();
  assertOk(profileResult, "player profile create");

  const started = await client.functions.invoke("story-start", {
    body: { storyId: story.id, playerProfileId: profileResult.data!.id },
  });
  assertFunctionOk(started, "story-start");
  const start = asObject(started.data, "story-start response");
  const sessionId = requiredString(start.sessionId, "story-start sessionId");
  const stateVersion = requiredNumber(start.stateVersion, "story-start stateVersion");

  const turned = await client.functions.invoke("story-turn", {
    body: {
      sessionId,
      idempotencyKey: crypto.randomUUID(),
      input: { type: "dialogue", text: "Buradayım. Şimdi ne yapıyoruz?" },
      directorMode: "automatic",
      clientStateVersion: stateVersion,
    },
  });
  assertFunctionOk(turned, "story-turn");
  const turn = asObject(turned.data, "story-turn response");
  const nextStateVersion = requiredNumber(turn.stateVersion, "story-turn stateVersion");
  if (nextStateVersion <= stateVersion) throw new Error("story-turn state version ilerlemedi");
  if (requiredNumber(turn.turnNumber, "story-turn turnNumber") < 1) {
    throw new Error("story-turn turn number ilerlemedi");
  }

  console.log(`✓ staging E2E: ${story.slug} / story-start → story-turn`);
} finally {
  await client.auth.signOut();
  if (userId) {
    const cleanup = await admin.auth.admin.deleteUser(userId);
    if (cleanup.error) console.error(`cleanup warning: ${cleanup.error.message}`);
  }
}

function assertOk(result: { error: unknown }, label: string): asserts result is { error: null; data: any } {
  if (result.error) throw new Error(`${label}: ${errorMessage(result.error)}`);
}

function assertFunctionOk(result: { error: unknown; data: unknown }, label: string) {
  if (result.error) throw new Error(`${label}: ${errorMessage(result.error)}`);
  const data = asObject(result.data, `${label} response`);
  if (data.error) throw new Error(`${label}: ${JSON.stringify(data.error)}`);
}

function asObject(value: unknown, label: string): Record<string, any> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${label} geçersiz`);
  return value as Record<string, any>;
}

function requiredString(value: unknown, label: string): string {
  if (typeof value !== "string" || !value) throw new Error(`${label} eksik`);
  return value;
}

function requiredNumber(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${label} eksik`);
  return value;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return JSON.stringify(error);
}

function requireEnv(key: string): string {
  const value = process.env[key];
  if (!value) throw new Error(`MISSING_ENV: ${key}`);
  return value;
}
