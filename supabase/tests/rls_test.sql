-- RLS regresyon testleri (pgTAP).
-- Çalıştırma: supabase test db
--
-- Buradaki her test, ürünün bir güvenlik vaadidir. Bir migration yanlışlıkla
-- policy eklerse veya RLS'i kapatırsa bu dosya kırmızıya döner.

begin;
select plan(30);

create extension if not exists pgtap with schema extensions;

-- ── Test kullanıcıları ──────────────────────────────────────────────────────
insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'elif@test.local'),
  ('22222222-2222-2222-2222-222222222222', 'baskasi@test.local');

-- handle_new_user trigger'ı profiles + wallets satırlarını açmış olmalı.
select is(
  (select count(*)::int from public.profiles where id in (
    '11111111-1111-1111-1111-111111111111',
    '22222222-2222-2222-2222-222222222222')),
  2,
  'auth.users insert''i profiles satırı açar'
);

select is(
  (select crystal_balance from public.wallets
   where user_id = '11111111-1111-1111-1111-111111111111'),
  0,
  'yeni kullanıcının cüzdanı sıfır bakiyeyle açılır'
);

-- ── İçerik kurulumu (service_role) ─────────────────────────────────────────
insert into public.stories (id, slug, version, status, entry_scene_slug, config)
values (
  '33333333-3333-3333-3333-333333333333',
  'test_story', 1, 'published', 'scene_one',
  '{"metrics":["trust"]}'::jsonb
);

insert into public.characters (id, story_id, slug, role, base_profile)
values (
  '44444444-4444-4444-4444-444444444444',
  '33333333-3333-3333-3333-333333333333',
  'kerem', 'romance', '{"name":"Kerem","age":31,"traits":[]}'::jsonb
);

insert into public.scenes (id, story_id, slug, order_index, director_config)
values (
  '55555555-5555-5555-5555-555555555555',
  '33333333-3333-3333-3333-333333333333',
  'scene_one', 1,
  '{"location":"oda","participants":["player","kerem"],"forbiddenReveals":["gizli"]}'::jsonb
);

insert into public.story_secrets (story_id, slug, truth, known_by, reveal_condition)
values (
  '33333333-3333-3333-3333-333333333333',
  'gizli', 'Kerem oyuncuyu çocukluğundan tanır.', array['kerem'], '{}'::jsonb
);

insert into public.player_profiles (id, user_id, name)
values (
  '66666666-6666-6666-6666-666666666666',
  '11111111-1111-1111-1111-111111111111',
  'Elif'
);

insert into public.story_sessions (id, user_id, story_id, player_profile_id, current_scene_id, story_version)
values (
  '77777777-7777-7777-7777-777777777777',
  '11111111-1111-1111-1111-111111111111',
  '33333333-3333-3333-3333-333333333333',
  '66666666-6666-6666-6666-666666666666',
  '55555555-5555-5555-5555-555555555555',
  1
);

insert into public.story_messages (session_id, role, message_type, content)
values ('77777777-7777-7777-7777-777777777777', 'narrator', 'narration', 'Kapı kapandı.');

insert into public.session_memories (session_id, memory_type, content, visibility_scope)
values (
  '77777777-7777-7777-7777-777777777777', 'fact',
  'Elif kahve içmiyor.', array['player','kerem']
);

-- Gerçek Supabase koşusunda pgvector operatörünü de sınar. Gömülü migration
-- smoke bu testi bilinçli olarak çalıştırmaz; burada semantik sıralama gerçek.
insert into public.session_memories (
  session_id, memory_type, content, visibility_scope, importance, turn_number, embedding
) values
  (
    '77777777-7777-7777-7777-777777777777', 'fact', 'semantik hedef',
    array['player','kerem'], 0.5, 2,
    (array[1.0::real] || array_fill(0.0::real, array[1535]))::extensions.vector(1536)
  ),
  (
    '77777777-7777-7777-7777-777777777777', 'fact', 'semantik çeldirici',
    array['player','kerem'], 0.5, 2,
    (array[0.0::real, 1.0::real] || array_fill(0.0::real, array[1534]))::extensions.vector(1536)
  );

select is(
  (
    select content from public.select_relevant_memories(
      '77777777-7777-7777-7777-777777777777',
      (array[1.0::real] || array_fill(0.0::real, array[1535]))::extensions.vector(1536),
      array['kerem'], 3, 1
    ) limit 1
  ),
  'semantik hedef',
  'pgvector semantik olarak en yakın anıyı öne alır'
);

-- ── Kullanıcı A olarak ─────────────────────────────────────────────────────
set local role authenticated;
set local request.jwt.claims to '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';

select is(
  (select count(*)::int from public.story_sessions),
  1,
  'kullanıcı kendi oturumunu okur'
);

select is(
  (select count(*)::int from public.story_messages),
  1,
  'kullanıcı kendi mesajlarını okur'
);

select is(
  (select count(*)::int from public.session_memories),
  3,
  'kullanıcı kendi hafızasını okur'
);

select is(
  (select count(*)::int from public.stories),
  1,
  'yayımlanmış hikâye herkese açık'
);

-- SPOILER KORUMASI: beat, sır ve director_config istemciye kapalıdır.
select is(
  (select count(*)::int from public.story_secrets),
  0,
  'story_secrets istemciye tamamen kapalı (spoiler)'
);

select is(
  (select count(*)::int from public.story_beats),
  0,
  'story_beats istemciye tamamen kapalı (spoiler)'
);

select is(
  (select count(*)::int from public.scenes),
  0,
  'scenes.director_config istemciye kapalı; scene_public görünümü kullanılır'
);

-- YAZMA KORUMASI: oyun state''i yalnızca sunucu tarafından değişir.
select throws_ok(
  $$ insert into public.story_messages (session_id, role, message_type, content)
     values ('77777777-7777-7777-7777-777777777777','character','dialogue','Seni seviyorum.') $$,
  '42501',
  null,
  'istemci karakter repliği uyduramaz'
);

select throws_ok(
  $$ update public.story_sessions set turn_number = 999
     where id = '77777777-7777-7777-7777-777777777777' $$,
  '42501',
  null,
  'istemci oturum state''ini değiştiremez'
);

select throws_ok(
  $$ insert into public.relationship_states (session_id, character_id, trust)
     values ('77777777-7777-7777-7777-777777777777',
             '44444444-4444-4444-4444-444444444444', 100) $$,
  '42501',
  null,
  'istemci ilişki puanı yazamaz'
);

select throws_ok(
  $$ insert into public.session_memories (session_id, memory_type, content)
     values ('77777777-7777-7777-7777-777777777777','fact','uydurma anı') $$,
  '42501',
  null,
  'istemci hafızaya doğrudan yazamaz'
);

select throws_ok(
  $$ update public.wallets set crystal_balance = 999999
     where user_id = '11111111-1111-1111-1111-111111111111' $$,
  '42501',
  null,
  'istemci kristal bakiyesini değiştiremez'
);

select throws_ok(
  $$ update public.entitlement_snapshots set is_premium = true
     where user_id = '11111111-1111-1111-1111-111111111111' $$,
  '42501',
  null,
  'istemci kendini premium yapamaz'
);

-- SECURITY DEFINER commerce RPC'leri tablo RLS'ini bypass ettiği için ayrıca
-- execute yetkisi kapalı olmalıdır.
select throws_ok(
  $$ select public.credit_crystals(
       '11111111-1111-1111-1111-111111111111', 999999, 'promo', 'sahte', '{}'::jsonb) $$,
  '42501', null, 'istemci kendine RPC ile kristal yükleyemez'
);
select throws_ok(
  $$ select public.spend_crystals(
       '11111111-1111-1111-1111-111111111111', 1, 'bonus_episode', '{}'::jsonb) $$,
  '42501', null, 'istemci commerce RPC harcamasını doğrudan çağıramaz'
);
select throws_ok(
  $$ select public.consume_daily_quota(
       '11111111-1111-1111-1111-111111111111', 'story_turn', 999999) $$,
  '42501', null, 'istemci kota RPC''sini manipüle edemez'
);

select is(
  (select count(*)::int from public.processed_webhooks),
  0,
  'webhook kayıtları istemciye kapalı'
);

select is(
  (select count(*)::int from public.ai_usage_logs),
  0,
  'AI maliyet logları istemciye kapalı'
);

-- Kuyruk wrapper'ları public şemada olsa da yalnız service_role çağırabilir.
select throws_ok(
  $$ select public.pgmq_send('memory_embedding', '{}'::jsonb) $$,
  '42501', null, 'istemci kuyruğa iş yazamaz'
);
select throws_ok(
  $$ select * from public.pgmq_read('memory_embedding', 30, 1) $$,
  '42501', null, 'istemci kuyruk mesajı okuyamaz'
);
select throws_ok(
  $$ select public.pgmq_delete('memory_embedding', 1) $$,
  '42501', null, 'istemci kuyruk mesajı silemez'
);

-- Hafıza düzeltme SADECE RPC ile yapılabilir ve sahiplik kontrolü içerir.
select lives_ok(
  $$ select public.correct_memory(
       (select id from public.session_memories limit 1), 'pin', null) $$,
  'kullanıcı kendi anısını sabitleyebilir'
);

-- ── Kullanıcı B olarak: başkasının verisi görünmez ──────────────────────────
set local request.jwt.claims to '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}';

select is(
  (select count(*)::int from public.story_sessions),
  0,
  'başkasının oturumu görünmez'
);

select is(
  (select count(*)::int from public.story_messages),
  0,
  'başkasının mesajları görünmez'
);

select is(
  (select count(*)::int from public.session_memories),
  0,
  'başkasının hafızası görünmez'
);

select is(
  (select count(*)::int from public.wallets
   where user_id = '11111111-1111-1111-1111-111111111111'),
  0,
  'başkasının cüzdanı görünmez'
);

select throws_ok(
  $$ select public.correct_memory(
       (select id from public.session_memories
        where session_id = '77777777-7777-7777-7777-777777777777'), 'forget', null) $$,
  null,
  'MEMORY_NOT_FOUND',
  'başkasının anısı düzeltilemez'
);

select * from finish();
rollback;
