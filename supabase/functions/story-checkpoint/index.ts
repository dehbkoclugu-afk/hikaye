/// <reference lib="deno.ns" />
/**
 * POST /functions/v1/story-checkpoint  { sessionId, label }
 *   → kullanıcının elle oluşturduğu kontrol noktası
 *
 * GET  /functions/v1/story-checkpoint?sessionId=…
 *   → zaman çizgisi: kontrol noktaları + bu oturumdan doğan alternatif yollar
 */
import {
  AppError,
  errorResponse,
  handleOptions,
  jsonResponse,
  newRequestId,
  requireAuthenticatedUser,
  serviceClient,
} from "../_shared/http.ts";
import { one } from "../_shared/db.ts";

Deno.serve(async (request) => {
  const preflight = handleOptions(request);
  if (preflight) return preflight;

  const requestId = newRequestId();

  try {
    const user = await requireAuthenticatedUser(request);
    const admin = serviceClient();

    if (request.method === "GET") {
      const sessionId = new URL(request.url).searchParams.get("sessionId");
      if (!sessionId) throw new AppError("INVALID_REQUEST", "sessionId gerekli.");

      const { data: session } = await admin
        .from("story_sessions")
        .select("id")
        .eq("id", sessionId)
        .eq("user_id", user.id)
        .maybeSingle();
      if (!session) throw new AppError("SESSION_NOT_FOUND", "Oturum bulunamadı.");

      const [checkpoints, branches] = await Promise.all([
        admin
          .from("story_checkpoints")
          .select("id, turn_number, label, is_auto, created_at, scenes(slug)")
          .eq("session_id", sessionId)
          .order("turn_number"),
        admin
          .from("story_branches")
          .select("child_session_id, checkpoint_id, story_sessions!story_branches_child_session_id_fkey(label, turn_number, status)")
          .eq("parent_session_id", sessionId),
      ]);

      return jsonResponse({
        checkpoints: (checkpoints.data ?? []).map((c) => ({
          id: c.id,
          turnNumber: c.turn_number,
          label: c.label,
          isAuto: c.is_auto,
          sceneSlug: one<{ slug: string }>(c.scenes)?.slug,
          createdAt: c.created_at,
        })),
        branches: (branches.data ?? []).map((b) => {
          const child = one<{ label: string; turn_number: number; status: string }>(
            b.story_sessions,
          );
          return {
            sessionId: b.child_session_id,
            checkpointId: b.checkpoint_id,
            label: child?.label,
            turnNumber: child?.turn_number,
            status: child?.status,
          };
        }),
      });
    }

    const body = await request.json();
    const sessionId = String(body.sessionId ?? "");

    const { data: session } = await admin
      .from("story_sessions")
      .select("id, turn_number, current_scene_id, runtime_state")
      .eq("id", sessionId)
      .eq("user_id", user.id)
      .maybeSingle();

    if (!session) throw new AppError("SESSION_NOT_FOUND", "Oturum bulunamadı.");

    const [relationships, memories] = await Promise.all([
      admin.from("relationship_states").select("*").eq("session_id", sessionId),
      admin
        .from("session_memories")
        .select("id, content")
        .eq("session_id", sessionId)
        .eq("is_active", true),
    ]);

    const { data: checkpoint, error } = await admin
      .from("story_checkpoints")
      .upsert({
        session_id: sessionId,
        turn_number: session.turn_number,
        scene_id: session.current_scene_id,
        label: String(body.label ?? "Kontrol noktası").slice(0, 60),
        is_auto: false,
        runtime_state: session.runtime_state,
        relationship_state: relationships.data ?? [],
        memory_snapshot: memories.data ?? [],
      }, { onConflict: "session_id,turn_number" })
      .select("id, turn_number, label")
      .single();

    if (error) throw error;

    return jsonResponse(checkpoint, 201);
  } catch (error) {
    return errorResponse(error, requestId);
  }
});
