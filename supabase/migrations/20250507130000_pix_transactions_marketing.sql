-- Dados para reconhecimento da venda e integração marketing / webhooks.

alter table public.pix_transactions
  add column if not exists product_name text;

alter table public.pix_transactions
  add column if not exists order_number text;

alter table public.pix_transactions
  add column if not exists metadata jsonb not null default '{}'::jsonb;

alter table public.pix_transactions
  add column if not exists marketing_notified_at timestamptz;

create index if not exists pix_transactions_order_number_idx
  on public.pix_transactions (order_number)
  where order_number is not null;
