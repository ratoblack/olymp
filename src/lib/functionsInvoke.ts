import { FunctionsHttpError } from "@supabase/supabase-js";

function summarizeDetail(detail: unknown): string {
  if (detail == null) return "";
  try {
    const s = JSON.stringify(detail);
    return s.length > 400 ? `${s.slice(0, 400)}…` : s;
  } catch {
    return String(detail);
  }
}

/** `invoke` com corpo JSON em caso de 4xx/5xx (Supabase devolve `FunctionsHttpError`). */
export async function invokeJson<T>(
  invoke: (
    name: string,
    opts: { body: Record<string, unknown> },
  ) => Promise<{
    data: T | null;
    error: unknown;
  }>,
  name: string,
  body: Record<string, unknown>,
): Promise<{ ok: true; data: T } | { ok: false; message: string }> {
  const { data, error } = await invoke(name, { body });
  if (!error) {
    if (data === null || data === undefined) {
      return { ok: false, message: "Resposta vazia da função." };
    }
    return { ok: true, data };
  }

  if (error instanceof FunctionsHttpError) {
    const ctx = error.context;
    if (ctx instanceof Response) {
      try {
        const j = (await ctx.json()) as Record<string, unknown>;
        const msg =
          typeof j.detail === "object" || typeof j.detail === "string"
            ? summarizeDetail(j.detail)
            : typeof j.error === "string"
              ? j.error
              : ctx.status === 500 && typeof j.message === "string"
                ? j.message
                : `Erro HTTP ${ctx.status}`;
        return {
          ok: false,
          message:
            j.error === "pagou_rejected"
              ? `Pagou: ${msg || "pedido rejeitado"}`
              : `${String(j.error ?? "functions_error")}: ${msg}`.trim(),
        };
      } catch {
        const t = await ctx.text().catch(() => "");
        return {
          ok: false,
          message:
            t.length > 0
              ? `${ctx.status}: ${t.slice(0, 280)}`
              : `Erro HTTP ${ctx.status} na função.`,
        };
      }
    }
  }

  const msg =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "Erro ao chamar função.";
  return { ok: false, message: msg };
}
