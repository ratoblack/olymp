import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.8";
import { corsHeaders } from "../_shared/cors.ts";
import {
  type MarketingSalePayload,
  postMarketingWebhook,
} from "../_shared/marketing.ts";
import { dispararRecashPixFinalizado } from "../_shared/recash.ts";

type WebhookPayload = {
  id?: string;
  event?: string;
  data?: {
    id?: string;
    event_type?: string;
    correlation_id?: string;
    status?: string;
    paid_at?: string | null;
    amount?: number;
    currency?: string;
  };
};

type PixRow = {
  external_ref: string;
  pagou_transaction_id: string;
  customer_name: string | null;
  customer_email: string | null;
  amount: number;
  currency: string;
  product_name: string | null;
  order_number: string | null;
  metadata: Record<string, unknown> | null;
  marketing_notified_at: string | null;
  recash_pix_finalizado_sent_at: string | null;
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "method_not_allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) {
    return new Response(
      JSON.stringify({ error: "missing_server_configuration" }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  }

  let body: WebhookPayload;
  try {
    body = (await req.json()) as WebhookPayload;
  } catch {
    return new Response(JSON.stringify({ error: "invalid_json" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  if (!body.id) {
    return new Response(JSON.stringify({ error: "missing_event_id" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const d = body.data;
  if (!d?.id) {
    return new Response(JSON.stringify({ error: "missing_transaction_id" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const admin = createClient(supabaseUrl, serviceKey);
  const paidAt = d.paid_at ?? null;
  const status = d.status ?? "pending";

  const { data: rowByTx, error: selErr } = await admin
    .from("pix_transactions")
    .select(
      "external_ref, pagou_transaction_id, customer_name, customer_email, amount, currency, product_name, order_number, metadata, marketing_notified_at, recash_pix_finalizado_sent_at",
    )
    .eq("pagou_transaction_id", d.id)
    .maybeSingle();

  if (selErr) {
    console.error("webhook select:", selErr);
  }

  let row = rowByTx as PixRow | null;

  if (!row && d.correlation_id) {
    const { data: rowByRef } = await admin
      .from("pix_transactions")
      .select(
        "external_ref, pagou_transaction_id, customer_name, customer_email, amount, currency, product_name, order_number, metadata, marketing_notified_at, recash_pix_finalizado_sent_at",
      )
      .eq("external_ref", d.correlation_id)
      .maybeSingle();
    row = rowByRef as PixRow | null;
  }

  const { error: updErr } = await admin
    .from("pix_transactions")
    .update({
      status,
      paid_at: paidAt,
      updated_at: new Date().toISOString(),
    })
    .eq("pagou_transaction_id", d.id);

  if (updErr) {
    console.error("webhook update:", updErr);
  }

  const eventType = d.event_type ?? "";
  const isPaid =
    d.status === "paid" || eventType === "transaction.paid";

  if (isPaid && row && !row.marketing_notified_at) {
    const meta =
      row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata)
        ? (row.metadata as Record<string, unknown>)
        : {};

    const payload: MarketingSalePayload = {
      source: "olymp-pagou-webhook",
      pagouEventId: body.id,
      eventType: eventType || "transaction.paid",
      orderNumber: row.order_number,
      externalRef: row.external_ref,
      pagouTransactionId: d.id,
      correlationId: d.correlation_id ?? null,
      productName: row.product_name,
      amountCents: Number(row.amount),
      currency: row.currency ?? "BRL",
      customer: {
        name: row.customer_name,
        email: row.customer_email,
      },
      paidAt: paidAt,
      metadata: {
        ...meta,
        pagou_amount_from_event: d.amount,
        pagou_currency_from_event: d.currency,
      },
    };

    const out = await postMarketingWebhook(payload);
    if (!out.skipped && out.ok) {
      const { error: markErr } = await admin
        .from("pix_transactions")
        .update({ marketing_notified_at: new Date().toISOString() })
        .eq("pagou_transaction_id", d.id);
      if (markErr) console.error("marketing_notified_at:", markErr);
    } else if (!out.skipped && !out.ok) {
      console.error(
        `Marketing webhook falhou (${out.status}): ${out.bodySnippet}`,
      );
    }
  }

  if (isPaid && row && !row.recash_pix_finalizado_sent_at) {
    const meta =
      row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata)
        ? (row.metadata as Record<string, unknown>)
        : {};
    const recashOut = await dispararRecashPixFinalizado({
      event: "PIX_FINALIZADO",
      source: "olymp",
      pagouEventId: body.id,
      pagouTransactionId: d.id,
      correlationId: d.correlation_id ?? null,
      externalRef: row.external_ref,
      orderNumber: row.order_number,
      productName: row.product_name,
      amountCents: Number(row.amount),
      currency: row.currency ?? "BRL",
      paidAt,
      pagouStatus: d.status ?? null,
      pagouEventType: eventType || null,
      customer: {
        name: row.customer_name,
        email: row.customer_email,
      },
      metadata: {
        ...meta,
        pagou_amount_from_event: d.amount,
        pagou_currency_from_event: d.currency,
      },
    });
    if (!recashOut.skipped && recashOut.ok) {
      const { error: rErr } = await admin
        .from("pix_transactions")
        .update({ recash_pix_finalizado_sent_at: new Date().toISOString() })
        .eq("pagou_transaction_id", d.id);
      if (rErr) console.error("recash_pix_finalizado_sent_at:", rErr);
    }
  }

  return new Response(JSON.stringify({ received: true }), {
    status: 200,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});
