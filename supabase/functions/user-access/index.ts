/// <reference lib="deno.ns" />
/**
 * GET /functions/v1/user-access
 *
 * İstemcinin paywall ve limit göstergesi için tek kaynağı.
 * İstemci abonelik durumunu RevenueCat SDK'sından da okuyabilir; ama
 * ERİŞİM KARARI her zaman burada (sunucuda) verilir.
 */
import {
  errorResponse,
  handleOptions,
  jsonResponse,
  newRequestId,
  requireAuthenticatedUser,
  serviceClient,
} from "../_shared/http.ts";

Deno.serve(async (request) => {
  const preflight = handleOptions(request);
  if (preflight) return preflight;

  const requestId = newRequestId();

  try {
    const user = await requireAuthenticatedUser(request);
    const admin = serviceClient();
    const freeLimit = Number(Deno.env.get("FREE_DAILY_TURNS") ?? 20);

    const [entitlement, wallet, usage, flags] = await Promise.all([
      admin.from("entitlement_snapshots").select("*").eq("user_id", user.id).maybeSingle(),
      admin.from("wallets").select("crystal_balance").eq("user_id", user.id).maybeSingle(),
      admin
        .from("usage_counters")
        .select("used")
        .eq("user_id", user.id)
        .eq("counter_key", "story_turn")
        .eq("usage_date", new Date().toISOString().slice(0, 10))
        .maybeSingle(),
      admin.from("feature_flags").select("key, enabled, rollout_percentage"),
    ]);

    const isPremium = Boolean(entitlement.data?.is_premium) &&
      (!entitlement.data?.expires_at || new Date(entitlement.data.expires_at) > new Date());

    return jsonResponse({
      isPremium,
      expiresAt: entitlement.data?.expires_at ?? null,
      willRenew: entitlement.data?.will_renew ?? false,
      crystalBalance: wallet.data?.crystal_balance ?? 0,
      dailyTurnsUsed: usage.data?.used ?? 0,
      dailyTurnsLimit: isPremium ? null : freeLimit,
      features: resolveFlags(flags.data ?? [], user.id),
    });
  } catch (error) {
    return errorResponse(error, requestId);
  }
});

/** Kademeli açılış: kullanıcı id'sinden deterministik kova. */
function resolveFlags(
  flags: { key: string; enabled: boolean; rollout_percentage: number }[],
  userId: string,
): Record<string, boolean> {
  const bucket = hashToBucket(userId);
  const out: Record<string, boolean> = {};
  for (const flag of flags) {
    out[flag.key] = flag.enabled && bucket < flag.rollout_percentage;
  }
  return out;
}

function hashToBucket(value: string): number {
  let hash = 0;
  for (let i = 0; i < value.length; i++) {
    hash = (hash * 31 + value.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % 100;
}
