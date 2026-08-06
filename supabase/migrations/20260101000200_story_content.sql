-- Hikâye içerik tabloları. Bu tablolara yalnızca içerik import scripti yazar.
-- Yayımlanmış bir hikâye değiştirilmez; `version` artırılarak yeni sürüm yayımlanır.

create table public.stories (
  id uuid primary key default gen_random_uuid(),
  slug text not null,
  version integer not null default 1,
  status text not null default 'draft'
    check (status in ('draft','review','published','archived')),
  age_rating text not null default '17+'
    check (age_rating in ('13+','16+','17+','18+')),
  default_locale text not null default 'tr',
  cover_asset_path text,
  entry_scene_slug text not null,
  is_premium boolean not null default false,
  free_episode_count integer not null default 2,
  estimated_minutes integer not null default 60,
  -- {"metrics":["trust","attraction","respect","resentment"],
  --  "endings":[{"slug":"ending_stay","condition":{...}}]}
  config jsonb not null default '{}'::jsonb,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  unique (slug, version)
);

create index stories_published_idx
  on public.stories(status, published_at desc) where status = 'published';

create table public.story_localizations (
  id uuid primary key default gen_random_uuid(),
  story_id uuid not null references public.stories(id) on delete cascade,
  locale text not null,
  title text not null,
  description text not null,
  short_hook text not null,
  tags text[] not null default '{}',
  unique (story_id, locale)
);

create table public.characters (
  id uuid primary key default gen_random_uuid(),
  story_id uuid not null references public.stories(id) on delete cascade,
  slug text not null,
  role text not null
    check (role in ('romance','support','antagonist','family','narrator')),
  is_romance_route boolean not null default false,
  -- {"name","age","occupation","traits":[],"speechStyle":{},"goals":[],"fears":[]}
  base_profile jsonb not null,
  -- {"knowsSecrets":["father_debt"],"presentInScenes":["boardroom_contract"],
  --  "canLearnFrom":["player","selin"]}
  knowledge_scope jsonb not null default '{}'::jsonb,
  -- {"must":[...],"mustNot":[...]}
  behavior_rules jsonb not null default '{}'::jsonb,
  portrait_asset_path text,
  unique (story_id, slug),
  constraint characters_romance_adult
    check (role <> 'romance' or (base_profile ->> 'age')::int >= 18)
);

create table public.character_localizations (
  id uuid primary key default gen_random_uuid(),
  character_id uuid not null references public.characters(id) on delete cascade,
  locale text not null,
  display_name text not null,
  biography text not null,
  speech_rules jsonb not null default '{}'::jsonb,
  unique (character_id, locale)
);

create table public.episodes (
  id uuid primary key default gen_random_uuid(),
  story_id uuid not null references public.stories(id) on delete cascade,
  slug text not null,
  order_index integer not null,
  title text not null,
  is_free boolean not null default false,
  unlock_cost_crystals integer not null default 0,
  unique (story_id, slug),
  unique (story_id, order_index)
);

create table public.scenes (
  id uuid primary key default gen_random_uuid(),
  story_id uuid not null references public.stories(id) on delete cascade,
  episode_id uuid references public.episodes(id) on delete cascade,
  slug text not null,
  scene_type text not null default 'dialogue'
    check (scene_type in ('intro','dialogue','confrontation','montage','ending')),
  order_index integer not null,
  entry_condition jsonb not null default '{}'::jsonb,
  completion_condition jsonb not null default '{}'::jsonb,
  -- {"location","participants":[],"openingEmotion","targetEmotion","endingEmotion",
  --  "minimumTurns","maximumTurns","requiredBeats":[],"forbiddenReveals":[],
  --  "nextSceneSlug"}
  director_config jsonb not null default '{}'::jsonb,
  static_opening jsonb not null default '{}'::jsonb,
  unique (story_id, slug)
);

create index scenes_story_order_idx on public.scenes(story_id, order_index);

-- Beat = sahnede olması gereken dramatik olay.
create table public.story_beats (
  id uuid primary key default gen_random_uuid(),
  scene_id uuid not null references public.scenes(id) on delete cascade,
  slug text not null,
  description text not null,
  trigger_condition jsonb not null default '{}'::jsonb,
  -- {"setFlags":{},"metricChanges":{},"revealSecrets":[],"addMemory":{}}
  effects jsonb not null default '{}'::jsonb,
  priority integer not null default 0,
  is_required boolean not null default true,
  unique (scene_id, slug)
);

-- Karakterlerin bilmemesi gerekeni bilmesini engelleyen tablo.
create table public.story_secrets (
  id uuid primary key default gen_random_uuid(),
  story_id uuid not null references public.stories(id) on delete cascade,
  slug text not null,
  truth text not null,
  known_by text[] not null default '{}',      -- karakter slug listesi
  reveal_condition jsonb not null default '{}'::jsonb,
  unique (story_id, slug)
);

create table public.story_endings (
  id uuid primary key default gen_random_uuid(),
  story_id uuid not null references public.stories(id) on delete cascade,
  slug text not null,
  title text not null,
  summary text not null,
  condition jsonb not null default '{}'::jsonb,
  priority integer not null default 0,
  unique (story_id, slug)
);
