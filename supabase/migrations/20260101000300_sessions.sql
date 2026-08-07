-- Oyun oturumu, turn ve mesaj tabloları.

create table public.story_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  story_id uuid not null references public.stories(id),
  player_profile_id uuid not null references public.player_profiles(id),
  current_scene_id uuid not null references public.scenes(id),
  active_checkpoint_id uuid,
  parent_session_id uuid references public.story_sessions(id),
  label text not null default 'Ana yol',
  status text not null default 'active'
    check (status in ('active','completed','abandoned','archived')),
  turn_number integer not null default 0,
  -- state_version = optimistic concurrency; her yazma işleminde artar.
  state_version integer not null default 0,
  -- {"relationshipMetrics":{},"flags":{},"facts":{},"revealedSecrets":[],
  --  "completedBeats":[],"activeThreads":[],"emotionalPhase":"..."}
  runtime_state jsonb not null default '{}'::jsonb,
  story_version integer not null,
  last_played_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index story_sessions_user_idx
  on public.story_sessions(user_id, last_played_at desc);

create trigger story_sessions_touch
before update on public.story_sessions
for each row execute function public.touch_updated_at();

-- Bir kullanıcı girdisi + AI cevabı = bir turn.
create table public.story_turns (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.story_sessions(id) on delete cascade,
  turn_number integer not null,
  idempotency_key uuid not null,
  input_type text not null
    check (input_type in ('dialogue','action','inner_thought','choice','director_action','system')),
  player_input text,
  director_mode text not null default 'automatic',
  scene_id uuid not null references public.scenes(id),
  status text not null default 'pending'
    check (status in ('pending','completed','failed','blocked')),
  failure_code text,
  model_name text,
  model_tier text,
  prompt_version text,
  input_tokens integer,
  output_tokens integer,
  cached_tokens integer,
  canon_repair_count integer not null default 0,
  latency_ms integer,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (session_id, turn_number),
  unique (session_id, idempotency_key)
);

create table public.story_messages (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.story_sessions(id) on delete cascade,
  turn_id uuid references public.story_turns(id) on delete cascade,
  role text not null check (role in ('player','character','narrator','system')),
  message_type text not null check (message_type in (
    'dialogue','narration','inner_thought','system_notice',
    'scene_transition','choice','image','voice'
  )),
  character_id uuid references public.characters(id),
  content text not null,
  -- {"emotion":"hurt","gesture":"...","choiceTone":"bold"}
  metadata jsonb not null default '{}'::jsonb,
  sequence_index integer not null default 0,
  created_at timestamptz not null default now()
);

create index story_messages_timeline_idx
  on public.story_messages(session_id, created_at desc, sequence_index);

create table public.relationship_states (
  session_id uuid not null references public.story_sessions(id) on delete cascade,
  character_id uuid not null references public.characters(id),
  trust integer not null default 0,
  attraction integer not null default 0,
  respect integer not null default 0,
  resentment integer not null default 0,
  fear integer not null default 0,
  intimacy_stage text not null default 'stranger',
  updated_at timestamptz not null default now(),
  primary key (session_id, character_id)
);

-- Geri alma ve alternatif zaman çizgileri.
create table public.story_checkpoints (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.story_sessions(id) on delete cascade,
  turn_number integer not null,
  scene_id uuid not null references public.scenes(id),
  label text not null,
  is_auto boolean not null default true,
  runtime_state jsonb not null,
  relationship_state jsonb not null,
  memory_snapshot jsonb not null,
  created_at timestamptz not null default now(),
  unique (session_id, turn_number)
);

create table public.story_branches (
  id uuid primary key default gen_random_uuid(),
  parent_session_id uuid not null references public.story_sessions(id) on delete cascade,
  child_session_id uuid not null references public.story_sessions(id) on delete cascade,
  checkpoint_id uuid not null references public.story_checkpoints(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (child_session_id)
);

create table public.episode_progress (
  session_id uuid not null references public.story_sessions(id) on delete cascade,
  episode_id uuid not null references public.episodes(id),
  status text not null default 'locked'
    check (status in ('locked','unlocked','in_progress','completed')),
  unlocked_at timestamptz,
  completed_at timestamptz,
  primary key (session_id, episode_id)
);
