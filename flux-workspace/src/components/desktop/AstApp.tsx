"use client";

import React, { useState } from "react";
import { useMigration } from "@/lib/migration";
import type { GraphNode, GraphEdge } from "@/lib/migration";

const T = {
  bg:      "#000000",
  surface: "#0A0A0A",
  surface2:"#121212",
  border:  "#262626",
  text:    "#FFFFFF",
  dim:     "#A3A3A3",
  muted:   "#525252",
  accent:  "#E5E5E5",
  subtle:  "#1E1E1E",
  hi1:     "#3b82f6",
  hi2:     "#8b5cf6",
  green:   "#22c55e",
  red:     "#f85149",
};

function PipelineStep({ label, done }: { label: string; done: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <div
        className="w-2.5 h-2.5 rounded-full shrink-0"
        style={{
          background: done ? T.accent : T.surface2,
          border: `1px solid ${done ? T.accent : T.border}`
        }}
      />
      <span className="text-[12px] font-medium tracking-wide" style={{ color: done ? T.text : T.dim }}>
        {label}
      </span>
      {done && (
        <span className="ml-auto text-[10px] font-bold" style={{ color: T.accent }}>✓</span>
      )}
    </div>
  );
}

function DynamicAstView({
  targetMethod,
  nodes,
  edges,
}: {
  targetMethod: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
}) {
  if (nodes.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-3 py-16" style={{ color: T.muted }}>
        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
          <circle cx="12" cy="12" r="10" />
          <path d="M12 8v4M12 16h.01" />
        </svg>
        <span className="text-[12px] italic">Run a migration to see the AST analysis.</span>
      </div>
    );
  }

  const deps = edges.filter(e => e.source === targetMethod);
  const allTargets = new Set(deps.map(e => e.target));
  const reads  = deps.filter(e => e.action === "READ");
  const writes = deps.filter(e => e.action === "WRITE");
  const calls  = deps.filter(e => e.action === null || (e.action !== "READ" && e.action !== "WRITE"));

  return (
    <div className="font-mono text-[13px] leading-[1.9] w-full min-w-max">
      <div style={{ color: T.muted }}>{"// AST-extracted method — Neo4j graph context"}</div>
      <div className="mt-3 flex gap-2">
        <span style={{ color: T.hi2 }}>public</span>
        <span style={{ color: T.dim }}>Object</span>
        <span style={{ color: T.text }} className="font-bold">{targetMethod}</span>
        <span style={{ color: T.dim }}>(…) {"{"}</span>
      </div>

      <div className="pl-8 border-l border-dashed mt-3 space-y-4" style={{ borderColor: T.border }}>

        {calls.length > 0 && (
          <div>
            <div style={{ color: T.muted }} className="mb-1">{"// Method calls"}</div>
            {calls.map((e, i) => (
              <div key={i}>
                <span style={{ color: T.dim }}>invoke </span>
                <span
                  className="px-1.5 py-0.5 mx-0.5 rounded font-medium"
                  style={{ background: T.hi1 + "20", color: T.hi1 }}
                >
                  {e.target}()
                </span>
              </div>
            ))}
          </div>
        )}

        {reads.length > 0 && (
          <div>
            <div style={{ color: T.muted }} className="mb-1">{"// Database reads"}</div>
            {reads.map((e, i) => (
              <div key={i}>
                <span style={{ color: T.dim }}>READ </span>
                <span
                  className="px-1.5 py-0.5 mx-0.5 rounded font-medium"
                  style={{ background: "#0ea5e920", color: "#0ea5e9" }}
                >
                  {e.target}
                </span>
              </div>
            ))}
          </div>
        )}

        {writes.length > 0 && (
          <div>
            <div style={{ color: T.muted }} className="mb-1">{"// Database writes"}</div>
            {writes.map((e, i) => (
              <div key={i}>
                <span style={{ color: T.dim }}>WRITE </span>
                <span
                  className="px-1.5 py-0.5 mx-0.5 rounded font-medium"
                  style={{ background: "#f8514920", color: T.red }}
                >
                  {e.target}
                </span>
              </div>
            ))}
          </div>
        )}

        {deps.length === 0 && (
          <div style={{ color: T.muted }}>{"// No external dependencies detected"}</div>
        )}

        <div>
          <span style={{ color: T.hi2 }}>return</span>
          <span style={{ color: T.dim }}> …;</span>
        </div>
      </div>

      <div className="mt-2" style={{ color: T.dim }}>{"}"}</div>

      {allTargets.size > 0 && (
        <div className="mt-6 pt-4 text-[11px]" style={{ borderTop: `1px dashed ${T.border}`, color: T.muted }}>
          {allTargets.size} resolved dependency node{allTargets.size !== 1 ? "s" : ""}
        </div>
      )}
    </div>
  );
}

type AstTab = "ast" | "diff";

const API_BASE = typeof window !== "undefined"
  ? (process.env.NEXT_PUBLIC_API_BASE || "http://localhost:8000")
  : "http://localhost:8000";

export function AstApp() {
  const { state } = useMigration();
  const { neo4jContext, discoveryData, filePath, targetMethod: stateMethod,
          javaSource, wrappedServiceSource, parityReport, migrationId,
          detectedFramework } = state;
  const [activeTab, setActiveTab] = useState<AstTab>("ast");

  const nodes = (neo4jContext?.nodes ?? []) as GraphNode[];
  const edges = (neo4jContext?.edges ?? []) as GraphEdge[];

  const targetId = stateMethod
    ?? (edges.length > 0 ? edges[0].source : (nodes[0]?.id ?? "method"));

  const disc = discoveryData as Record<string, unknown> | null;
  const formulaIr = disc?.formula_ir as Record<string, unknown> | null ?? null;
  const targetLang = (disc?.target_lang as string) ?? "python";
  const fileExt = targetLang === "go" ? ".go" : targetLang === "typescript" ? ".ts" : ".py";
  const serviceLabel = targetLang === "go" ? "Go http.Handler" : targetLang === "typescript" ? "Express service" : "FastAPI service";

  const filename = filePath
    ? (filePath.replace(/\\/g, "/").split("/").pop() ?? filePath)
    : null;

  const hasDiff = !!(javaSource && wrappedServiceSource);

  return (
    <div className="flex h-full overflow-hidden" style={{ background: T.bg, color: T.text }}>

      {/* ── LEFT SIDEBAR ── */}
      <div className="w-[280px] shrink-0 flex flex-col" style={{ borderRight: `1px solid ${T.border}`, background: T.surface }}>

        {/* Pipeline Section */}
        <div className="p-5" style={{ borderBottom: `1px solid ${T.border}` }}>
          <div className="text-[10px] font-bold tracking-widest mb-4" style={{ color: T.dim }}>AST PIPELINE</div>
          <div className="space-y-4">
            <PipelineStep label="Source Parsed"   done={!!neo4jContext} />
            <PipelineStep label="Graph Ingested"  done={(neo4jContext?.nodes?.length ?? 0) > 0} />
            <PipelineStep label="Logic Extracted" done={!!discoveryData} />
            <PipelineStep label="Formula Derived" done={!!formulaIr} />
          </div>
        </div>

        {/* Parity Report Section */}
        {parityReport && (
          <div className="p-4 shrink-0" style={{ borderBottom: `1px solid ${T.border}` }}>
            <div className="flex items-center justify-between mb-3">
              <span className="text-[10px] font-bold tracking-widest" style={{ color: T.dim }}>PARITY</span>
              <span
                className="text-[10px] font-bold px-2 py-0.5 rounded"
                style={{
                  background: parityReport.overall_passed ? T.green + "20" : T.red + "20",
                  color: parityReport.overall_passed ? T.green : T.red,
                }}
              >
                {parityReport.tiers_passed}/{parityReport.tiers_total} TIERS
              </span>
            </div>
            <div className="space-y-1.5">
              {(parityReport.tiers ?? []).map((tier, i) => (
                <div key={i} className="flex items-center gap-2 text-[11px]">
                  <span style={{ color: tier.passed ? T.green : T.red }}>{tier.passed ? "✓" : "✗"}</span>
                  <span style={{ color: tier.passed ? T.dim : T.text }} className="font-mono">{tier.tier}</span>
                  {!tier.passed && tier.feedback && (
                    <span className="truncate text-[10px]" style={{ color: T.muted }} title={tier.feedback}>
                      {tier.feedback.slice(0, 28)}…
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Resolved Nodes Section */}
        <div className="flex-1 flex flex-col overflow-hidden">
          <div className="px-5 py-4 shrink-0 flex items-center justify-between" style={{ borderBottom: `1px solid ${T.border}` }}>
            <span className="text-[10px] font-bold tracking-widest" style={{ color: T.dim }}>RESOLVED NODES</span>
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded" style={{ background: T.surface2, color: T.text }}>
              {nodes.length}
            </span>
          </div>

          <div className="flex-1 overflow-auto p-3 space-y-1">
            {nodes.length > 0 ? (
              nodes.map((n) => (
                <div
                  key={n.id}
                  className="flex items-center gap-3 px-3 py-2 rounded-md cursor-default hover:bg-white/5 transition-colors"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={n.id === targetId ? T.accent : T.dim} strokeWidth="2">
                    <circle cx="12" cy="12" r="10" />
                    <path d="M12 8v8M8 12h8" />
                  </svg>
                  <span className="text-[12px] font-mono truncate" style={{ color: n.id === targetId ? T.text : T.dim }}>
                    {n.id}()
                  </span>
                </div>
              ))
            ) : (
              <div className="px-3 py-4 text-[12px] italic text-center" style={{ color: T.muted }}>
                Awaiting AST parse…
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ── RIGHT MAIN AREA ── */}
      <div className="flex-1 flex flex-col min-w-0">

        {/* Editor Header + Tabs */}
        <div className="h-[48px] shrink-0 flex items-center px-5 gap-3" style={{ borderBottom: `1px solid ${T.border}`, background: T.surface2 }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={T.dim} strokeWidth="2">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
            <polyline points="14 2 14 8 20 8" />
          </svg>
          <span className="text-[13px] font-medium" style={{ color: T.text }}>
            {filename ?? "awaiting source…"}
          </span>
          {detectedFramework && (
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded" style={{ background: T.hi2 + "20", color: T.hi2 }}>
              {detectedFramework}
            </span>
          )}

          {/* Tab switcher */}
          <div className="ml-auto flex items-center gap-1">
            {(["ast", "diff"] as AstTab[]).map((tab) => (
              <button
                key={tab}
                onClick={() => setActiveTab(tab)}
                disabled={tab === "diff" && !hasDiff}
                className="text-[11px] font-mono px-2.5 py-1 rounded transition-colors"
                style={{
                  background: activeTab === tab ? T.accent + "20" : "transparent",
                  color: activeTab === tab ? T.accent : (tab === "diff" && !hasDiff ? T.muted : T.dim),
                  border: `1px solid ${activeTab === tab ? T.accent + "40" : "transparent"}`,
                  cursor: tab === "diff" && !hasDiff ? "not-allowed" : "pointer",
                }}
              >
                {tab === "ast" ? "AST" : "Diff"}
              </button>
            ))}
            {targetId && (
              <span className="ml-2 text-[11px] font-mono px-2 py-1 rounded" style={{ background: T.bg, color: T.dim, border: `1px solid ${T.border}` }}>
                {targetId}()
              </span>
            )}
          </div>
        </div>

        {/* Tab Content */}
        {activeTab === "ast" ? (
          <>
            <div className="flex-1 overflow-auto p-6 bg-[#000000]">
              <DynamicAstView targetMethod={targetId} nodes={nodes} edges={edges} />
            </div>

            {formulaIr && (
              <div className="shrink-0 p-5 shadow-2xl" style={{ borderTop: `1px solid ${T.border}`, background: T.surface }}>
                <div className="flex items-center gap-2 mb-3">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={T.accent} strokeWidth="2">
                    <path d="M4 7V4h16v3M9 20h6M12 4v16" />
                  </svg>
                  <span className="text-[11px] font-bold tracking-widest" style={{ color: T.accent }}>
                    EXTRACTED FORMULA (IR)
                  </span>
                </div>
                <div className="font-mono text-[13px] bg-[#000000] border rounded-lg p-4" style={{ borderColor: T.border }}>
                  <div className="flex items-center gap-3">
                    <span style={{ color: T.dim }}>Target:</span>
                    <span style={{ color: T.text }} className="font-semibold">{String(formulaIr.method_name ?? targetId)}</span>
                  </div>
                  <div className="flex items-center gap-3 mt-2">
                    <span style={{ color: T.dim }}>Logic:</span>
                    <span style={{ color: T.text }} className="font-semibold">{String(formulaIr.formula ?? "")}</span>
                  </div>
                  <div className="mt-4 pt-3 flex gap-6 overflow-x-auto" style={{ borderTop: `1px dashed ${T.border}` }}>
                    {((formulaIr.formula_terms ?? []) as { name: string; source_method: string }[]).map((t, i) => (
                      <div key={i} className="flex items-center gap-2 shrink-0 bg-white/5 px-2 py-1 rounded">
                        <span style={{ color: T.text }}>{t.name}</span>
                        <span style={{ color: T.muted }}>→</span>
                        <span style={{ color: T.dim }}>{t.source_method}()</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </>
        ) : (
          /* ── DIFF VIEW ── */
          <div className="flex-1 flex flex-col overflow-hidden">
          {/* Download bar */}
          {migrationId && (
            <div className="shrink-0 flex items-center gap-3 px-4 py-2" style={{ borderBottom: `1px solid ${T.border}`, background: T.surface }}>
              <span className="text-[10px]" style={{ color: T.muted }}>Download:</span>
              <a
                href={`${API_BASE}/api/migrate/${migrationId}/code/function`}
                target="_blank" rel="noopener noreferrer"
                className="text-[11px] px-2.5 py-1 rounded transition-colors hover:opacity-80"
                style={{ background: T.hi1 + "20", color: T.hi1, border: `1px solid ${T.hi1}40` }}
              >
                {`function${fileExt}`}
              </a>
              <a
                href={`${API_BASE}/api/migrate/${migrationId}/code/service`}
                target="_blank" rel="noopener noreferrer"
                className="text-[11px] px-2.5 py-1 rounded transition-colors hover:opacity-80"
                style={{ background: T.hi2 + "20", color: T.hi2, border: `1px solid ${T.hi2}40` }}
              >
                {`service${fileExt}`}
              </a>
            </div>
          )}
          <div className="flex-1 flex overflow-hidden">
            {/* Java source */}
            <div className="flex-1 flex flex-col min-w-0" style={{ borderRight: `1px solid ${T.border}` }}>
              <div className="px-4 py-2 text-[10px] font-bold tracking-widest shrink-0" style={{ color: T.dim, borderBottom: `1px solid ${T.border}`, background: T.surface }}>
                SOURCE — {filename ?? "Java"}
              </div>
              <pre
                className="flex-1 overflow-auto p-4 text-[12px] leading-relaxed font-mono"
                style={{ background: "#000000", color: "#d4d4d4", margin: 0 }}
              >
                {javaSource ?? ""}
              </pre>
            </div>

            {/* Python output */}
            <div className="flex-1 flex flex-col min-w-0">
              <div className="px-4 py-2 text-[10px] font-bold tracking-widest shrink-0" style={{ color: T.dim, borderBottom: `1px solid ${T.border}`, background: T.surface }}>
                OUTPUT — {targetLang.toUpperCase()} ({serviceLabel})
              </div>
              <pre
                className="flex-1 overflow-auto p-4 text-[12px] leading-relaxed font-mono"
                style={{ background: "#000000", color: "#9cdcfe", margin: 0 }}
              >
                {wrappedServiceSource ?? ""}
              </pre>
            </div>
          </div>
          </div>
        )}

      </div>
    </div>
  );
}
