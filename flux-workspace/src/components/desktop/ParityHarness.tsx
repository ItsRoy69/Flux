"use client";

import React, { useState, useCallback, useEffect } from "react";
import { useMigration } from "@/lib/migration";
import type { ParityTier, GraphEdge, GraphNode } from "@/lib/migration";

const API_BASE = typeof window !== "undefined"
  ? (process.env.NEXT_PUBLIC_API_BASE || "http://localhost:8000")
  : "http://localhost:8000";

const T = {
  bg:      "#0d1117",
  surface: "#161b22",
  surface2:"#21262d",
  border:  "#30363d",
  text:    "#f0f6fc",
  dim:     "#8b949e",
  muted:   "#484f58",
  blue:    "#58a6ff",
  green:   "#3fb950",
  red:     "#f85149",
  amber:   "#d29922",
};

function StatusBadge({ label, color }: { label: string; color: string }) {
  return (
    <span className="text-[10px] px-2 py-0.5 rounded font-medium" style={{ background: color + "18", color }}>
      {label}
    </span>
  );
}

function TierRow({ tier }: { tier: ParityTier & { status?: string } }) {
  const [open, setOpen] = useState(false);
  const isSkipped = tier.status === "superseded" || tier.status === "not_applicable";
  const color = isSkipped ? T.dim : tier.passed ? T.green : T.red;
  const label = isSkipped ? "skipped" : tier.passed ? "pass" : "fail";

  const tierNames: Record<string, string> = {
    T1_formula_completeness:    "T1 — Formula Completeness",
    T3_golden_file_equivalence: "T3 — Golden File",
    shadow_validation:          "Shadow — LLM Fixture",
  };
  const displayName = tierNames[tier.tier] ?? tier.tier.replace(/_/g, " ");

  return (
    <div style={{ borderBottom: `1px solid ${T.border}` }}>
      <button
        onClick={() => setOpen(!open)}
        className="flex items-center gap-3 w-full px-4 py-3 text-left hover:bg-white/[0.02] transition-colors"
      >
        <div className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: color }} />
        <span className="flex-1 text-[12px] font-medium" style={{ color: T.text }}>{displayName}</span>
        <StatusBadge label={label} color={color} />
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none"
          className="shrink-0 transition-transform"
          style={{ transform: open ? "rotate(180deg)" : "rotate(0deg)", color: T.muted }}
        >
          <path d="M2 4l4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </button>
      {open && (
        <div className="px-4 pb-3 pt-0">
          <pre className="text-[10px] font-mono leading-relaxed whitespace-pre-wrap" style={{ color: T.dim }}>
            {tier.feedback}
          </pre>
        </div>
      )}
    </div>
  );
}

function FixtureRow({ fixture }: { fixture: Record<string, unknown> }) {
  const [open, setOpen] = useState(false);
  const passed = Boolean(fixture.passed);
  const id = String(fixture.fixture_id ?? fixture.name ?? "case");
  const desc = fixture.description ? String(fixture.description) : null;
  const diffs = Array.isArray(fixture.differences) ? fixture.differences as string[] : [];
  const trace = fixture.arithmetic_trace as Record<string, string> | null;
  const source = fixture.baseline_mode ? `[${fixture.baseline_mode}]` : null;

  return (
    <div style={{ borderBottom: `1px solid ${T.border}` }}>
      <button
        onClick={() => setOpen(!open)}
        className="flex items-center gap-3 w-full px-4 py-2.5 text-left hover:bg-white/[0.02] transition-colors"
      >
        <div className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: passed ? T.green : T.red }} />
        <span className="flex-1 text-[11px] font-mono" style={{ color: T.text }}>{id}</span>
        {desc && <span className="text-[10px] truncate max-w-[160px] hidden sm:block" style={{ color: T.dim }}>{desc}</span>}
        {source && <span className="text-[9px] font-mono" style={{ color: T.muted }}>{source}</span>}
        <StatusBadge label={passed ? "match" : "diff"} color={passed ? T.green : T.red} />
      </button>
      {open && (
        <div className="px-4 pb-3" style={{ borderTop: `1px solid ${T.border}` }}>
          {!passed && diffs.length > 0 && (
            <div className="pt-2 space-y-1">
              {diffs.map((d, i) => (
                <div key={i} className="text-[10px] font-mono pl-3" style={{ color: T.red, borderLeft: `2px solid ${T.red}` }}>
                  {d}
                </div>
              ))}
            </div>
          )}
          {passed && trace && (
            <div className="pt-2">
              <div className="text-[10px] mb-1.5 uppercase tracking-widest" style={{ color: T.muted }}>Arithmetic trace</div>
              <div className="space-y-1">
                {Object.entries(trace).map(([k, v]) => (
                  <div key={k} className="flex gap-4 text-[10px] font-mono">
                    <span className="w-36 shrink-0 truncate" style={{ color: T.dim }}>{k}</span>
                    <span style={{ color: T.text }}>{String(v)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = useCallback(() => {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }, [text]);

  return (
    <button
      onClick={handleCopy}
      className="flex items-center gap-1.5 text-[10px] px-2 py-1 rounded transition-colors"
      style={{
        background: copied ? T.green + "18" : T.surface2,
        color: copied ? T.green : T.dim,
        border: `1px solid ${copied ? T.green + "40" : T.border}`,
      }}
    >
      {copied ? (
        <>
          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <polyline points="20 6 9 17 4 12" />
          </svg>
          copied
        </>
      ) : (
        <>
          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
            <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
          </svg>
          copy
        </>
      )}
    </button>
  );
}

export function ParityHarness() {
  const { state } = useMigration();
  const [tab, setTab] = useState<"tiers" | "code" | "diff">("tiers");
  const [fullFunctionSource, setFullFunctionSource] = useState<string | null>(null);
  const [fullServiceSource, setFullServiceSource] = useState<string | null>(null);

  const arch = state.architectureData as Record<string, unknown> | null;
  const candidateSource: string =
    (fullFunctionSource ?? arch?.pure_function_source ?? arch?.candidate_source ?? arch?.generated_python ?? "") as string;
  const wrappedSource: string = fullServiceSource ?? state.wrappedServiceSource ?? "";
  const targetLang: string = (arch?.target_lang as string) ?? "python";
  const langLabel = targetLang.toUpperCase();

  // Fetch full (non-truncated) source from API when migration completes
  useEffect(() => {
    if (state.status !== "completed" || !state.migrationId) return;
    const mid = state.migrationId;
    fetch(`${API_BASE}/api/migrate/${mid}/code/function`)
      .then(r => r.ok ? r.text() : null)
      .then(text => { if (text) setFullFunctionSource(text); })
      .catch(() => {});
    fetch(`${API_BASE}/api/migrate/${mid}/code/service`)
      .then(r => r.ok ? r.text() : null)
      .then(text => { if (text) setFullServiceSource(text); })
      .catch(() => {});
  }, [state.status, state.migrationId]);

  const [codeView, setCodeView] = useState<"function" | "service">("function");

  const parityReport = state.parityReport;
  const tiers = parityReport?.tiers ?? [];

  const t3Tier = tiers.find(t => t.tier === "T3_golden_file_equivalence");
  const shadowTier = tiers.find(t => t.tier === "shadow_validation");
  const fixtureCases = (t3Tier?.details as { cases?: Record<string, unknown>[] } | undefined)?.cases ?? [];
  const shadowCases  = (shadowTier?.details as { cases?: Record<string, unknown>[] } | undefined)?.cases ?? [];
  const allCases = [...fixtureCases, ...shadowCases];

  const filename     = state.filePath
    ? (state.filePath.replace(/\\/g, "/").split("/").pop() ?? state.filePath)
    : null;
  const targetMethod = state.targetMethod ?? "method";

  const nodes = (state.neo4jContext?.nodes ?? []) as GraphNode[];
  const edges = (state.neo4jContext?.edges ?? []) as GraphEdge[];
  const deps = edges.filter(e => e.source === targetMethod);

  const overallColor = !parityReport ? T.dim : parityReport.overall_passed ? T.green : T.red;
  const overallLabel = !parityReport ? "" : parityReport.overall_passed ? "PASS" : "FAIL";

  const tabs = [
    { id: "tiers" as const, label: "Tier Results" },
    { id: "code"  as const, label: "Code" },
    { id: "diff"  as const, label: "Fixture Diff" },
  ];

  const activeCode = codeView === "service" && wrappedSource ? wrappedSource : candidateSource;

  return (
    <div className="flex flex-col h-full text-[12px] overflow-hidden" style={{ background: T.bg, color: T.text }}>

      {/* Header */}
      <div className="px-4 py-2.5 flex items-center gap-3 shrink-0" style={{ borderBottom: `1px solid ${T.border}` }}>
        <span className="text-[11px] font-semibold" style={{ color: T.dim }}>PARITY HARNESS</span>
        {parityReport && (
          <div className="ml-auto flex items-center gap-2">
            <span className="text-[11px] font-medium" style={{ color: overallColor }}>{overallLabel}</span>
            <span className="text-[10px]" style={{ color: T.dim }}>{parityReport.tiers_passed}/{parityReport.tiers_total} tiers</span>
          </div>
        )}
        {!parityReport && (
          <span className="ml-auto text-[10px]" style={{ color: T.muted }}>Awaiting migration</span>
        )}
      </div>

      {/* Tab bar */}
      <div className="flex shrink-0" style={{ borderBottom: `1px solid ${T.border}`, background: T.surface }}>
        {tabs.map(t => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className="px-4 py-2 text-[11px] font-medium transition-colors relative"
            style={{ color: tab === t.id ? T.text : T.dim }}
          >
            {tab === t.id && (
              <div className="absolute bottom-0 left-0 right-0 h-[1px]" style={{ background: T.blue }} />
            )}
            {t.label}
            {t.id === "diff" && allCases.length > 0 && (
              <span className="ml-1.5 text-[9px] px-1 rounded" style={{ background: T.blue + "22", color: T.blue }}>
                {allCases.length}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="flex-1 overflow-auto">

        {/* ── Tiers tab ── */}
        {tab === "tiers" && (
          <div>
            {tiers.length === 0 ? (
              <div className="flex items-center justify-center py-16 text-[11px]" style={{ color: T.muted }}>
                No results yet — run a migration first.
              </div>
            ) : (
              tiers.map((tier, i) => (
                <TierRow key={i} tier={tier as ParityTier & { status?: string }} />
              ))
            )}
          </div>
        )}

        {/* ── Code tab ── */}
        {tab === "code" && (
          <div className="flex h-full">
            {/* Legacy Java panel */}
            <div className="w-[40%] flex flex-col" style={{ borderRight: `1px solid ${T.border}` }}>
              <div className="px-3 py-2 flex items-center gap-2 shrink-0" style={{ borderBottom: `1px solid ${T.border}`, background: T.surface }}>
                <span className="text-[10px] font-medium" style={{ color: T.dim }}>LEGACY JAVA</span>
                <span className="ml-auto text-[10px] truncate max-w-[120px]" style={{ color: T.muted }}>
                  {filename ?? "source.java"}
                </span>
              </div>
              <div className="flex-1 overflow-auto p-4 text-[11px] font-mono leading-relaxed" style={{ color: T.dim }}>
                {state.neo4jContext ? (
                  <>
                    <div style={{ color: T.muted }} className="mb-2">{"// " + targetMethod + "()"}</div>
                    <div style={{ color: T.text }}>{"public Object " + targetMethod + "() {"}</div>
                    <div className="pl-4 mt-1">
                      {deps.length === 0 ? (
                        <div style={{ color: T.muted }}>{"// No detected external dependencies"}</div>
                      ) : (
                        deps.map((e, i) => (
                          <div key={i} style={{ color: e.action === "READ" ? "#0ea5e9" : e.action === "WRITE" ? T.red : T.dim }}>
                            {e.action ? `[${e.action}] ` : ""}{e.target}
                            {e.label && e.label !== "CALLS" ? ` via ${e.label}` : ""}
                          </div>
                        ))
                      )}
                    </div>
                    <div style={{ color: T.text }}>{"}"}</div>
                    {nodes.length > 0 && (
                      <div className="mt-4 pt-3" style={{ borderTop: `1px solid ${T.border}` }}>
                        <div className="text-[9px] uppercase tracking-widest mb-2" style={{ color: T.muted }}>
                          AST Nodes ({nodes.length})
                        </div>
                        {nodes.map(n => (
                          <div key={n.id} className="flex items-center gap-2 py-0.5">
                            <div className="w-1 h-1 rounded-full" style={{ background: T.muted }} />
                            <span style={{ color: T.dim }}>{n.id}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                ) : (
                  <div className="flex items-center justify-center h-full" style={{ color: T.muted }}>
                    AST context will appear after migration.
                  </div>
                )}
              </div>
            </div>

            {/* Generated Python panel */}
            <div className="flex-1 flex flex-col">
              <div className="px-3 py-2 flex items-center gap-2 shrink-0" style={{ borderBottom: `1px solid ${T.border}`, background: T.surface }}>
                <span className="text-[10px] font-medium" style={{ color: T.dim }}>GENERATED {langLabel}</span>
                {wrappedSource && (
                  <div className="flex gap-1 ml-2">
                    <button
                      onClick={() => setCodeView("function")}
                      className="text-[9px] px-1.5 py-0.5 rounded"
                      style={{ background: codeView === "function" ? T.blue + "22" : "transparent", color: codeView === "function" ? T.blue : T.muted }}
                    >
                      pure fn
                    </button>
                    <button
                      onClick={() => setCodeView("service")}
                      className="text-[9px] px-1.5 py-0.5 rounded"
                      style={{ background: codeView === "service" ? T.blue + "22" : "transparent", color: codeView === "service" ? T.blue : T.muted }}
                    >
                      service
                    </button>
                  </div>
                )}
                {parityReport?.overall_passed && (
                  <span className="ml-auto"><StatusBadge label="certified" color={T.green} /></span>
                )}
                {activeCode && (
                  <span className={parityReport?.overall_passed ? "" : "ml-auto"}>
                    <CopyButton text={activeCode} />
                  </span>
                )}
              </div>
              <div className="flex-1 overflow-auto p-4">
                {activeCode ? (
                  <pre className="text-[11px] font-mono leading-relaxed whitespace-pre-wrap" style={{ color: "#a8c4a2" }}>
                    {activeCode}
                  </pre>
                ) : (
                  <div className="flex items-center justify-center h-full text-[11px]" style={{ color: T.muted }}>
                    Generated output will appear after migration.
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ── Diff tab ── */}
        {tab === "diff" && (
          <div>
            {allCases.length === 0 ? (
              <div className="flex items-center justify-center py-16 text-[11px]" style={{ color: T.muted }}>
                {parityReport ? "No fixture data from this run." : "Run a migration to see fixture diffs."}
              </div>
            ) : (
              <>
                {parityReport?.summary && (
                  <div className="px-4 py-3 text-[11px]" style={{ borderBottom: `1px solid ${T.border}`, color: overallColor }}>
                    {parityReport.summary}
                  </div>
                )}
                {fixtureCases.length > 0 && (
                  <div className="px-4 py-1.5 text-[9px] uppercase tracking-widest" style={{ color: T.muted, background: T.surface }}>
                    T3 Golden Fixtures ({fixtureCases.length})
                  </div>
                )}
                {fixtureCases.map((c, i) => <FixtureRow key={`t3-${i}`} fixture={c} />)}
                {shadowCases.length > 0 && (
                  <div className="px-4 py-1.5 text-[9px] uppercase tracking-widest" style={{ color: T.muted, background: T.surface }}>
                    Shadow / LLM Fixtures ({shadowCases.length})
                  </div>
                )}
                {shadowCases.map((c, i) => <FixtureRow key={`shadow-${i}`} fixture={c} />)}
              </>
            )}
          </div>
        )}

      </div>
    </div>
  );
}
