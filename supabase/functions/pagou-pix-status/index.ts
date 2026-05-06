import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { corsHeaders } from "../_shared/cors.ts";
import { extractTransactionData, pagouEnvelopeOk, qrFromPix } from "../_shared/pagou.ts";

type ReqBody = {
  transactionId?: string;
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

  if (!apiKey) {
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

  const id = body.transactionId?.trim();
  if (!id) {
    return new Response(JSON.stringify({ error: "missing_transaction_id" }), {
      status: 422,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const pagouRes = await fetch(`${base}/v2/transactions/${encodeURIComponent(id)}`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      Accept: "application/json",
    },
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
  const hasId =
    Boolean(txId) ||
    Boolean(
      row && typeof row === "object" && (row as Record<string, unknown>).id,
    );

  if (!pagouEnvelopeOk(pagouRes, envelope, hasId)) {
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

  const r = row && typeof row === "object" ? (row as Record<string, unknown>) : envelope;
  const pix = r.pix;
  const qr = qrFromPix(pix);

  return new Response(
    JSON.stringify({
      transactionId: txId ?? (r.id != null ? String(r.id) : id),
      status: typeof r.status === "string" ? r.status : "unknown",
      paidAt: r.paid_at ?? null,
      pixCode: qr,
      expiresAt:
        pix && typeof pix === "object" && !Array.isArray(pix)
          ? (pix as Record<string, unknown>).expiration_date ?? null
          : null,
    }),
    {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    },
  );
});
