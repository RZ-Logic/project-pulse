import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState, useCallback } from "react";


export const Route = createFileRoute("/")({
  component: ProjectPulse,
  head: () => ({ meta: [{ title: "Project Pulse" }] }),
});

type Project = {
  id: string;
  name: string;
  owner: string;
  status: "Not Started" | "In Progress" | "Blocked" | "Done";
  due_date: string;
  last_update: string;
  notes: string;
};

type Validation = { status: "Passed" | "Warn" | "Failed"; failed_checks: string[]; detail: Record<string, unknown> };

type DigestResponse = {
  digest: string;
  validation: Validation;
  ledger_id: string;
  token_cost: number;
  model: string;
};

type LedgerRow = {
  id: string;
  created_at: string;
  model: string;
  project_count?: number;
  projects_count?: number;
  token_cost: number;
  input_tokens?: number;
  output_tokens?: number;
  output: string;
  validation_status: string;
  failed_checks: string[] | unknown;
};

const BG = "#0f172a";
const CARD = "#1e293b";
const BORDER = "#334155";
const TEXT = "#e2e8f0";
const MUTED = "#94a3b8";
const TEAL = "#0ea5a4";
const RED = "#dc2626";
const AMBER = "#d97706";
const GREEN = "#16a34a";

const fontStack = `'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`;
const monoStack = `ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;

type TabKey = "projects" | "digest" | "ledger";

function ProjectPulse() {
  const [tab, setTab] = useState<TabKey>("projects");

  return (
    <div style={{ background: BG, color: TEXT, minHeight: "100dvh", fontFamily: fontStack }}>
      <div style={{ maxWidth: 1180, margin: "0 auto", padding: "48px 32px" }}>
        <header style={{ marginBottom: 40 }}>
          <h1 style={{ fontSize: 22, fontWeight: 600, letterSpacing: -0.2, margin: 0 }}>Project Pulse</h1>
          <div style={{ fontFamily: monoStack, fontSize: 11, color: MUTED, marginTop: 4 }}>
            Notion · Supabase · Claude Sonnet 4.6
          </div>
        </header>

        <Tabs tab={tab} setTab={setTab} />

        <main style={{ marginTop: 32 }}>
          {tab === "projects" && <ProjectsView />}
          {tab === "digest" && <DigestView />}
          {tab === "ledger" && <LedgerView />}
        </main>
      </div>
      <style>{`
        :focus-visible { outline: 2px solid ${TEAL}; outline-offset: 2px; border-radius: 4px; }
        button, [role="tab"] { font-family: inherit; }
      `}</style>
    </div>
  );
}

function Tabs({ tab, setTab }: { tab: TabKey; setTab: (t: TabKey) => void }) {
  const items: { key: TabKey; label: string }[] = [
    { key: "projects", label: "Projects" },
    { key: "digest", label: "Digest" },
    { key: "ledger", label: "Ledger" },
  ];
  return (
    <div role="tablist" style={{ display: "flex", gap: 28, borderBottom: `1px solid ${BORDER}` }}>
      {items.map((it) => {
        const active = tab === it.key;
        return (
          <button
            key={it.key}
            role="tab"
            aria-selected={active}
            tabIndex={0}
            onClick={() => setTab(it.key)}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setTab(it.key); } }}
            style={{
              background: "transparent",
              border: "none",
              color: active ? TEXT : MUTED,
              padding: "12px 2px",
              fontSize: 14,
              fontWeight: active ? 600 : 500,
              cursor: "pointer",
              borderBottom: `2px solid ${active ? TEAL : "transparent"}`,
              marginBottom: -1,
            }}
          >
            {it.label}
          </button>
        );
      })}
    </div>
  );
}

function ErrorBanner({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div style={{
      background: CARD, border: `1px solid ${RED}`, borderLeft: `3px solid ${RED}`,
      padding: "12px 16px", borderRadius: 6, marginBottom: 20,
      display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16,
    }}>
      <div style={{ fontSize: 13, color: TEXT }}>{message}</div>
      <button onClick={onRetry} style={{
        background: "transparent", color: TEXT, border: `1px solid ${BORDER}`,
        padding: "6px 12px", borderRadius: 4, fontSize: 12, cursor: "pointer",
      }}>Retry</button>
    </div>
  );
}

function Spinner({ label }: { label?: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12, padding: 48 }}>
      <div style={{
        width: 20, height: 20, border: `2px solid ${BORDER}`, borderTopColor: TEAL,
        borderRadius: "50%", animation: "ppspin 0.8s linear infinite",
      }} />
      {label && <div style={{ fontSize: 13, color: MUTED }}>{label}</div>}
      <style>{`@keyframes ppspin { to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}

function StatusPill({ status }: { status: string }) {
  let bg = "transparent", color = MUTED, border = BORDER;
  if (status === "In Progress") { bg = "rgba(14,165,164,0.12)"; color = TEAL; border = "rgba(14,165,164,0.4)"; }
  else if (status === "Blocked") { bg = "rgba(220,38,38,0.12)"; color = "#fca5a5"; border = "rgba(220,38,38,0.4)"; }
  else if (status === "Done") { color = "#64748b"; }
  return (
    <span style={{
      display: "inline-block", padding: "2px 10px", borderRadius: 999,
      fontSize: 11, fontWeight: 500, background: bg, color, border: `1px solid ${border}`,
    }}>{status}</span>
  );
}

function ValidationPill({ status }: { status: string }) {
  const map: Record<string, { bg: string; color: string; border: string }> = {
    Passed: { bg: "rgba(22,163,74,0.12)", color: "#86efac", border: "rgba(22,163,74,0.4)" },
    Warn: { bg: "rgba(217,119,6,0.12)", color: "#fcd34d", border: "rgba(217,119,6,0.4)" },
    Failed: { bg: "rgba(220,38,38,0.12)", color: "#fca5a5", border: "rgba(220,38,38,0.4)" },
  };
  const s = map[status] ?? { bg: "transparent", color: MUTED, border: BORDER };
  return (
    <span style={{
      display: "inline-block", padding: "3px 12px", borderRadius: 999,
      fontSize: 11, fontWeight: 600, background: s.bg, color: s.color, border: `1px solid ${s.border}`,
    }}>{status}</span>
  );
}

/* -------------------- Projects -------------------- */

function ProjectsView() {
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState("All");
  const [ownerFilter, setOwnerFilter] = useState("All");
  const [expanded, setExpanded] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const r = await fetch("https://izwnywzimluxjssopkao.supabase.co/functions/v1/fetch-projects", {
        headers: { Authorization: `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}` },
      });
      if (!r.ok) throw new Error(`fetch-projects ${r.status}`);
      const data = await r.json();
      setProjects(data.projects as Project[]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const owners = useMemo(() => {
    if (!projects) return [];
    return Array.from(new Set(projects.map((p) => p.owner))).sort();
  }, [projects]);

  const filtered = useMemo(() => {
    if (!projects) return [];
    return projects.filter(
      (p) =>
        (statusFilter === "All" || p.status === statusFilter) &&
        (ownerFilter === "All" || p.owner === ownerFilter),
    );
  }, [projects, statusFilter, ownerFilter]);

  if (loading) return <Spinner label="Reading from Notion…" />;

  return (
    <div>
      {error && <ErrorBanner message={error} onRetry={load} />}

      <div style={{ display: "flex", gap: 12, marginBottom: 20 }}>
        <Select label="Status" value={statusFilter} onChange={setStatusFilter}
          options={["All", "Not Started", "In Progress", "Blocked", "Done"]} />
        <Select label="Owner" value={ownerFilter} onChange={setOwnerFilter}
          options={["All", ...owners]} />
      </div>

      <div style={{ background: CARD, border: `1px solid ${BORDER}`, borderRadius: 8, overflow: "hidden" }}>
        <div style={{
          display: "grid", gridTemplateColumns: "2fr 1.2fr 1fr 0.9fr 0.9fr",
          padding: "12px 20px", fontSize: 11, fontWeight: 600, color: MUTED,
          textTransform: "uppercase", letterSpacing: 0.5, borderBottom: `1px solid ${BORDER}`,
        }}>
          <div>Name</div><div>Owner</div><div>Status</div><div>Due</div><div>Last Update</div>
        </div>
        {filtered.length === 0 && (
          <div style={{ padding: 32, textAlign: "center", color: MUTED, fontSize: 13 }}>No matching projects.</div>
        )}
        {filtered.map((p) => {
          const isOpen = expanded === p.id;
          return (
            <div key={p.id} style={{ borderBottom: `1px solid ${BORDER}` }}>
              <button
                onClick={() => setExpanded(isOpen ? null : p.id)}
                style={{
                  width: "100%", textAlign: "left", background: "transparent", border: "none",
                  color: TEXT, cursor: "pointer", padding: "14px 20px",
                  display: "grid", gridTemplateColumns: "2fr 1.2fr 1fr 0.9fr 0.9fr",
                  alignItems: "center", fontSize: 13,
                }}
              >
                <div style={{ fontWeight: 500 }}>{p.name}</div>
                <div style={{ color: MUTED }}>{p.owner}</div>
                <div><StatusPill status={p.status} /></div>
                <div style={{ color: MUTED, fontFamily: monoStack, fontSize: 12 }}>{p.due_date}</div>
                <div style={{ color: MUTED, fontFamily: monoStack, fontSize: 12 }}>{p.last_update}</div>
              </button>
              {isOpen && (
                <div style={{ padding: "0 20px 16px 20px", color: MUTED, fontSize: 13, lineHeight: 1.6 }}>
                  {p.notes}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Select({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: string[]; }) {
  return (
    <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 11, color: MUTED, textTransform: "uppercase", letterSpacing: 0.5 }}>
      {label}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        style={{
          background: CARD, color: TEXT, border: `1px solid ${BORDER}`,
          padding: "8px 12px", borderRadius: 6, fontSize: 13, minWidth: 160,
          fontFamily: "inherit", cursor: "pointer",
        }}
      >
        {options.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    </label>
  );
}

/* -------------------- Digest -------------------- */

function DigestView() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<DigestResponse | null>(null);

  const run = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const r = await fetch("https://izwnywzimluxjssopkao.supabase.co/functions/v1/generate-digest", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`,
          "Content-Type": "application/json",
        },
      });
      if (!r.ok) throw new Error(`generate-digest ${r.status}`);
      const data = await r.json();
      if (data?.error) throw new Error(data.error);
      setResult(data as DigestResponse);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  return (
    <div>
      {error && <ErrorBanner message={error} onRetry={run} />}

      <div style={{ display: "flex", justifyContent: "center", marginBottom: 32 }}>
        <button
          onClick={run}
          disabled={loading}
          style={{
            background: TEAL, color: "#fff", border: "none", padding: "12px 24px",
            borderRadius: 6, fontSize: 14, fontWeight: 600, cursor: loading ? "default" : "pointer",
            opacity: loading ? 0.6 : 1, boxShadow: "0 1px 2px rgba(0,0,0,0.3)",
          }}
        >
          Generate Weekly Digest
        </button>
      </div>

      {loading && <Spinner label="Generating digest…" />}

      {!loading && result && (
        <div style={{ background: CARD, border: `1px solid ${BORDER}`, borderRadius: 8, padding: 28 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 12 }}>
            <ValidationPill status={result.validation.status} />
            <span style={{ fontSize: 12, color: MUTED }}>Validation</span>
          </div>
          {result.validation.failed_checks.length > 0 && (
            <div style={{ fontSize: 12, color: MUTED, marginBottom: 20, fontFamily: monoStack }}>
              Failed checks: {result.validation.failed_checks.join(", ")}
            </div>
          )}
          <pre style={{
            whiteSpace: "pre-wrap", wordBreak: "break-word",
            fontFamily: fontStack, fontSize: 15, lineHeight: 1.7, color: TEXT,
            background: "transparent", padding: "16px 0", margin: 0,
          }}>{result.digest}</pre>
          <div style={{
            marginTop: 24, paddingTop: 16, borderTop: `1px solid ${BORDER}`,
            fontSize: 11, color: MUTED, fontFamily: monoStack,
          }}>
            Logged to ledger as {result.ledger_id} · {result.model} · ${result.token_cost.toFixed(4)}
          </div>
        </div>
      )}
    </div>
  );
}

/* -------------------- Ledger -------------------- */

function LedgerView() {
  const [rows, setRows] = useState<LedgerRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const r = await fetch(
        "https://izwnywzimluxjssopkao.supabase.co/rest/v1/digest_ledger?select=*&order=created_at.desc",
        {
          headers: {
            apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
            Authorization: `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`,
          },
        },
      );
      if (!r.ok) throw new Error(`digest_ledger ${r.status}`);
      const data = await r.json();
      setRows(data as LedgerRow[]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  if (loading) return <Spinner />;

  const cols = "1.4fr 1.3fr 0.7fr 0.9fr 0.8fr 0.9fr";

  return (
    <div>
      {error && <ErrorBanner message={error} onRetry={load} />}

      {rows && rows.length === 0 ? (
        <div style={{
          background: CARD, border: `1px solid ${BORDER}`, borderRadius: 8,
          padding: 48, textAlign: "center", color: MUTED, fontSize: 13,
        }}>
          No digests generated yet. Try the Digest tab.
        </div>
      ) : (
        <div style={{ background: CARD, border: `1px solid ${BORDER}`, borderRadius: 8, overflow: "hidden" }}>
          <div style={{
            display: "grid", gridTemplateColumns: cols,
            padding: "12px 20px", fontSize: 11, fontWeight: 600, color: MUTED,
            textTransform: "uppercase", letterSpacing: 0.5, borderBottom: `1px solid ${BORDER}`,
          }}>
            <div>Created</div><div>Model</div><div>Projects</div><div>Status</div><div>Tokens</div><div>Cost</div>
          </div>
          {rows?.map((r) => {
            const isOpen = expanded === r.id;
            const fails = Array.isArray(r.failed_checks) ? r.failed_checks as string[] : [];
            const projects = r.project_count ?? r.projects_count ?? 0;
            const tokens = (r.input_tokens ?? 0) + (r.output_tokens ?? 0);
            return (
              <div key={r.id} style={{ borderBottom: `1px solid ${BORDER}` }}>
                <button
                  onClick={() => setExpanded(isOpen ? null : r.id)}
                  style={{
                    width: "100%", textAlign: "left", background: "transparent", border: "none",
                    color: TEXT, cursor: "pointer", padding: "14px 20px",
                    display: "grid", gridTemplateColumns: cols,
                    alignItems: "center", fontSize: 13,
                  }}
                >
                  <div style={{ fontFamily: monoStack, fontSize: 12, color: MUTED }}>{fmtDate(r.created_at)}</div>
                  <div style={{ fontFamily: monoStack, fontSize: 12 }}>{r.model}</div>
                  <div style={{ color: MUTED }}>{projects}</div>
                  <div><ValidationPill status={r.validation_status} /></div>
                  <div style={{ fontFamily: monoStack, fontSize: 12, color: MUTED }}>{tokens.toLocaleString()}</div>
                  <div style={{ fontFamily: monoStack, fontSize: 12 }}>${Number(r.token_cost).toFixed(4)}</div>
                </button>
                {isOpen && (
                  <div style={{ padding: "0 20px 20px 20px" }}>
                    {fails.length > 0 && (
                      <div style={{ fontSize: 12, color: MUTED, marginBottom: 12, fontFamily: monoStack }}>
                        Failed checks: {fails.join(", ")}
                      </div>
                    )}
                    <pre style={{
                      whiteSpace: "pre-wrap", wordBreak: "break-word",
                      fontFamily: fontStack, fontSize: 13, lineHeight: 1.65, color: TEXT,
                      background: BG, padding: 16, margin: 0, borderRadius: 6,
                      border: `1px solid ${BORDER}`,
                    }}>{r.output}</pre>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function fmtDate(iso: string) {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}