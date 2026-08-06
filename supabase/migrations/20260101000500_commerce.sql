-- Cüzdan, entitlement, webhook idempotency, kullanım limitleri.

create table public.wallets (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  crystal_balance integer not null default 0 check (crystal_balance >= 0),
  updated_at timestamptz not null default now()
);

create table public.wallet_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  transaction_type text not null check (transaction_type in ('credit','debit')),
  amount integer not null check (amount > 0),
  source text not null check (source in (
    'purchase','reward_ad','daily_bonus','promo','refund',
    'premium_scene','voice_message','scene_image','bonus_episode','tip'
  )),
  external_transaction_id text,
  balance_after integer not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (source, external_transaction_id)
);

create index wallet_transactions_user_idx
  on public.wallet_transactions(user_id, created_at desc);

-- RevenueCat entitlement'ının sunucu tarafındaki son doğrulanmış hâli.
create table public.entitlement_snapshots (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  is_premium boolean not null default false,
  entitlement_id text,
  product_id text,
  store text,
  period_type text,
  expires_at timestamptz,
  will_renew boolean not null default false,
  updated_at timestamptz not null default now()
);

create table public.processed_webhooks (
  provider text not null,
  event_id text not null,
  event_type text not null,
  payload jsonb not null,
  processed_at timestamptz not null default now(),
  primary key (provider, event_id)
);

-- Günlük ücretsiz mesaj limiti (abone olmayanlar için).
create table public.usage_counters (
  user_id uuid not null references public.profiles(id) on delete cascade,
  usage_date date not null default (now() at time zone 'utc')::date,
  counter_key text not null,
  used integer not null default 0,
  primary key (user_id, usage_date, counter_key)
);

-- Kristal harcaması: bakiye yetmiyorsa hata verir, log ile birlikte atomiktir.
create or replace function public.spend_crystals(
  p_user_id uuid,
  p_amount integer,
  p_source text,
  p_metadata jsonb default '{}'::jsonb
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_balance integer;
begin
  if p_amount <= 0 then
    raise exception 'INVALID_AMOUNT';
  end if;

  update public.wallets
  set crystal_balance = crystal_balance - p_amount,
      updated_at = now()
  where user_id = p_user_id
    and crystal_balance >= p_amount
  returning crystal_balance into v_balance;

  if v_balance is null then
    raise exception 'INSUFFICIENT_CRYSTALS';
  end if;

  insert into public.wallet_transactions
    (user_id, transaction_type, amount, source, balance_after, metadata)
  values
    (p_user_id, 'debit', p_amount, p_source, v_balance, p_metadata);

  return v_balance;
end;
$$;

-- Kristal yükleme: aynı external_transaction_id iki kez işlenmez.
create or replace function public.credit_crystals(
  p_user_id uuid,
  p_amount integer,
  p_source text,
  p_external_transaction_id text default null,
  p_metadata jsonb default '{}'::jsonb
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_balance integer;
begin
  if p_external_transaction_id is not null and exists (
    select 1 from public.wallet_transactions
    where source = p_source
      and external_transaction_id = p_external_transaction_id
  ) then
    select crystal_balance into v_balance from public.wallets where user_id = p_user_id;
    return v_balance;
  end if;

  insert into public.wallets (user_id, crystal_balance)
  values (p_user_id, p_amount)
  on conflict (user_id) do update
    set crystal_balance = public.wallets.crystal_balance + excluded.crystal_balance,
        updated_at = now()
  returning crystal_balance into v_balance;

  insert into public.wallet_transactions
    (user_id, transaction_type, amount, source, external_transaction_id, balance_after, metadata)
  values
    (p_user_id, 'credit', p_amount, p_source, p_external_transaction_id, v_balance, p_metadata);

  return v_balance;
end;
$$;

-- Günlük ücretsiz mesaj sayacı.
create or replace function public.consume_daily_quota(
  p_user_id uuid,
  p_counter_key text,
  p_limit integer
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_used integer;
begin
  insert into public.usage_counters (user_id, counter_key, used)
  values (p_user_id, p_counter_key, 1)
  on conflict (user_id, usage_date, counter_key) do update
    set used = public.usage_counters.used + 1
  returning used into v_used;

  if v_used > p_limit then
    raise exception 'DAILY_QUOTA_EXCEEDED';
  end if;

  return p_limit - v_used;
end;
$$;
