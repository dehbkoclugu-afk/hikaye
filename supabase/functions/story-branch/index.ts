/// <reference lib="deno.ns" />
/**
 * POST /functions/v1/story-branch
 * { checkpointId, label }
 *
 * Bir kontrol noktasından ALTERNATİF ZAMAN ÇİZGİSİ açar.
 *
 * Kritik kural: eski oturum ASLA değiştirilmez veya silinmez. Yeni bir
 * story_session oluşturulur, checkpoint anındaki state kopyalanır. Böylece
 * kullanıcı "yanlış tıkladım, ilerlemem gitti" durumunu yaşamaz.
 */
import {
  AppError,
  enforceRateLimit,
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
  const admin = serviceClient();

  try {
    const user = await requireAuthenticatedUser(request);
    await enforceRateLimit(admin, user.id, "story-branch");

    const body = await request.json();
    const checkpointId = String(body.checkpointId ?? "");

    const { data: checkpoint } = await admin
      .from("story_checkpoints")
      .select("*, story_sessions!inner(*)")
      .eq("id", checkpointId)
      .eq("story_sessions.user_id", user.id)
      .maybeSingle();

    if (!checkpoint) throw new AppError("SESSION_NOT_FOUND", "Kontrol noktası bulunamadı.");

    const parent = checkpoint.story_sessions;

    const { data: child, error } = await admin
      .from("story_sessions")
      .insert({
        user_id: user.id,
        story_id: parent.story_id,
        player_profile_id: parent.player_profile_id,
        current_scene_id: checkpoint.scene_id,
        parent_session_id: parent.id,
        label: String(body.label ?? `${checkpoint.label} — alternatif`).slice(0, 60),
        turn_number: checkpoint.turn_number,
        runtime_state: checkpoint.runtime_state,
        story_version: parent.story_version,
      })
      .select("id, state_version, turn_number")
      .single();

    if (error) throw error;

    // İlişki değerlerini snapshot'tan geri yükle.
    const relationships = (checkpoint.relationship_state ?? []) as Record<string, unknown>[];
    if (relationships.length > 0) {
      await admin.from("relationship_states").insert(
        relationships.map((r) => ({
          session_id: child.id,
          character_id: r.character_id,
          trust: r.trust,
          attraction: r.attraction,
          respect: r.respect,
          resentment: r.resentment,
          fear: r.fear,
          intimacy_stage: r.intimacy_stage,
        })),
      );
    }

    // Checkpoint'e kadar olan aktif anıları kopyala.
    const { data: memories } = await admin
      .from("session_memories")
      .select("*")
      .eq("session_id", parent.id)
      .eq("is_active", true)
      .lte("turn_number", checkpoint.turn_number);

    if (memories?.length) {
      await admin.from("session_memories").insert(
        memories.map((m) => ({
          session_id: child.id,
          memory_type: m.memory_type,
          subject_type: m.subject_type,
          subject_id: m.subject_id,
          content: m.content,
          structured_data: m.structured_data,
          importance: m.importance,
          emotional_weight: m.emotional_weight,
          visibility_scope: m.visibility_scope,
          embedding: m.embedding,
          is_user_pinned: m.is_user_pinned,
          turn_number: m.turn_number,
        })),
      );
    }

    // Mesaj geçmişini de kopyalarız: kullanıcı yeni yolda geçmişi okuyabilmeli.
    const { data: messages } = await admin
      .from("story_messages")
      .select("*, story_turns(turn_number)")
      .eq("session_id", parent.id)
      .order("created_at");

    const upToCheckpoint = (messages ?? []).filter(
      (m) => (m.story_turns?.turn_number ?? 0) <= checkpoint.turn_number,
    );

    if (upToCheckpoint.length > 0) {
      await admin.from("story_messages").insert(
        upToCheckpoint.map((m) => ({
          session_id: child.id,
          role: m.role,
          message_type: m.message_type,
          character_id: m.character_id,
          content: m.content,
          metadata: { ...m.metadata, copiedFromBranch: true },
          sequence_index: m.sequence_index,
        })),
      );
    }

    await admin.from("story_branches").insert({
      parent_session_id: parent.id,
      child_session_id: child.id,
      checkpoint_id: checkpointId,
    });

    return jsonResponse({
      sessionId: child.id,
      stateVersion: child.state_version,
      turnNumber: child.turn_number,
      parentSessionId: parent.id,
    }, 201);
  } catch (error) {
    return errorResponse(error, requestId);
  }
});
