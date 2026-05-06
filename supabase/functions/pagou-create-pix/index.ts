import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.8";
import { corsHeaders } from "../_shared/cors.ts";
import {
  extractTransactionData,
  pagouEnvelopeOk,
  qrFromPix,
} from "../_shared/pagou.ts";
import { dispararRecashPixGerado } from "../_shared/recash.ts";

type Buyer = {
  name: string;
  email: string;
  document: { type: string; number: string };
};

type ReqBody = {
  amount?: number;
  buyer?: Buyer;
  productName?: string;
  orderNumber?: string;
  metadata?: Record<string, unknown>;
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

  const apiKey = Deno.env.get("PAGOU_API_KEY");
  const base = (Deno.env.get("PAGOU_API_BASE") ?? "https://api.pagou.ai").replace(
    /\/$/,
    "",
  );
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  if (!apiKey || !supabaseUrl || !serviceKey) {
    return new Response(
      JSON.stringify({ error: "missing_server_configuration" }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  }

  let body: ReqBody;
  try {
    body = (await req.json()) as ReqBody;
  } catch {
    return new Response(JSON.stringify({ error: "invalid_json" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const amount = body.amount;
  const buyer = body.buyer;
  if (
    typeof amount !== "number" ||
    !Number.isFinite(amount) ||
    amount < 1 ||
    !buyer?.name ||
    !buyer?.email ||
    !buyer?.document?.type ||
    !buyer?.document?.number
  ) {
    return new Response(JSON.stringify({ error: "invalid_body" }), {
      status: 422,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const rawOrder =
    typeof body.orderNumber === "string" && body.orderNumber.trim().length > 0
      ? body.orderNumber.trim().slice(0, 64)
      : null;
  const uniq = crypto.randomUUID().slice(0, 8);
  const externalRef = rawOrder
    ? `${rawOrder}-${uniq}`
    : `olymp_${crypto.randomUUID()}`;
  const productName = (body.productName ?? "Pagamento Olymp").slice(0, 200);
  const metadata =
    body.metadata &&
    typeof body.metadata === "object" &&
    !Array.isArray(body.metadata)
      ? body.metadata
      : {};

  const notifyUrl = `${supabaseUrl.replace(/\/$/, "")}/functions/v1/pagou-webhook`;

  const pagouRes = await fetch(`${base}/v2/transactions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      external_ref: externalRef,
      amount,
      currency: "BRL",
      method: "pix",
      notify_url: notifyUrl,
      buyer: {
        name: buyer.name.trim(),
        email: buyer.email.trim(),
        document: {
          type: buyer.document.type,
          number: String(buyer.document.number).replace(/\D/g, ""),
        },
      },
      products: [
        {
          name: productName.slice(0, 120),
          price: amount,
          quantity: 1,
        },
      ],
    }),
  });

  const raw = await pagouRes.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return new Response(
      JSON.stringify({ error: "pagou_invalid_response", detail: raw }),
      {
        status: 502,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  }

  const envelope = parsed as Record<string, unknown>;
  const { txId, data } = extractTransactionData(envelope);
  const row = data ?? envelope;
  const rowId =
    row && typeof row === "object" && "id" in row
      ? typeof (row as Record<string, unknown>).id === "string"
        ? (row as Record<string, unknown>).id as string
        : (row as Record<string, unknown>).id != null
          ? String((row as Record<string, unknown>).id)
          : null
      : null;
  const stableId = txId ?? rowId;

  if (!pagouEnvelopeOk(pagouRes, envelope, Boolean(stableId))) {
    return new Response(
      JSON.stringify({
        error: "pagou_rejected",
        detail: envelope,
      }),
      {
        status: pagouRes.ok ? 502 : pagouRes.status,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  }

  const pixObj = row && typeof row === "object" ? (row as Record<string, unknown>).pix : undefined;
  const qr = qrFromPix(pixObj);
  if (!qr || !stableId) {
    return new Response(
      JSON.stringify({
        error: "missing_pix_qr_code",
        detail: row,
      }),
      {
        status: 502,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  }

  const status =
    row && typeof row === "object" && typeof (row as Record<string, unknown>).status === "string"
      ? ((row as Record<string, unknown>).status as string)
      : "pending";
  const pixBucket =
    pixObj && typeof pixObj === "object" && !Array.isArray(pixObj)
      ? (pixObj as Record<string, unknown>)
      : null;
  const exp =
    pixBucket?.expiration_date != null &&
    typeof pixBucket.expiration_date === "string"
      ? pixBucket.expiration_date
      : null;

  const admin = createClient(supabaseUrl, serviceKey);
  const { error: insErr } = await admin.from("pix_transactions").insert({
    pagou_transaction_id: String(stableId),
    external_ref: externalRef,
    pix_code: qr,
    amount,
    currency: "BRL",
    customer_name: buyer.name.trim(),
    customer_email: buyer.email.trim(),
    status,
    pix_expiration: exp,
    product_name: productName,
    order_number: rawOrder,
    metadata,
  });

  if (insErr) {
    console.error("pix_transactions insert failed:", insErr);
  }

  await dispararRecashPixGerado({
    event: "PIX_GERADO",
    source: "olymp",
    pagouTransactionId: String(stableId),
    externalRef,
    orderNumber: rawOrder,
    productName,
    amountCents: amount,
    currency: "BRL",
    pixCode: qr,
    expiresAt: exp,
    status,
    customer: { name: buyer.name.trim(), email: buyer.email.trim() },
    metadata,
    createdAt: new Date().toISOString(),
  });

  return new Response(
    JSON.stringify({
      pixCode: qr,
      transactionId: String(stableId),
      externalRef,
      orderNumber: rawOrder,
      expiresAt: exp,
      status,
      ...(insErr ? { dbSynced: false } : {}),
    }),
    {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    },
  );
});
