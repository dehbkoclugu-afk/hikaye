-- Turn sonrası işler pgmq ile kullanıcı isteğinden ayrılır. Supabase-js RPC
-- yalnız exposed `public` şemasındaki fonksiyonları çağırabildiği için pgmq
-- şemasını doğrudan istemciye açmak yerine service_role-only wrapper kullanırız.

create extension if not exists pgmq;

create or replace function public.pgmq_send(
  queue_name text,
  msg jsonb
) returns bigint
language sql
security definer
set search_path = ''
as $$
  select pgmq.send($1, $2);
$$;

create or replace function public.pgmq_read(
  queue_name text,
  vt integer,
  qty integer
) returns table (
  msg_id bigint,
  read_ct integer,
  enqueued_at timestamptz,
  vt timestamptz,
  message jsonb
)
language sql
security definer
set search_path = ''
as $$
  select r.msg_id, r.read_ct, r.enqueued_at, r.vt, r.message
  from pgmq.read($1, $2, $3) as r;
$$;

create or replace function public.pgmq_delete(
  queue_name text,
  msg_id bigint
) returns boolean
language sql
security definer
set search_path = ''
as $$
  select pgmq.delete($1, $2);
$$;

revoke all on function public.pgmq_send(text, jsonb) from public, anon, authenticated;
revoke all on function public.pgmq_read(text, integer, integer) from public, anon, authenticated;
revoke all on function public.pgmq_delete(text, bigint) from public, anon, authenticated;

grant execute on function public.pgmq_send(text, jsonb) to service_role;
grant execute on function public.pgmq_read(text, integer, integer) to service_role;
grant execute on function public.pgmq_delete(text, bigint) to service_role;
