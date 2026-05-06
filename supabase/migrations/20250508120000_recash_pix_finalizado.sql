-- Evita reenviar o webhook Recash "PIX FINALIZADO" nos retries da Pagou.

alter table public.pix_transactions
  add column if not exists recash_pix_finalizado_sent_at timestamptz;
