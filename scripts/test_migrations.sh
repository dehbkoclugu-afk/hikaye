#!/usr/bin/env bash
# Migration duman testi — Docker/Supabase CLI olmadan.
#
# NE YAPAR
#   Gömülü bir PostgreSQL başlatır, Supabase'in sağladığı ön koşulları
#   (auth şeması, roller, auth.uid()) taklit eder ve migration'ları sırayla
#   uygular. Sütun adı hatası, bozuk RPC gövdesi, hatalı RLS söz dizimi,
#   yanlış tip — hepsi burada yakalanır.
#
# NE YAPMAZ (bilerek)
#   pgvector, pgmq ve pgTAP gömülü dağıtımda yok; VEKİLLENİR.
#   - vector(N)  → float8[] alanına düşürülür, ivfflat indeksi atlanır
#   - pgtap      → yüklenmez, rls_test.sql çalıştırılmaz
#   Yani embedding araması ve RLS testleri BURADA DOĞRULANMAZ.
#   Onlar için gerçek ortam gerekir: supabase start && supabase db reset.
#
# Kullanım: bash scripts/test_migrations.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="${PGTEST_DIR:-/tmp/hikaye-pgtest}"
# PostgreSQL root olarak çalışmayı reddeder. Root'sak ayrıcalıksız bir
# kullanıcıya düşeriz (CI konteynerlerinde sık karşılaşılan durum).
RUNAS=""
if [ "$(id -u)" -eq 0 ]; then
  if id -u pgtest >/dev/null 2>&1; then
    RUNAS="pgtest"
  else
    # Minimal konteynerlerde useradd/PAM audit kullanılamayabilir. PostgreSQL
    # için yalnız ayrıcalıksız bir uid gerekir; sistemdeki nobody yeterlidir.
    RUNAS="nobody"
  fi
fi
as_pg() {
  if [ -n "$RUNAS" ]; then
    # `su` bazı sandbox/CI konteynerlerinde PAM audit arayüzü olmadığı için
    # komutu çalıştırmadan düşer. runuser root'tan ayrıcalıksız kullanıcıya
    # geçiş için PAM oturumu gerektirmeyen sistem aracıdır.
    runuser -u "$RUNAS" -- bash -c "$*"
  else
    bash -c "$*"
  fi
}
PGBIN="${PGBIN:-$WORK/node_modules/@embedded-postgres/linux-x64/native/bin}"
PGDATA="$WORK/data"
SOCKET="$WORK/socket"
LOG="$WORK/postgres.log"
DB="hikaye_test"

mkdir -p "$WORK" "$SOCKET"
[ -n "$RUNAS" ] && chown -R "$RUNAS" "$WORK" 2>/dev/null || true

if [ ! -x "$PGBIN/initdb" ]; then
  echo "PostgreSQL binaryleri yok, indiriliyor…"
  (cd "$WORK" && npm init -y >/dev/null 2>&1 && npm install --silent --no-audit --no-fund @embedded-postgres/linux-x64 >/dev/null)
fi

cleanup() {
  as_pg "'$PGBIN/pg_ctl' -D '$PGDATA' -m immediate stop" >/dev/null 2>&1 || true
}
trap cleanup EXIT

rm -rf "$PGDATA"
[ -n "$RUNAS" ] && chown -R "$RUNAS" "$WORK" 2>/dev/null || true
as_pg "'$PGBIN/initdb' -D '$PGDATA' -U postgres --no-sync" >/dev/null
as_pg "'$PGBIN/pg_ctl' -D '$PGDATA' -l '$LOG' -o \"-k $SOCKET -h ''\" -w start" >/dev/null

run() { psql -h "$SOCKET" -U postgres -d "$DB" -q -v ON_ERROR_STOP=1 "$@"; }

psql -h "$SOCKET" -U postgres -q -c "create database $DB" postgres

echo "▸ Supabase ön koşulları taklit ediliyor"
run <<'SQL'
-- Supabase'in hazır sağladığı roller.
do $$ begin
  create role anon nologin noinherit;
  create role authenticated nologin noinherit;
  create role service_role nologin noinherit bypassrls;
exception when duplicate_object then null; end $$;

create schema if not exists auth;
create schema if not exists extensions;
create schema if not exists pgmq;

create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  email text,
  raw_user_meta_data jsonb default '{}'::jsonb,
  created_at timestamptz default now()
);

create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claims', true)::jsonb ->> 'sub', '')::uuid;
$$;

create or replace function auth.role() returns text language sql stable as $$
  select coalesce(current_setting('request.jwt.claims', true)::jsonb ->> 'role', 'anon');
$$;

-- pgmq vekili: wrapper migration'ının imzasını ve seed'i doğrularız; gerçek
-- kuyruk davranışı Supabase CLI işinde extension ile ayrıca doğrulanır.
create or replace function pgmq.create(queue_name text) returns void
language plpgsql as $$ begin return; end $$;
create or replace function pgmq.send(queue_name text, msg jsonb) returns bigint
language sql as $$ select 1::bigint $$;
create or replace function pgmq.read(queue_name text, vt integer, qty integer)
returns table (
  msg_id bigint,
  read_ct integer,
  enqueued_at timestamptz,
  vt timestamptz,
  message jsonb
) language sql as $$
  select 1::bigint, 1::integer, now(), now(), '{}'::jsonb where false;
$$;
create or replace function pgmq.delete(queue_name text, msg_id bigint) returns boolean
language sql as $$ select true $$;
SQL

echo "▸ Eksik eklentiler vekilleniyor (vector, pgmq, pgtap yok)"
run <<'SQL'
-- pgvector YOK: vector(N) tipini float8[] üzerinden taklit ediyoruz ki
-- şemanın geri kalanı doğrulanabilsin.
create domain extensions.vector as double precision[];

-- Kosinüs mesafe operatörü vekili. DAİMA 0 döner — bu ortamda hafıza
-- SIRALAMASI doğrulanamaz, yalnızca sorgunun derlendiği doğrulanır.
create or replace function public.vector_cosine_distance_stub(
  a extensions.vector, b extensions.vector
) returns double precision language sql immutable as $fn$
  select 0::double precision;
$fn$;

create operator public.<=> (
  leftarg = extensions.vector,
  rightarg = extensions.vector,
  function = public.vector_cosine_distance_stub
);
SQL

echo "▸ Migration'lar uygulanıyor"
failed=0
for file in "$ROOT"/supabase/migrations/*.sql; do
  name="$(basename "$file")"
  # Bu ortamda mümkün olmayan İFADELERİ düşür (yalnızca teste özgü).
  # Satır bazlı filtre yetmez: ivfflat indeksi çok satırlıdır.
  python3 "$ROOT/scripts/lib/pg_stub_filter.py" < "$file" > "$WORK/$name" 2>/dev/null

  if output=$(psql -h "$SOCKET" -U postgres -d "$DB" -q -v ON_ERROR_STOP=1 -f "$WORK/$name" 2>&1); then
    echo "  ✓ $name"
  else
    echo "  ✗ $name"
    echo "$output" | sed 's/^/      /' | head -12
    failed=$((failed + 1))
  fi
done

if [ "$failed" -gt 0 ]; then
  echo ""
  echo "✗ $failed migration hata verdi."
  exit 1
fi

echo ""
echo "▸ Şema özeti"
run -t -c "
  select '  tablo: ' || count(*) from information_schema.tables
    where table_schema='public' and table_type='BASE TABLE'
  union all select '  fonksiyon: ' || count(*) from information_schema.routines
    where routine_schema='public'
  union all select '  RLS açık tablo: ' || count(*) from pg_tables t
    join pg_class c on c.relname=t.tablename
    where t.schemaname='public' and c.relrowsecurity
  union all select '  policy: ' || count(*) from pg_policies where schemaname='public';
"

echo "▸ RLS bütünlük kontrolü"
run -t <<'SQL'
-- Kullanıcı verisi tutan hiçbir tablo RLS'siz kalmamalı.
select coalesce(
  string_agg('  ✗ RLS KAPALI: ' || tablename, E'\n'),
  '  ✓ tüm public tablolarda RLS açık'
)
from pg_tables t
join pg_class c on c.relname = t.tablename
where t.schemaname = 'public' and not c.relrowsecurity;
SQL

echo ""
echo "✓ Migration'lar temiz uygulandı."
echo "  Not: pgvector ve pgTAP vekillendi — embedding araması ve RLS testleri"
echo "  için gerçek ortam gerekir (supabase db reset && supabase test db)."
