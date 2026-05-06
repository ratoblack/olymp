/** Dispara o teu endpoint de email marketing / automação (Zapier, Make, n8n, etc.). */

export type MarketingSalePayload = {
  source: "olymp-pagou-webhook";
  pagouEventId: string;
  eventType: string;
  orderNumber: string | null;
  externalRef: string;
  pagouTransactionId: string;
  correlationId: string | null;
  productName: string | null;
  amountCents: number;
  currency: string;
  customer: {
    name: string | null;
    email: string | null;
  };
  paidAt: string | null;
  metadata: Record<string, unknown>;
};

export async function postMarketingWebhook(
  payload: MarketingSalePayload,
): Promise<{
  ok: boolean;
  status: number;
  bodySnippet: string;
  skipped: boolean;
}> {
  const url = Deno.env.get("MARKETING_WEBHOOK_URL")?.trim();
  if (!url) {
    console.warn(
      "MARKETING_WEBHOOK_URL não definido; pago confirmado só na BD (sem email marketing).",
    );
    return { ok: true, status: 0, bodySnippet: "skip_no_url", skipped: true };
  }

  const secret = Deno.env.get("MARKETING_WEBHOOK_SECRET")?.trim();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "User-Agent": "olymp-pagou-webhook/1",
  };
  if (secret) headers.Authorization = `Bearer ${secret}`;

  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), 12_000);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      signal: ac.signal,
    });
    const snippet = (await res.text()).slice(0, 280);
    return { ok: res.ok, status: res.status, bodySnippet: snippet, skipped: false };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("MARKETING_WEBHOOK erro:", msg);
    return { ok: false, status: 0, bodySnippet: msg.slice(0, 280), skipped: false };
  } finally {
    clearTimeout(t);
  }
}
