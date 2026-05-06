-- Transações PIX (Pagou correlation + UI / webhooks).

create table if not exists public.pix_transactions (
  id uuid primary key default gen_random_uuid(),
  pagou_transaction_id text not null unique,
  external_ref text not null unique,
  pix_code text,
  amount bigint not null check (amount > 0),
  currency text not null default 'BRL',
  customer_name text,
  customer_email text,
  status text not null default 'pending',
  pix_expiration timestamptz,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists pix_transactions_status_idx
  on public.pix_transactions (status);

alter table public.pix_transactions enable row level security;
