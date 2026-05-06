/**
 * Webhooks Recash — PIX GERADO ao criar cobrança; PIX FINALIZADO ao confirmar Pagou.
 * Secrets: RECASH_WEBHOOK_PIX_GERADO_URL / RECASH_WEBHOOK_PIX_FINALIZADO_URL
 */

const TIMEOUT_MS = 12_000;

async function postJson(
  url: string | undefined,
  label: string,
  body: Record<string, unknown>,
): Promise<{ ok: boolean; status: number; snippet: string; skipped: boolean }> {
  const u = url?.trim();
  if (!u) {
    console.warn(`${label}: URL não configurada`);
    return { ok: true, status: 0, snippet: "skip", skipped: true };
  }
  const secret = Deno.env.get("RECASH_WEBHOOK_SECRET")?.trim();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "User-Agent": "olymp-recash/1",
    Accept: "application/json",
  };
  if (secret) headers.Authorization = `Bearer ${secret}`;

  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(u, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: ac.signal,
    });
    const snippet = (await res.text()).slice(0, 400);
    if (!res.ok) {
      console.error(`${label} HTTP ${res.status}: ${snippet}`);
    }
    return { ok: res.ok, status: res.status, snippet, skipped: false };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(`${label} erro:`, msg);
    return { ok: false, status: 0, snippet: msg.slice(0, 280), skipped: false };
  } finally {
    clearTimeout(t);
  }
}

export async function dispararRecashPixGerado(payload: Record<string, unknown>): Promise<void> {
  const url = Deno.env.get("RECASH_WEBHOOK_PIX_GERADO_URL");
  await postJson(url, "RECASH PIX GERADO", payload);
}

export async function dispararRecashPixFinalizado(
  payload: Record<string, unknown>,
): Promise<{ ok: boolean; skipped: boolean }> {
  const url = Deno.env.get("RECASH_WEBHOOK_PIX_FINALIZADO_URL");
  const r = await postJson(url, "RECASH PIX FINALIZADO", payload);
  return { ok: r.ok, skipped: r.skipped };
}
