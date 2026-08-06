-- Analitik, AI maliyet logları, feature flag'ler, içerik güvenliği kayıtları.

create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

create table public.analytics_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete set null,
  session_id uuid references public.story_sessions(id) on delete set null,
  event_name text not null,
  -- Kullanıcının serbest metni ASLA buraya yazılmaz.
  properties jsonb not null default '{}'::jsonb,
  client_ts timestamptz,
  created_at timestamptz not null default now()
);

create index analytics_events_name_idx on public.analytics_events(event_name, created_at desc);

create table public.ai_usage_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete set null,
  session_id uuid references public.story_sessions(id) on delete set null,
  turn_id uuid references public.story_turns(id) on delete set null,
  provider text not null default 'openai',
  model text not null,
  model_tier text not null,
  prompt_version text not null,
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  cached_tokens integer not null default 0,
  estimated_cost_usd numeric(10,6) not null default 0,
  latency_ms integer not null default 0,
  success boolean not null default true,
  error_code text,
  created_at timestamptz not null default now()
);

create index ai_usage_logs_cost_idx on public.ai_usage_logs(created_at desc);

create table public.moderation_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete set null,
  session_id uuid references public.story_sessions(id) on delete set null,
  turn_id uuid references public.story_turns(id) on delete set null,
  direction text not null check (direction in ('input','output')),
  decision text not null check (decision in ('allow','rewrite','block','crisis')),
  categories text[] not null default '{}',
  -- Ham metin saklanmaz; yalnızca hash ve kategoriler tutulur.
  content_hash text,
  created_at timestamptz not null default now()
);

-- Kullanıcının "karakter bunu bilmemeliydi" raporları.
create table public.canon_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  session_id uuid not null references public.story_sessions(id) on delete cascade,
  message_id uuid references public.story_messages(id) on delete set null,
  reason text not null check (reason in (
    'wrong_memory','knew_secret','character_off','repeated_scene','other'
  )),
  note text,
  created_at timestamptz not null default now()
);

create table public.feature_flags (
  key text primary key,
  enabled boolean not null default false,
  rollout_percentage integer not null default 100
    check (rollout_percentage between 0 and 100),
  rules jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

insert into public.feature_flags (key, enabled, rollout_percentage) values
  ('director_controls',     true, 100),
  ('advanced_memory',       true, 10),
  ('premium_model_turns',   true, 100),
  ('dynamic_scene_images',  false, 0),
  ('voice_messages',        false, 0),
  ('story_branching',       true, 100)
on conflict (key) do nothing;
