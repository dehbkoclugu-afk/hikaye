-- PostgREST rollerinin tablo yetkileri. RLS satır görünürlüğünü belirler ama
-- tablo GRANT'ının yerini almaz; ikisi birlikte olmalıdır.

grant usage on schema public to anon, authenticated, service_role;

-- View owner bağlamında çalıştığı için alttaki scenes RLS'ini bypass eder.
-- Bu nedenle güvenli kolonlara ek olarak yalnız yayımlanmış sürümleri seçer.
create or replace view public.scene_public as
  select sc.id, sc.story_id, sc.episode_id, sc.slug, sc.scene_type,
         sc.order_index, sc.static_opening
  from public.scenes sc
  join public.stories st on st.id = sc.story_id
  where st.status = 'published';

-- Okuma kapsamını RLS policy'leri sınırlar. Policy'siz tablolar 0 satır döner;
-- spoiler içeren scenes/story_beats/story_secrets istemciye görünmez.
grant select on all tables in schema public to anon, authenticated;
grant select on public.scene_public to anon, authenticated;

-- İstemcinin doğrudan yazabildiği tek veri sınıfları profil/tercih ve rapordur.
grant update on public.profiles to authenticated;
grant insert, update, delete on public.player_profiles to authenticated;
grant insert on public.canon_reports to authenticated;

-- Edge Function service client'i backend state'inin tamamını yönetir.
grant all privileges on all tables in schema public to service_role;
grant all privileges on all sequences in schema public to service_role;

-- SECURITY DEFINER commerce fonksiyonları istemciden ASLA çağrılamaz. Varsayılan
-- PostgreSQL FUNCTION EXECUTE yetkisi PUBLIC olduğu için açıkça kapatılır.
revoke all on function public.spend_crystals(uuid, integer, text, jsonb)
  from public, anon, authenticated;
revoke all on function public.credit_crystals(uuid, integer, text, text, jsonb)
  from public, anon, authenticated;
revoke all on function public.consume_daily_quota(uuid, text, integer)
  from public, anon, authenticated;
revoke all on function public.complete_story_turn(jsonb)
  from public, anon, authenticated;

grant execute on function public.spend_crystals(uuid, integer, text, jsonb) to service_role;
grant execute on function public.credit_crystals(uuid, integer, text, text, jsonb) to service_role;
grant execute on function public.consume_daily_quota(uuid, text, integer) to service_role;
grant execute on function public.complete_story_turn(jsonb) to service_role;

-- Hafıza düzeltme kullanıcıya açık tek SECURITY DEFINER kullanıcı RPC'sidir.
revoke all on function public.correct_memory(uuid, text, text) from public, anon;
grant execute on function public.correct_memory(uuid, text, text) to authenticated, service_role;

-- Semantik seçim yalnız Edge Function iç işidir.
revoke all on function public.select_relevant_memories(uuid, extensions.vector, text[], integer, integer)
  from public, anon, authenticated;
grant execute on function public.select_relevant_memories(uuid, extensions.vector, text[], integer, integer)
  to service_role;
