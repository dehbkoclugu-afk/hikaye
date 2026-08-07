-- Bölüm dışı serbest sohbet.
--
-- Ürün kararı: bölüm bitince karakter yok olmaz, ama serbest sohbet ana
-- hikâyeyi BOZMAZ. Bu yüzden mesajlar story_messages'a YAZILMAZ — oraya
-- yazsaydık turn hattının "son 12 mesaj" penceresine sızar ve sahne
-- anlatımını kirletirdi.
--
-- Serbest sohbet:
--   - runtime_state'i değiştirmez
--   - beat tetiklemez, sır açmaz
--   - ilişki metriklerini değiştirmez
--   - hafızadan OKUR (perspektif sınırıyla), hafızaya yazmaz
--
-- Tek istisna: kullanıcı burada bir şey "unutma" derse anı sabitlenebilir;
-- o da session_memories üzerinden, correct_memory ile.

create table public.free_chat_messages (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.story_sessions(id) on delete cascade,
  character_id uuid not null references public.characters(id),
  role text not null check (role in ('player', 'character')),
  content text not null,
  -- Sohbetin hangi bölümden sonra açıldığı: karakterin neyi bildiğini
  -- belirler. Bölüm 3'ten sonraki sohbette bölüm 5 olayları konuşulamaz.
  after_turn_number integer not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index free_chat_timeline_idx
  on public.free_chat_messages(session_id, character_id, created_at desc);

alter table public.free_chat_messages enable row level security;

create policy "own free chat read" on public.free_chat_messages
  for select using (
    exists (
      select 1 from public.story_sessions s
      where s.id = free_chat_messages.session_id and s.user_id = auth.uid()
    )
  );

-- Yazma yalnızca Edge Function (service_role) üzerinden; istemci karakterin
-- ağzına laf koyamaz.

-- Serbest sohbet de ücretsiz kotadan düşer ama AYRI sayaçla izlenir:
-- kullanıcı bütün hakkını sohbete harcayıp hikâyeye devam edemez duruma
-- düşmemeli. Limit story-free-chat içinde uygulanır.
comment on table public.free_chat_messages is
  'Bölüm dışı serbest sohbet. Canon''a dokunmaz; story_messages''tan ayrıdır.';
