-- Hafıza sistemi: olay hafızası, gerçekler ve karakter bakışı.

create table public.session_memories (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.story_sessions(id) on delete cascade,
  source_turn_id uuid references public.story_turns(id) on delete set null,
  memory_type text not null check (memory_type in (
    'fact','promise','preference','conflict','romantic_moment',
    'revelation','decision','relationship_change','character_observation','world_event'
  )),
  subject_type text not null default 'player'
    check (subject_type in ('player','character','world')),
  subject_id uuid references public.characters(id),
  content text not null,
  structured_data jsonb not null default '{}'::jsonb,
  importance numeric not null default 0.5 check (importance between 0 and 1),
  emotional_weight numeric not null default 0 check (emotional_weight between -1 and 1),
  -- Bu anıyı kimler bilir: 'player' + karakter slug'ları.
  visibility_scope text[] not null default '{player}',
  embedding extensions.vector(1536),
  is_user_pinned boolean not null default false,
  is_active boolean not null default true,
  superseded_by uuid references public.session_memories(id),
  turn_number integer not null default 0,
  created_at timestamptz not null default now()
);

create index session_memories_active_idx
  on public.session_memories(session_id, is_active, importance desc);

create index session_memories_scope_idx
  on public.session_memories using gin (visibility_scope);

create index session_memories_embedding_idx
  on public.session_memories using ivfflat (embedding extensions.vector_cosine_ops)
  with (lists = 100);

-- Kullanıcı bir anıyı düzeltirse orijinali silmeyiz; izlenebilir kalır.
create table public.memory_corrections (
  id uuid primary key default gen_random_uuid(),
  memory_id uuid not null references public.session_memories(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  action text not null check (action in ('edit','forget','pin','unpin')),
  previous_content text not null,
  corrected_content text,
  created_at timestamptz not null default now()
);

-- Uzun oturumlarda mesaj geçmişini sıkıştıran özetler.
create table public.session_summaries (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.story_sessions(id) on delete cascade,
  covers_from_turn integer not null,
  covers_to_turn integer not null,
  summary text not null,
  created_at timestamptz not null default now(),
  unique (session_id, covers_from_turn, covers_to_turn)
);

-- Hafıza seçimi: semantik benzerlik + önem + duygu + tazelik + karakter alakası.
-- Ağırlıklar docs/story-engine.md ile aynı olmalı.
create or replace function public.select_relevant_memories(
  p_session_id uuid,
  p_query_embedding extensions.vector(1536),
  p_character_slugs text[],
  p_current_turn integer,
  p_limit integer default 8
)
returns table (
  id uuid,
  content text,
  memory_type text,
  importance numeric,
  visibility_scope text[],
  score numeric
)
language sql
stable
as $$
  select
    m.id,
    m.content,
    m.memory_type,
    m.importance,
    m.visibility_scope,
    (
      case
        when p_query_embedding is null or m.embedding is null then 0.0
        else (1 - (m.embedding <=> p_query_embedding))
      end * 0.40
      + m.importance * 0.20
      + abs(m.emotional_weight) * 0.15
      + greatest(0, 1 - ((p_current_turn - m.turn_number)::numeric / 40)) * 0.15
      + case when m.visibility_scope && p_character_slugs then 1 else 0 end * 0.10
    )::numeric as score
  from public.session_memories m
  where m.session_id = p_session_id
    and m.is_active
  order by m.is_user_pinned desc, score desc
  limit greatest(p_limit, 1);
$$;
