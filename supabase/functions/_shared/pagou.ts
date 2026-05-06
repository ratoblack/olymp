export function extractTransactionData(parsed: Record<string, unknown>): {
  txId: string | null;
  data: Record<string, unknown> | null;
} {
  const nested = parsed.data;
  if (nested && typeof nested === "object" && !Array.isArray(nested)) {
    const obj = nested as Record<string, unknown>;
    const rawId = obj.id;
    const txId =
      typeof rawId === "string"
        ? rawId
        : rawId !== undefined && rawId !== null
          ? String(rawId)
          : null;
    return { txId, data: obj };
  }

  const rawTop = parsed.id ?? parsed.transaction_id;
  const txId =
    typeof rawTop === "string"
      ? rawTop
      : rawTop !== undefined && rawTop !== null
        ? String(rawTop)
        : null;

  if (txId) {
    return { txId, data: parsed };
  }

  return { txId: null, data: null };
}

export function qrFromPix(pix: unknown): string | null {
  if (!pix || typeof pix !== "object" || Array.isArray(pix)) return null;
  const p = pix as Record<string, unknown>;
  const keys = ["qr_code", "qrCode", "qrcode", "copy_paste", "copyPaste"] as const;
  for (const k of keys) {
    const v = p[k];
    if (typeof v === "string" && v.length > 0) return v;
  }
  return null;
}

export function pagouEnvelopeOk(
  pagouRes: Response,
  envelope: Record<string, unknown>,
  hasTransactionId: boolean,
): boolean {
  if (!pagouRes.ok || !hasTransactionId) return false;
  if (envelope.success === false) return false;
  return true;
}
