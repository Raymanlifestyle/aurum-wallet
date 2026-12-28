create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  display_name text not null default '' check (length(display_name) <= 100),
  status text not null default 'active' check (status in ('active', 'suspended')),
  created_at timestamptz not null default now()
);

create table public.user_roles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  role text not null check (role in ('user', 'admin')),
  created_at timestamptz not null default now()
);

create table public.wallets (
  user_id uuid primary key references auth.users (id) on delete cascade,
  balance numeric(20, 8) not null default 0 check (balance >= 0),
  cashback numeric(20, 8) not null default 0 check (cashback >= 0),
  currency text not null default 'USD' check (currency in ('USD', 'BTC')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete restrict,
  kind text not null check (kind in ('deposit', 'withdrawal', 'adjustment')),
  amount numeric(20, 8) not null check (amount > 0),
  currency text not null default 'USD' check (currency in ('USD', 'BTC')),
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users (id),
  constraint adjustment_must_be_reviewed check (kind <> 'adjustment' or status = 'approved')
);

create index transactions_user_created_idx on public.transactions (user_id, created_at desc);
create index transactions_pending_idx on public.transactions (created_at) where status = 'pending';

create table public.ledger_entries (
  id bigint generated always as identity primary key,
  transaction_id uuid not null unique references public.transactions (id) on delete restrict,
  user_id uuid not null references auth.users (id) on delete restrict,
  amount_delta numeric(20, 8) not null check (amount_delta <> 0),
  currency text not null check (currency in ('USD', 'BTC')),
  created_at timestamptz not null default now(),
  created_by uuid not null references auth.users (id)
);

create table public.audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid not null references auth.users (id) on delete restrict,
  action text not null,
  target_user_id uuid references auth.users (id) on delete restrict,
  transaction_id uuid references public.transactions (id) on delete restrict,
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  created_at timestamptz not null default now()
);

create index audit_log_created_idx on public.audit_log (created_at desc);

create table public.platform_settings (
  id boolean primary key default true check (id),
  deposits_enabled boolean not null default true,
  withdrawals_enabled boolean not null default true,
  deposit_instructions text not null default 'Contact support for verified payment instructions.',
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id)
);

insert into public.platform_settings (id) values (true) on conflict (id) do nothing;

create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  message text not null check (length(trim(message)) between 1 and 500),
  published_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  active boolean not null default true
);

create or replace function public.is_wallet_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_roles
    where user_id = (select auth.uid())
      and role = 'admin'
  );
$$;

create or replace function public.current_user_is_admin()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select public.is_wallet_admin();
$$;

create or replace function public.current_user_is_active()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and status = 'active'
  );
$$;

create or replace function public.create_wallet_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, display_name)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'display_name', '')
  );

  insert into public.user_roles (user_id, role) values (new.id, 'user');
  insert into public.wallets (user_id) values (new.id);
  return new;
end;
$$;

create trigger on_auth_user_created_wallet
  after insert on auth.users
  for each row execute function public.create_wallet_for_new_user();

create or replace function public.sync_wallet_user_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.email is distinct from old.email then
    update public.profiles set email = coalesce(new.email, '') where id = new.id;
  end if;
  return new;
end;
$$;

create trigger on_auth_user_email_updated
  after update of email on auth.users
  for each row execute function public.sync_wallet_user_email();

create or replace function public.submit_wallet_request(
  p_kind text,
  p_amount numeric,
  p_currency text,
  p_details jsonb
)
returns public.transactions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_result public.transactions;
  v_settings public.platform_settings;
  v_wallet public.wallets;
begin
  if v_user_id is null or not public.current_user_is_active() then
    raise exception 'Active account required' using errcode = '42501';
  end if;
  if p_kind not in ('deposit', 'withdrawal') then
    raise exception 'Request must be a deposit or withdrawal' using errcode = '22023';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount > 1000000 then
    raise exception 'Amount must be greater than zero and no more than 1,000,000' using errcode = '22023';
  end if;
  if p_currency not in ('USD', 'BTC') then
    raise exception 'Unsupported currency' using errcode = '22023';
  end if;
  if p_details is null or jsonb_typeof(p_details) <> 'object' or pg_catalog.pg_column_size(p_details) > 4096 then
    raise exception 'Invalid request details' using errcode = '22023';
  end if;

  select * into v_settings from public.platform_settings where id = true;
  select * into v_wallet from public.wallets where user_id = v_user_id for update;
  if p_currency <> v_wallet.currency then
    raise exception 'Request currency must match the wallet currency' using errcode = '22023';
  end if;
  if p_kind = 'deposit' and not v_settings.deposits_enabled then
    raise exception 'Deposits are temporarily unavailable' using errcode = '55000';
  end if;
  if p_kind = 'withdrawal' and not v_settings.withdrawals_enabled then
    raise exception 'Withdrawals are temporarily unavailable' using errcode = '55000';
  end if;

  insert into public.transactions (user_id, kind, amount, currency, details)
  values (v_user_id, p_kind, p_amount, p_currency, p_details)
  returning * into v_result;

  insert into public.audit_log (actor_id, action, target_user_id, transaction_id, details)
  values (v_user_id, p_kind || '_request_submitted', v_user_id, v_result.id, jsonb_build_object('amount', p_amount, 'currency', p_currency));

  return v_result;
end;
$$;

create or replace function public.admin_set_user_status(p_user_id uuid, p_status text)
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_profile public.profiles;
begin
  if not public.is_wallet_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  if p_status not in ('active', 'suspended') or p_user_id = v_actor then
    raise exception 'Invalid status change' using errcode = '22023';
  end if;
  if p_status = 'suspended' and exists (
    select 1 from public.user_roles where user_id = p_user_id and role = 'admin'
  ) then
    raise exception 'Administrator accounts cannot be suspended from this panel' using errcode = '42501';
  end if;
  update public.profiles set status = p_status where id = p_user_id returning * into v_profile;
  if not found then
    raise exception 'User not found' using errcode = 'P0002';
  end if;
  insert into public.audit_log (actor_id, action, target_user_id, details)
  values (v_actor, 'user_' || p_status, p_user_id, '{}'::jsonb);
  return v_profile;
end;
$$;

create or replace function public.admin_review_transaction(p_transaction_id uuid, p_decision text)
returns public.transactions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_tx public.transactions;
  v_wallet public.wallets;
  v_delta numeric(20, 8) := 0;
begin
  if not public.is_wallet_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  if p_decision not in ('approved', 'rejected') then
    raise exception 'Decision must be approved or rejected' using errcode = '22023';
  end if;

  select * into v_tx from public.transactions where id = p_transaction_id for update;
  if not found or v_tx.status <> 'pending' then
    raise exception 'Request does not exist or is no longer pending' using errcode = '55000';
  end if;

  if p_decision = 'approved' then
    select * into v_wallet from public.wallets where user_id = v_tx.user_id for update;
    if not found then
      raise exception 'User wallet not found' using errcode = 'P0002';
    end if;
    if v_wallet.currency <> v_tx.currency then
      raise exception 'Wallet currency changed after request submission' using errcode = '55000';
    end if;
    if v_tx.kind = 'withdrawal' and v_tx.amount > v_wallet.balance then
      raise exception 'Insufficient available balance to approve withdrawal' using errcode = '22003';
    end if;
    v_delta := case when v_tx.kind = 'withdrawal' then -v_tx.amount else v_tx.amount end;
    update public.wallets
      set balance = balance + v_delta, updated_at = now()
      where user_id = v_tx.user_id;
    insert into public.ledger_entries (transaction_id, user_id, amount_delta, currency, created_by)
    values (v_tx.id, v_tx.user_id, v_delta, v_tx.currency, v_actor);
  end if;

  update public.transactions
    set status = p_decision, reviewed_at = now(), reviewed_by = v_actor
    where id = v_tx.id
    returning * into v_tx;

  insert into public.audit_log (actor_id, action, target_user_id, transaction_id, details)
  values (v_actor, 'transaction_' || p_decision, v_tx.user_id, v_tx.id, jsonb_build_object('kind', v_tx.kind, 'amount', v_tx.amount, 'currency', v_tx.currency));

  return v_tx;
end;
$$;

create or replace function public.admin_adjust_balance(
  p_user_id uuid,
  p_direction text,
  p_amount numeric,
  p_reason text
)
returns public.transactions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_wallet public.wallets;
  v_tx public.transactions;
  v_delta numeric(20, 8);
begin
  if not public.is_wallet_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  if p_direction not in ('credit', 'debit') then
    raise exception 'Direction must be credit or debit' using errcode = '22023';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount > 1000000 then
    raise exception 'Amount must be greater than zero and no more than 1,000,000' using errcode = '22023';
  end if;
  if p_reason is null or length(trim(p_reason)) not between 3 and 250 then
    raise exception 'A reason of 3 to 250 characters is required' using errcode = '22023';
  end if;

  select * into v_wallet from public.wallets where user_id = p_user_id for update;
  if not found then
    raise exception 'User wallet not found' using errcode = 'P0002';
  end if;
  v_delta := case when p_direction = 'credit' then p_amount else -p_amount end;
  if v_wallet.balance + v_delta < 0 then
    raise exception 'Debit exceeds the available balance' using errcode = '22003';
  end if;
  update public.wallets set balance = balance + v_delta, updated_at = now() where user_id = p_user_id;

  insert into public.transactions (user_id, kind, amount, currency, details, status, reviewed_at, reviewed_by)
  values (p_user_id, 'adjustment', p_amount, v_wallet.currency, jsonb_build_object('direction', p_direction, 'reason', trim(p_reason)), 'approved', now(), v_actor)
  returning * into v_tx;
  insert into public.ledger_entries (transaction_id, user_id, amount_delta, currency, created_by)
  values (v_tx.id, p_user_id, v_delta, v_wallet.currency, v_actor);
  insert into public.audit_log (actor_id, action, target_user_id, transaction_id, details)
  values (v_actor, 'balance_' || p_direction, p_user_id, v_tx.id, jsonb_build_object('amount', p_amount, 'currency', v_wallet.currency, 'reason', trim(p_reason)));
  return v_tx;
end;
$$;

create or replace function public.set_wallet_currency(p_currency text)
returns public.wallets
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_wallet public.wallets;
begin
  if v_user_id is null or not public.current_user_is_active() then
    raise exception 'Active account required' using errcode = '42501';
  end if;
  if p_currency not in ('USD', 'BTC') then
    raise exception 'Unsupported currency' using errcode = '22023';
  end if;
  select * into v_wallet from public.wallets where user_id = v_user_id for update;
  if not found then
    raise exception 'Wallet not found' using errcode = 'P0002';
  end if;
  if v_wallet.balance <> 0 or exists (
    select 1 from public.transactions
    where user_id = v_user_id and status = 'pending'
  ) then
    raise exception 'Currency can only be changed with a zero balance and no pending requests' using errcode = '55000';
  end if;
  update public.wallets set currency = p_currency, updated_at = now()
    where user_id = v_user_id returning * into v_wallet;
  insert into public.audit_log (actor_id, action, target_user_id, details)
  values (v_user_id, 'wallet_currency_changed', v_user_id, jsonb_build_object('currency', p_currency));
  return v_wallet;
end;
$$;

create or replace function public.admin_update_settings(
  p_deposits_enabled boolean,
  p_withdrawals_enabled boolean,
  p_deposit_instructions text
)
returns public.platform_settings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_settings public.platform_settings;
begin
  if not public.is_wallet_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  if p_deposit_instructions is null
    or length(trim(p_deposit_instructions)) not between 1 and 1000 then
    raise exception 'Invalid platform settings' using errcode = '22023';
  end if;
  update public.platform_settings
    set deposits_enabled = p_deposits_enabled,
        withdrawals_enabled = p_withdrawals_enabled,
        deposit_instructions = trim(p_deposit_instructions),
        updated_at = now(),
        updated_by = v_actor
    where id = true
    returning * into v_settings;
  insert into public.audit_log (actor_id, action, details)
  values (v_actor, 'platform_settings_updated', jsonb_build_object('deposits_enabled', p_deposits_enabled, 'withdrawals_enabled', p_withdrawals_enabled));
  return v_settings;
end;
$$;

create or replace function public.admin_publish_announcement(p_message text)
returns public.announcements
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_announcement public.announcements;
begin
  if not public.is_wallet_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  if p_message is null or length(trim(p_message)) not between 1 and 500 then
    raise exception 'Announcement must be 1 to 500 characters' using errcode = '22023';
  end if;
  insert into public.announcements (message, published_by)
  values (trim(p_message), v_actor)
  returning * into v_announcement;
  insert into public.audit_log (actor_id, action, details)
  values (v_actor, 'announcement_published', jsonb_build_object('announcement_id', v_announcement.id));
  return v_announcement;
end;
$$;

alter table public.profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.wallets enable row level security;
alter table public.transactions enable row level security;
alter table public.ledger_entries enable row level security;
alter table public.audit_log enable row level security;
alter table public.platform_settings enable row level security;
alter table public.announcements enable row level security;

grant usage on schema public to authenticated;

create policy profiles_read on public.profiles for select to authenticated
  using ((id = (select auth.uid()) and (select public.current_user_is_active())) or (select public.is_wallet_admin()));
create policy profiles_update_self on public.profiles for update to authenticated
  using (id = (select auth.uid()) and (select public.current_user_is_active()))
  with check (id = (select auth.uid()) and (select public.current_user_is_active()));
create policy roles_read_self_or_admin on public.user_roles for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_wallet_admin()));
create policy wallets_read_self_or_admin on public.wallets for select to authenticated
  using ((user_id = (select auth.uid()) and (select public.current_user_is_active())) or (select public.is_wallet_admin()));
create policy transactions_read_self_or_admin on public.transactions for select to authenticated
  using ((user_id = (select auth.uid()) and (select public.current_user_is_active())) or (select public.is_wallet_admin()));
create policy ledger_read_admin on public.ledger_entries for select to authenticated
  using ((select public.is_wallet_admin()));
create policy audit_read_admin on public.audit_log for select to authenticated
  using ((select public.is_wallet_admin()));
create policy settings_read_authenticated on public.platform_settings for select to authenticated
  using ((select public.current_user_is_active()) or (select public.is_wallet_admin()));
create policy announcements_read_authenticated on public.announcements for select to authenticated
  using ((active and (select public.current_user_is_active())) or (select public.is_wallet_admin()));

revoke all on public.profiles, public.user_roles, public.wallets, public.transactions,
  public.ledger_entries, public.audit_log, public.platform_settings, public.announcements
  from anon, authenticated;
grant select on public.profiles, public.user_roles, public.wallets, public.transactions,
  public.ledger_entries, public.audit_log, public.platform_settings, public.announcements
  to authenticated;
grant update (display_name) on public.profiles to authenticated;

revoke all on function public.is_wallet_admin() from public, anon;
revoke all on function public.current_user_is_admin() from public, anon;
revoke all on function public.current_user_is_active() from public, anon;
revoke all on function public.create_wallet_for_new_user() from public, anon, authenticated;
revoke all on function public.sync_wallet_user_email() from public, anon, authenticated;
revoke all on function public.submit_wallet_request(text, numeric, text, jsonb) from public, anon;
revoke all on function public.admin_review_transaction(uuid, text) from public, anon;
revoke all on function public.admin_adjust_balance(uuid, text, numeric, text) from public, anon;
revoke all on function public.admin_update_settings(boolean, boolean, text) from public, anon;
revoke all on function public.admin_publish_announcement(text) from public, anon;
revoke all on function public.admin_set_user_status(uuid, text) from public, anon;
revoke all on function public.set_wallet_currency(text) from public, anon;
grant execute on function public.is_wallet_admin() to authenticated;
grant execute on function public.current_user_is_admin() to authenticated;
grant execute on function public.current_user_is_active() to authenticated;
grant execute on function public.submit_wallet_request(text, numeric, text, jsonb) to authenticated;
grant execute on function public.admin_review_transaction(uuid, text) to authenticated;
grant execute on function public.admin_adjust_balance(uuid, text, numeric, text) to authenticated;
grant execute on function public.admin_update_settings(boolean, boolean, text) to authenticated;
grant execute on function public.admin_publish_announcement(text) to authenticated;
grant execute on function public.admin_set_user_status(uuid, text) to authenticated;
grant execute on function public.set_wallet_currency(text) to authenticated;
