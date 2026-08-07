-- Kullanıcı ve oyuncu profilleri.

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  locale text not null default 'tr',
  timezone text not null default 'Europe/Istanbul',
  birth_year integer check (birth_year between 1900 and 2100),
  age_verified_at timestamptz,
  onboarding_completed boolean not null default false,
  content_preferences jsonb not null default '{}'::jsonb,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger profiles_touch
before update on public.profiles
for each row execute function public.touch_updated_at();

-- auth.users -> profiles otomatik kaydı
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, new.raw_user_meta_data ->> 'display_name')
  on conflict (id) do nothing;

  insert into public.wallets (user_id) values (new.id)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

-- Oyuncu her hikâyede farklı bir karakter kullanabilir.
create table public.player_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  pronouns text not null default 'o',
  age integer check (age is null or age >= 18),
  occupation text,
  appearance jsonb not null default '{}'::jsonb,
  personality jsonb not null default '{}'::jsonb,
  -- {"romance_level":"medium","jealousy_level":"low","violence_level":"low",
  --  "fade_to_black":true,"blocked_topics":["pregnancy"]}
  boundaries jsonb not null default '{}'::jsonb,
  is_default boolean not null default false,
  created_at timestamptz not null default now()
);

create index player_profiles_user_idx on public.player_profiles(user_id);
create unique index player_profiles_one_default
  on public.player_profiles(user_id) where is_default;
