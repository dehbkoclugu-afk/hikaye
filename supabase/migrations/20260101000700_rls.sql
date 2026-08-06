-- RLS. Kural: istemci kendi verisini OKUR; oyun state'ini YAZAMAZ.
-- story_turns / story_messages / relationship_states / session_memories /
-- wallets / entitlement_snapshots yalnızca service_role veya SECURITY DEFINER
-- RPC üzerinden değişir.

alter table public.profiles              enable row level security;
alter table public.player_profiles       enable row level security;
alter table public.stories               enable row level security;
alter table public.story_localizations   enable row level security;
alter table public.characters            enable row level security;
alter table public.character_localizations enable row level security;
alter table public.episodes              enable row level security;
alter table public.scenes                enable row level security;
alter table public.story_beats           enable row level security;
alter table public.story_secrets         enable row level security;
alter table public.story_endings         enable row level security;
alter table public.story_sessions        enable row level security;
alter table public.story_turns           enable row level security;
alter table public.story_messages        enable row level security;
alter table public.relationship_states   enable row level security;
alter table public.story_checkpoints     enable row level security;
alter table public.story_branches        enable row level security;
alter table public.episode_progress      enable row level security;
alter table public.session_memories      enable row level security;
alter table public.memory_corrections    enable row level security;
alter table public.session_summaries     enable row level security;
alter table public.wallets               enable row level security;
alter table public.wallet_transactions   enable row level security;
alter table public.entitlement_snapshots enable row level security;
alter table public.processed_webhooks    enable row level security;
alter table public.usage_counters        enable row level security;
alter table public.analytics_events      enable row level security;
alter table public.ai_usage_logs         enable row level security;
alter table public.moderation_events     enable row level security;
alter table public.canon_reports         enable row level security;
alter table public.feature_flags         enable row level security;

-- ── Profil ────────────────────────────────────────────────────────────────
create policy "own profile read" on public.profiles
  for select using (auth.uid() = id);
create policy "own profile update" on public.profiles
  for update using (auth.uid() = id) with check (auth.uid() = id);

create policy "own player profiles" on public.player_profiles
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ── Yayımlanmış içerik herkese açıktır ────────────────────────────────────
create policy "published stories" on public.stories
  for select using (status = 'published');

create policy "published story localizations" on public.story_localizations
  for select using (exists (
    select 1 from public.stories s
    where s.id = story_localizations.story_id and s.status = 'published'
  ));

create policy "published characters" on public.characters
  for select using (exists (
    select 1 from public.stories s
    where s.id = characters.story_id and s.status = 'published'
  ));

create policy "published character localizations" on public.character_localizations
  for select using (exists (
    select 1 from public.characters c
    join public.stories s on s.id = c.story_id
    where c.id = character_localizations.character_id and s.status = 'published'
  ));

create policy "published episodes" on public.episodes
  for select using (exists (
    select 1 from public.stories s
    where s.id = episodes.story_id and s.status = 'published'
  ));

-- DİKKAT: scenes.director_config ve story_beats/story_secrets spoiler içerir.
-- İstemci bunları okuyamaz; yalnızca Edge Function (service_role) okur.
-- scenes için sınırlı bir görünüm sunulur:
create view public.scene_public as
  select id, story_id, episode_id, slug, scene_type, order_index, static_opening
  from public.scenes;

-- ── Oturum ────────────────────────────────────────────────────────────────
create policy "own sessions read" on public.story_sessions
  for select using (auth.uid() = user_id);

create policy "own turns read" on public.story_turns
  for select using (exists (
    select 1 from public.story_sessions s
    where s.id = story_turns.session_id and s.user_id = auth.uid()
  ));

create policy "own messages read" on public.story_messages
  for select using (exists (
    select 1 from public.story_sessions s
    where s.id = story_messages.session_id and s.user_id = auth.uid()
  ));

create policy "own relationships read" on public.relationship_states
  for select using (exists (
    select 1 from public.story_sessions s
    where s.id = relationship_states.session_id and s.user_id = auth.uid()
  ));

create policy "own checkpoints read" on public.story_checkpoints
  for select using (exists (
    select 1 from public.story_sessions s
    where s.id = story_checkpoints.session_id and s.user_id = auth.uid()
  ));

create policy "own branches read" on public.story_branches
  for select using (exists (
    select 1 from public.story_sessions s
    where s.id = story_branches.parent_session_id and s.user_id = auth.uid()
  ));

create policy "own episode progress read" on public.episode_progress
  for select using (exists (
    select 1 from public.story_sessions s
    where s.id = episode_progress.session_id and s.user_id = auth.uid()
  ));

-- ── Hafıza: kullanıcı görebilir, pin/forget RPC ile değişir ───────────────
create policy "own memories read" on public.session_memories
  for select using (exists (
    select 1 from public.story_sessions s
    where s.id = session_memories.session_id and s.user_id = auth.uid()
  ));

create policy "own memory corrections read" on public.memory_corrections
  for select using (auth.uid() = user_id);

create policy "own summaries read" on public.session_summaries
  for select using (exists (
    select 1 from public.story_sessions s
    where s.id = session_summaries.session_id and s.user_id = auth.uid()
  ));

-- ── Ticaret: yalnızca okuma ───────────────────────────────────────────────
create policy "own wallet read" on public.wallets
  for select using (auth.uid() = user_id);

create policy "own wallet transactions read" on public.wallet_transactions
  for select using (auth.uid() = user_id);

create policy "own entitlements read" on public.entitlement_snapshots
  for select using (auth.uid() = user_id);

-- ── Kullanıcı raporları: yazabilir ────────────────────────────────────────
create policy "own canon reports" on public.canon_reports
  for insert with check (auth.uid() = user_id);
create policy "own canon reports read" on public.canon_reports
  for select using (auth.uid() = user_id);

-- ── Feature flags: okunur ─────────────────────────────────────────────────
create policy "flags readable" on public.feature_flags
  for select using (true);

-- processed_webhooks, ai_usage_logs, moderation_events, usage_counters ve
-- analytics_events için hiçbir anon/authenticated policy yoktur:
-- RLS açık + policy yok = istemciye tamamen kapalı.
