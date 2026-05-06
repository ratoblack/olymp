import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import QRCode from "react-qr-code";
import { invokeJson } from "../lib/functionsInvoke";
import { supabase, supabaseConfigured } from "../lib/supabase";

const POLL_MS = 4_000;

type CreatePixRes = {
  pixCode?: string;
  transactionId?: string;
  externalRef?: string;
  orderNumber?: string | null;
  expiresAt?: string | null;
  status?: string;
  error?: string;
  dbSynced?: boolean;
};

type PixStatusRes = {
  transactionId?: string;
  status?: string;
  paidAt?: unknown;
  pixCode?: string;
};

function onlyDigits(s: string): string {
  return s.replace(/\D/g, "");
}

export default function CheckoutPage() {
  const [nome, setNome] = useState("");
  const [email, setEmail] = useState("");
  const [cpf, setCpf] = useState("");
  const [valorReais, setValorReais] = useState("10,00");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const [pixCode, setPixCode] = useState<string | null>(null);
  const [transactionId, setTransactionId] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [produto, setProduto] = useState("Pedido Olymp");
  const [copied, setCopied] = useState(false);
  const [orderDisplay, setOrderDisplay] = useState<string | null>(null);

  const pollStop = useRef(false);

  const parseAmountCents = (): number => {
    const normalized = valorReais.replace(/\./g, "").replace(",", ".");
    const n = Number(normalized);
    if (!Number.isFinite(n) || n <= 0) return NaN;
    return Math.round(n * 100);
  };

  const createPix = async () => {
    setErr(null);
    setCopied(false);
    const amount = parseAmountCents();
    if (Number.isNaN(amount)) {
      setErr("Informe um valor válido (ex.: 10,00).");
      return;
    }
    const cpfLimpo = onlyDigits(cpf);
    if (cpfLimpo.length !== 11) {
      setErr("CPF precisa ter 11 dígitos.");
      return;
    }
    if (!nome.trim() || !email.trim()) {
      setErr("Nome e email são obrigatórios.");
      return;
    }

    setBusy(true);
    pollStop.current = false;
    setPixCode(null);
    setTransactionId(null);
    setExpiresAt(null);
    setStatus("pending");
    setOrderDisplay(null);

    const orderNumber = `OLY-${crypto.randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase()}`;

    const out = await invokeJson<CreatePixRes>(
      (name, opts) => supabase.functions.invoke(name, opts),
      "pagou-create-pix",
      {
        amount,
        buyer: {
          name: nome.trim(),
          email: email.trim(),
          document: { type: "CPF", number: cpfLimpo },
        },
        productName: produto.trim() || "Pedido Olymp",
        orderNumber,
        metadata: { channel: "checkout", productLine: "olymp" },
      },
    );
    setBusy(false);

    if (!out.ok) {
      setErr(out.message);
      return;
    }

    const data = out.data;
    if (!data.pixCode || !data.transactionId) {
      setErr(
        typeof data.error === "string"
          ? data.error
          : "Resposta inválida da função (sem PIX).",
      );
      return;
    }

    setPixCode(data.pixCode);
    setTransactionId(data.transactionId);
    setExpiresAt(data.expiresAt ?? null);
    setStatus(data.status ?? "pending");
    setOrderDisplay(
      [data.orderNumber, data.externalRef].filter(Boolean).join(" · ") ||
        null,
    );
  };

  useEffect(() => {
    if (!transactionId || pollStop.current) return undefined;

    const tick = async () => {
      if (pollStop.current) return;
      const out = await invokeJson<PixStatusRes>(
        (name, opts) => supabase.functions.invoke(name, opts),
        "pagou-pix-status",
        { transactionId },
      );
      if (!out.ok) return;
      const data = out.data;
      if (typeof data.status === "string") setStatus(data.status);
      if (data.status === "paid") pollStop.current = true;
    };

    void tick();
    const id = window.setInterval(tick, POLL_MS);
    return () => window.clearInterval(id);
  }, [transactionId]);

  const copyCode = async () => {
    if (!pixCode) return;
    try {
      await navigator.clipboard.writeText(pixCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setErr("Não foi possível copiar.");
    }
  };

  const label: CSSProperties = {
    display: "block",
    fontSize: "0.82rem",
    fontWeight: 600,
    marginBottom: "0.35rem",
    marginTop: "0.75rem",
  };
  const inp: CSSProperties = {
    width: "100%",
    padding: "0.65rem 0.75rem",
    borderRadius: 10,
    border: "1px solid #cbd5e1",
  };
  const btn: CSSProperties = {
    marginTop: "1.35rem",
    width: "100%",
    padding: "0.75rem 1rem",
    border: "none",
    borderRadius: 10,
    fontWeight: 600,
    background: "#0f172a",
    color: "#f8fafc",
  };

  return (
    <main
      style={{
        maxWidth: 460,
        margin: "2rem auto",
        padding: "0 1.25rem",
      }}
    >
      <header style={{ marginBottom: "1.75rem", textAlign: "center" }}>
        <p
          style={{
            fontSize: "0.8rem",
            letterSpacing: "0.12em",
            textTransform: "uppercase",
            opacity: 0.75,
            margin: "0 0 0.35rem",
          }}
        >
          Loja Olymp
        </p>
        <h1 style={{ fontSize: "1.65rem", fontWeight: 700, margin: 0 }}>
          Pagamento PIX
        </h1>
      </header>

      <section
        style={{
          background: "rgba(255,255,255,0.92)",
          borderRadius: 16,
          padding: "1.5rem",
          boxShadow:
            "0 1px 2px rgba(0,0,0,0.05), 0 12px 40px rgba(15,23,42,0.08)",
        }}
      >
        {!supabaseConfigured && (
          <p
            style={{
              margin: "0 0 1rem",
              padding: "0.75rem",
              background: "#fef3c7",
              color: "#92400e",
              borderRadius: 10,
              fontSize: "0.85rem",
            }}
          >
            Falta configurar{" "}
            <code>VITE_SUPABASE_URL</code> e <code>VITE_SUPABASE_ANON_KEY</code>
            (.env ou Vercel).
          </p>
        )}
        {err && (
          <p
            style={{
              margin: "0 0 1rem",
              color: "#b91c1c",
              fontSize: "0.9rem",
            }}
          >
            {err}
          </p>
        )}

        {!pixCode ? (
          <>
            <label style={label}>Valor (R$)</label>
            <input
              style={inp}
              value={valorReais}
              onChange={(e) => setValorReais(e.target.value)}
              placeholder="10,00"
              autoComplete="off"
              disabled={busy}
            />
            <label style={label}>Produto / descrição</label>
            <input
              style={inp}
              value={produto}
              onChange={(e) => setProduto(e.target.value)}
              disabled={busy}
            />
            <label style={label}>Nome</label>
            <input
              style={inp}
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              disabled={busy}
            />
            <label style={label}>Email</label>
            <input
              style={inp}
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={busy}
            />
            <label style={label}>CPF</label>
            <input
              style={inp}
              value={cpf}
              onChange={(e) => setCpf(e.target.value)}
              placeholder="apenas números"
              disabled={busy}
            />
            <button
              type="button"
              style={btn}
              onClick={createPix}
              disabled={busy || !supabaseConfigured}
            >
              {busy ? "Gerando PIX…" : "Gerar PIX"}
            </button>
          </>
        ) : (
          <div style={{ textAlign: "center" }}>
            {orderDisplay && (
              <p
                style={{
                  margin: "0 0 0.5rem",
                  fontSize: "0.85rem",
                  opacity: 0.8,
                }}
              >
                Pedido: <strong>{orderDisplay}</strong>
              </p>
            )}
            <p
              style={{
                margin: "0 0 0.5rem",
                fontSize: "0.9rem",
                opacity: 0.85,
              }}
            >
              Status:{" "}
              <strong>
                {status === "paid" ? "Pago ✓" : status ?? "—"}
              </strong>
            </p>
            {expiresAt && (
              <p
                style={{
                  margin: "0 0 1rem",
                  fontSize: "0.8rem",
                  opacity: 0.7,
                }}
              >
                Expira em: {new Date(expiresAt).toLocaleString("pt-BR")}
              </p>
            )}
            <div
              style={{
                background: "#fff",
                padding: "1rem",
                borderRadius: 12,
                display: "inline-block",
              }}
            >
              <QRCode value={pixCode} size={200} />
            </div>
            <button
              type="button"
              style={{ ...btn, marginTop: "1rem", width: "100%" }}
              onClick={copyCode}
            >
              {copied ? "Copiado!" : "Copiar código PIX"}
            </button>
            <textarea
              readOnly
              value={pixCode}
              style={{
                ...inp,
                marginTop: "0.85rem",
                minHeight: 88,
                fontSize: "0.72rem",
                fontFamily: "ui-monospace, monospace",
                resize: "vertical",
              }}
            />
          </div>
        )}
      </section>
    </main>
  );
}
