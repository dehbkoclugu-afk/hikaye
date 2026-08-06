-- Yerel geliştirme için tohum veri.
-- Gerçek hikâye içeriği story_content/ altındadır ve
-- `node --experimental-strip-types scripts/import_story_content.ts` ile yüklenir.
-- Bu dosya yalnızca kuyrukları ve flag'leri hazırlar.

select pgmq.create('memory_embedding');
select pgmq.create('memory_compaction');
select pgmq.create('scene_image');

insert into public.feature_flags (key, enabled, rollout_percentage)
values ('advanced_memory', true, 100)
on conflict (key) do update set enabled = true, rollout_percentage = 100;
