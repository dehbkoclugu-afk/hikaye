-- Bir turn'ün tüm sonuçlarını TEK transaction içinde yazan RPC.
-- Edge Function beş ayrı sorgu çalıştırmaz; yalnızca bunu çağırır.
--
-- p_payload şeması:
-- {
--   "turnId": uuid,
--   "sessionId": uuid,
--   "expectedStateVersion": int,
--   "messages": [
--     {"role":"character","messageType":"dialogue","characterSlug":"kerem",
--      "content":"...","metadata":{"emotion":"hurt"},"sequenceIndex":0}
--   ],
--   "runtimeState": {...},          -- Canon Engine tarafından hesaplanmış NİHAİ state
--   "relationshipChanges": [
--     {"characterSlug":"kerem","trust":2,"attraction":1,"intimacyStage":"tense_ally"}
--   ],
--   "memories": [
--     {"memoryType":"promise","subjectType":"character","subjectSlug":"kerem",
--      "content":"...","importance":0.8,"emotionalWeight":0.4,
--      "visibilityScope":["player","kerem"]}
--   ],
--   "sceneTransition": {"nextSceneSlug":"..."} | null,
--   "checkpoint": {"label":"Aile Yemeği"} | null,
--   "usage": {"model":"...","modelTier":"standard","promptVersion":"story_turn_v1.0.0",
--             "inputTokens":0,"outputTokens":0,"cachedTokens":0,
--             "latencyMs":0,"estimatedCostUsd":0,"canonRepairCount":0}
-- }
create or replace function public.complete_story_turn(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session      public.story_sessions%rowtype;
  v_turn_id      uuid := (p_payload ->> 'turnId')::uuid;
  v_session_id   uuid := (p_payload ->> 'sessionId')::uuid;
  v_expected     integer := (p_payload ->> 'expectedStateVersion')::integer;
  v_message      jsonb;
  v_change       jsonb;
  v_memory       jsonb;
  v_character_id uuid;
  v_next_scene   uuid;
  v_checkpoint   jsonb := p_payload -> 'checkpoint';
  v_usage        jsonb := coalesce(p_payload -> 'usage', '{}'::jsonb);
  v_new_turn_no  integer;
begin
  -- Oturumu kilitle (aynı anda ikinci turn işlenemesin).
  select * into v_session
  from public.story_sessions
  where id = v_session_id
  for update;

  if not found then
    raise exception 'SESSION_NOT_FOUND';
  end if;

  if v_expected is not null and v_session.state_version <> v_expected then
    raise exception 'SESSION_STATE_CONFLICT: server=%', v_session.state_version;
  end if;

  v_new_turn_no := v_session.turn_number + 1;

  -- 1) Mesajlar
  for v_message in select * from jsonb_array_elements(coalesce(p_payload -> 'messages', '[]'::jsonb))
  loop
    v_character_id := null;
    if v_message ? 'characterSlug' and v_message ->> 'characterSlug' is not null then
      select c.id into v_character_id
      from public.characters c
      where c.story_id = v_session.story_id
        and c.slug = v_message ->> 'characterSlug';
    end if;

    insert into public.story_messages
      (session_id, turn_id, role, message_type, character_id, content, metadata, sequence_index)
    values (
      v_session_id,
      v_turn_id,
      v_message ->> 'role',
      v_message ->> 'messageType',
      v_character_id,
      v_message ->> 'content',
      coalesce(v_message -> 'metadata', '{}'::jsonb),
      coalesce((v_message ->> 'sequenceIndex')::int, 0)
    );
  end loop;

  -- 2) İlişki değerleri
  for v_change in select * from jsonb_array_elements(coalesce(p_payload -> 'relationshipChanges', '[]'::jsonb))
  loop
    select c.id into v_character_id
    from public.characters c
    where c.story_id = v_session.story_id
      and c.slug = v_change ->> 'characterSlug';

    if v_character_id is not null then
      insert into public.relationship_states as rs
        (session_id, character_id, trust, attraction, respect, resentment, fear, intimacy_stage)
      values (
        v_session_id, v_character_id,
        coalesce((v_change ->> 'trust')::int, 0),
        coalesce((v_change ->> 'attraction')::int, 0),
        coalesce((v_change ->> 'respect')::int, 0),
        coalesce((v_change ->> 'resentment')::int, 0),
        coalesce((v_change ->> 'fear')::int, 0),
        coalesce(v_change ->> 'intimacyStage', 'stranger')
      )
      on conflict (session_id, character_id) do update set
        trust         = greatest(-100, least(100, rs.trust      + coalesce((v_change ->> 'trust')::int, 0))),
        attraction    = greatest(-100, least(100, rs.attraction + coalesce((v_change ->> 'attraction')::int, 0))),
        respect       = greatest(-100, least(100, rs.respect    + coalesce((v_change ->> 'respect')::int, 0))),
        resentment    = greatest(-100, least(100, rs.resentment + coalesce((v_change ->> 'resentment')::int, 0))),
        fear          = greatest(-100, least(100, rs.fear       + coalesce((v_change ->> 'fear')::int, 0))),
        intimacy_stage = coalesce(v_change ->> 'intimacyStage', rs.intimacy_stage),
        updated_at    = now();
    end if;
  end loop;

  -- 3) Hafıza
  for v_memory in select * from jsonb_array_elements(coalesce(p_payload -> 'memories', '[]'::jsonb))
  loop
    v_character_id := null;
    if v_memory ->> 'subjectSlug' is not null then
      select c.id into v_character_id
      from public.characters c
      where c.story_id = v_session.story_id
        and c.slug = v_memory ->> 'subjectSlug';
    end if;

    insert into public.session_memories
      (session_id, source_turn_id, memory_type, subject_type, subject_id, content,
       structured_data, importance, emotional_weight, visibility_scope, turn_number)
    values (
      v_session_id,
      v_turn_id,
      v_memory ->> 'memoryType',
      coalesce(v_memory ->> 'subjectType', 'player'),
      v_character_id,
      v_memory ->> 'content',
      coalesce(v_memory -> 'structuredData', '{}'::jsonb),
      coalesce((v_memory ->> 'importance')::numeric, 0.5),
      coalesce((v_memory ->> 'emotionalWeight')::numeric, 0),
      coalesce(
        (select array_agg(value::text) from jsonb_array_elements_text(v_memory -> 'visibilityScope')),
        array['player']
      ),
      v_new_turn_no
    );
  end loop;

  -- 4) Sahne geçişi
  if p_payload -> 'sceneTransition' ->> 'nextSceneSlug' is not null then
    select s.id into v_next_scene
    from public.scenes s
    where s.story_id = v_session.story_id
      and s.slug = p_payload -> 'sceneTransition' ->> 'nextSceneSlug';
  end if;

  -- 5) Oturum state'i
  update public.story_sessions
  set turn_number      = v_new_turn_no,
      state_version    = state_version + 1,
      runtime_state    = coalesce(p_payload -> 'runtimeState', runtime_state),
      current_scene_id = coalesce(v_next_scene, current_scene_id),
      last_played_at   = now()
  where id = v_session_id;

  -- 6) Checkpoint (önemli seçimlerden sonra otomatik)
  if v_checkpoint is not null then
    insert into public.story_checkpoints
      (session_id, turn_number, scene_id, label, is_auto,
       runtime_state, relationship_state, memory_snapshot)
    select
      v_session_id,
      v_new_turn_no,
      coalesce(v_next_scene, v_session.current_scene_id),
      coalesce(v_checkpoint ->> 'label', 'Kontrol noktası'),
      coalesce((v_checkpoint ->> 'isAuto')::boolean, true),
      coalesce(p_payload -> 'runtimeState', v_session.runtime_state),
      coalesce((select jsonb_agg(to_jsonb(r)) from public.relationship_states r
                where r.session_id = v_session_id), '[]'::jsonb),
      coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'content', m.content))
                from public.session_memories m
                where m.session_id = v_session_id and m.is_active), '[]'::jsonb)
    on conflict (session_id, turn_number) do nothing;
  end if;

  -- 7) Turn'ü tamamla
  update public.story_turns
  set status             = 'completed',
      turn_number        = v_new_turn_no,
      completed_at       = now(),
      model_name         = v_usage ->> 'model',
      model_tier         = v_usage ->> 'modelTier',
      prompt_version     = v_usage ->> 'promptVersion',
      input_tokens       = (v_usage ->> 'inputTokens')::int,
      output_tokens      = (v_usage ->> 'outputTokens')::int,
      cached_tokens      = (v_usage ->> 'cachedTokens')::int,
      canon_repair_count = coalesce((v_usage ->> 'canonRepairCount')::int, 0),
      latency_ms         = (v_usage ->> 'latencyMs')::int
  where id = v_turn_id;

  -- 8) Maliyet logu
  insert into public.ai_usage_logs
    (user_id, session_id, turn_id, model, model_tier, prompt_version,
     input_tokens, output_tokens, cached_tokens, estimated_cost_usd, latency_ms, success)
  values (
    v_session.user_id, v_session_id, v_turn_id,
    coalesce(v_usage ->> 'model', 'unknown'),
    coalesce(v_usage ->> 'modelTier', 'standard'),
    coalesce(v_usage ->> 'promptVersion', 'unknown'),
    coalesce((v_usage ->> 'inputTokens')::int, 0),
    coalesce((v_usage ->> 'outputTokens')::int, 0),
    coalesce((v_usage ->> 'cachedTokens')::int, 0),
    coalesce((v_usage ->> 'estimatedCostUsd')::numeric, 0),
    coalesce((v_usage ->> 'latencyMs')::int, 0),
    true
  );

  return jsonb_build_object(
    'turnNumber', v_new_turn_no,
    'stateVersion', v_session.state_version + 1
  );
end;
$$;

-- Kullanıcının hafızayı düzeltmesi / unutturması.
create or replace function public.correct_memory(
  p_memory_id uuid,
  p_action text,
  p_new_content text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_memory public.session_memories%rowtype;
  v_user   uuid := auth.uid();
  v_new_id uuid;
begin
  select m.* into v_memory
  from public.session_memories m
  join public.story_sessions s on s.id = m.session_id
  where m.id = p_memory_id and s.user_id = v_user;

  if not found then
    raise exception 'MEMORY_NOT_FOUND';
  end if;

  insert into public.memory_corrections
    (memory_id, user_id, action, previous_content, corrected_content)
  values (p_memory_id, v_user, p_action, v_memory.content, p_new_content);

  if p_action = 'forget' then
    update public.session_memories set is_active = false where id = p_memory_id;
    return p_memory_id;
  elsif p_action in ('pin','unpin') then
    update public.session_memories
    set is_user_pinned = (p_action = 'pin')
    where id = p_memory_id;
    return p_memory_id;
  elsif p_action = 'edit' then
    -- Orijinali silmeyiz: pasifleştirip düzeltilmiş yeni kaydı aktif yaparız.
    insert into public.session_memories
      (session_id, source_turn_id, memory_type, subject_type, subject_id, content,
       structured_data, importance, emotional_weight, visibility_scope,
       is_user_pinned, turn_number)
    values (
      v_memory.session_id, v_memory.source_turn_id, v_memory.memory_type,
      v_memory.subject_type, v_memory.subject_id, p_new_content,
      v_memory.structured_data, v_memory.importance, v_memory.emotional_weight,
      v_memory.visibility_scope, true, v_memory.turn_number
    )
    returning id into v_new_id;

    update public.session_memories
    set is_active = false, superseded_by = v_new_id
    where id = p_memory_id;

    return v_new_id;
  end if;

  raise exception 'INVALID_ACTION';
end;
$$;

revoke all on function public.complete_story_turn(jsonb) from public, anon, authenticated;
grant execute on function public.correct_memory(uuid, text, text) to authenticated;
