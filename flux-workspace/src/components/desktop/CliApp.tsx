"use client";

import React, { useState, useRef, useEffect, useCallback } from "react";
import { useMigration, type MigrationEvent } from "@/lib/migration";

/* ── Vibrant, Smooth Modern Terminal Palette ── */
const C = {
  bg: "transparent",
  text: "#FFFFFF",
  dim: "#999999",
  blue: "#3291FF",
  cyan: "#00E5FF",
  yellow: "#F5A623",
  red: "#FF3366",
  green: "#00E676",
  purple: "#C879FF",
};

/* ── Format event cleanly ── */
function formatEvent(evt: MigrationEvent): { color: string; title: string; lines: string[] } {
  if (evt.event === "migration_started") {
    const d = evt.data as Record<string, string>;
    return {
      color: C.green,
      title: "MIGRATION_INIT",
      lines: [
        `ID:     ${d.migration_id}`,
        `File:   ${d.file_path}`,
        `Method: ${d.target_method}`
      ],
    };
  }
  if (evt.event === "node" && evt.node === "neo4j_health_check") {
    const s = (evt.data as any)?.state ?? {};
    const ok = s.neo4j_status === "connected";
    return {
      color: ok ? C.green : C.red,
      title: "NEO4J_HEALTH",
      lines: ok
        ? [`Status: Connected`]
        : [
            `Status: Unreachable`,
            `Fix:    Run "docker-compose up -d" in repo root`,
            s.validation_feedback ? `Detail: ${s.validation_feedback}` : '',
          ].filter(Boolean),
    };
  }
  if (evt.event === "node" && evt.node === "ast_context_node") {
    const ctx = (evt.data as any)?.state?.neo4j_context;
    return {
      color: C.cyan,
      title: "AST_DISCOVERY",
      lines: [
        `Status: Parsed source into graph space`,
        `Nodes:  ${ctx?.nodes?.length ?? 0} extracted`,
        `Edges:  ${ctx?.edges?.length ?? 0} mapped dependencies`
      ],
    };
  }
  if (evt.event === "node" && evt.node === "discovery_agent") {
    const s = (evt.data as any)?.state ?? {};
    return {
      color: C.blue,
      title: "LOGIC_EXTRACTION",
      lines: [
        `IR Formula: ${s.formula_ir?.formula ?? "none"}`,
        `Test Cases: ${s.test_cases?.length ?? 0} golden constraints generated`
      ],
    };
  }
  if (evt.event === "node" && evt.node === "architecture_agent") {
    const s = (evt.data as any)?.state ?? {};
    return {
      color: C.purple,
      title: "ARCHITECTURE_SYNTHESIS",
      lines: [
        `Attempt: ${s.retry_count ?? "?"}`,
        `Output:  Synthesized ${(s.generated_python ?? "").length} bytes of Python`
      ],
    };
  }
  if (evt.event === "node" && evt.node === "validator") {
    const s = (evt.data as any)?.state ?? {};
    const passed = s.validation_passed;
    return {
      color: passed ? C.green : C.red,
      title: "SHADOW_VALIDATOR",
      lines: [
        `Result:  ${passed ? "PASS" : "FAIL"}`,
        `Summary: ${s.parity_report?.summary ?? s.validation_feedback ?? ""}`
      ],
    };
  }
  if (evt.event === "node" && evt.node === "wrapper") {
    const s = (evt.data as any)?.state ?? {};
    return {
      color: C.green,
      title: "WRAPPER",
      lines: [
        `Status: FastAPI service generated`,
        s.wrapped_service_source ? `Output: ${s.wrapped_service_source.length} bytes written` : `Output: Service file saved`,
      ],
    };
  }
  if (evt.event === "migration_completed") {
    return {
      color: C.green,
      title: "SUCCESS",
      lines: [`Workflow completed without errors.`],
    };
  }
  if (evt.event === "migration_failed") {
    const d = evt.data as Record<string, unknown>;
    return {
      color: C.red,
      title: "MIGRATION_FAILED",
      lines: [`${d.error ?? "Validation failed"}`],
    };
  }
  if (evt.event === "error") {
    return {
      color: C.red,
      title: "FATAL_ERROR",
      lines: [`${(evt.data as any)?.error ?? "Unknown execution error"}`],
    };
  }
  if (evt.event === "stream_end") {
    return {
      color: C.dim,
      title: "SYS",
      lines: [`Stream closed.`],
    };
  }
  return {
    color: C.dim,
    title: "RAW",
    lines: [`${JSON.stringify(evt.data).slice(0, 80)}`],
  };
}

export function CliApp() {
  const { state, startMigration } = useMigration();
  const [input, setInput] = useState("");
  const [uploadedFile, setUploadedFile] = useState<{ name: string; content: string } | null>(null);

  // History now just holds raw elements to render sequentially
  const [history, setHistory] = useState<React.ReactNode[]>([]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Auto-scroll
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [state.events, history, input]);

  // Listen for menu-triggered clear
  useEffect(() => {
    const handler = () => setHistory([]);
    window.addEventListener('flux:clear-terminal', handler);
    return () => window.removeEventListener('flux:clear-terminal', handler);
  }, []);

  const handleFileChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const content = ev.target?.result as string;
      setUploadedFile({ name: file.name, content });
      setHistory(h => [...h, (
        <div key={h.length} className="py-1 pl-4" style={{ color: C.green }}>
          Loaded: {file.name} ({(content.length / 1024).toFixed(1)} KB) — type <span style={{ color: C.cyan }}>migrate &lt;method&gt;</span> to run
        </div>
      )]);
    };
    reader.readAsText(file);
    // reset so the same file can be re-selected
    e.target.value = "";
  }, []);

  // Handle clicking anywhere to focus input
  const handleWrapperClick = () => {
    const selection = window.getSelection();
    if (!selection || selection.toString().length === 0) {
      inputRef.current?.focus();
    }
  };

  const Prompt = () => (
    <div className="flex items-center gap-2 shrink-0 select-none mr-2">
      <span style={{ color: C.green }} className="font-semibold">flux</span>
      <span style={{ color: C.dim }}>in</span>
      <span style={{ color: C.blue }} className="font-semibold">~/sandbox</span>
      <span style={{ color: C.dim }}>❯</span>
    </div>
  );

  const handleSubmit = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      const cmd = input.trim();
      if (!cmd) {
        setHistory(h => [...h, <div key={h.length} className="flex mt-1"><Prompt /></div>]);
        return;
      }
      setInput("");

      const currentCmdNode = (
        <div key={history.length} className="flex mt-2 mb-1">
          <Prompt />
          <span style={{ color: C.text }} className="font-medium">{cmd}</span>
        </div>
      );

      const parts = cmd.split(/\s+/);
      const base = parts[0];

      if (base === "clear" || base === "clr") {
        setHistory([]);
        return;
      }

      let responseNode: React.ReactNode = null;

      if (base === "help") {
        responseNode = (
          <div key={history.length + "_res"} className="py-2 pl-4" style={{ color: C.text }}>
            <div className="font-semibold mb-2" style={{ color: C.cyan }}>Flux CLI (v1.0.0)</div>
            <div className="grid grid-cols-[180px_1fr] gap-x-3 gap-y-1">
              <span style={{ color: C.blue }}>migrate &lt;method&gt;</span>
              <span style={{ color: C.dim }}>Migrate uploaded file's method (use upload button ↑)</span>
              <span style={{ color: C.blue }}>migrate &lt;file&gt; &lt;method&gt;</span>
              <span style={{ color: C.dim }}>Migrate by server-side file path (local dev only)</span>
              <span style={{ color: C.blue }}>migrate &lt;file&gt; &lt;method&gt; --csv &lt;path&gt;</span>
              <span style={{ color: C.dim }}>Use OpenRewrite CallGraph.csv for high-accuracy AST</span>
              <span style={{ color: C.blue }}>clear / clr</span>
              <span style={{ color: C.dim }}>Clear terminal output</span>
              <span style={{ color: C.blue }}>help</span>
              <span style={{ color: C.dim }}>Show this help message</span>
            </div>
            <div className="mt-3 text-[11px]" style={{ color: C.dim }}>
              Upload any .java file with the button above, then: migrate getGrandTotal
            </div>
          </div>
        );
      } else if ((base === "flux" && parts[1] === "migrate") || base === "migrate") {
        const offset = base === "migrate" ? 1 : 2;
        // If only one non-flag token after "migrate", treat it as the method (use uploaded file)
        const hasUpload = !!uploadedFile;
        const firstArg = parts[offset];
        const secondArg = parts[offset + 1];

        let file: string;
        let method: string;
        let restOffset: number;

        if (!firstArg) {
          // bare "migrate" with no args
          if (hasUpload) {
            file = uploadedFile!.name;
            method = "getGrandTotal";
            restOffset = offset;
          } else {
            file = "ofbiz-framework/applications/order/src/main/java/org/apache/ofbiz/order/shoppingcart/ShoppingCart.java";
            method = "getGrandTotal";
            restOffset = offset;
          }
        } else if (!secondArg || secondArg.startsWith("--")) {
          // single token — it's the method; use uploaded file
          if (hasUpload) {
            file = uploadedFile!.name;
            method = firstArg;
            restOffset = offset + 1;
          } else {
            // no file uploaded and no path given
            responseNode = (
              <div key={history.length + "_res"} className="py-1" style={{ color: C.red }}>
                No file uploaded. Use the upload button to load a .java file first, or provide a path: migrate &lt;file&gt; &lt;method&gt;
              </div>
            );
            setHistory(h => {
              const next = [...h, currentCmdNode];
              if (responseNode) next.push(responseNode);
              return next;
            });
            return;
          }
        } else {
          // two tokens — file path + method (original behaviour)
          file = firstArg;
          method = secondArg;
          restOffset = offset + 2;
        }

        const rest = parts.slice(restOffset);
        let csvPath: string | undefined;
        for (let i = 0; i < rest.length; i++) {
          if (rest[i] === "--csv" && rest[i + 1]) {
            csvPath = rest[i + 1];
            i++;
          }
        }

        const opts = {
          ...(csvPath ? { callGraphCsvPath: csvPath } : {}),
          ...(uploadedFile && file === uploadedFile.name
            ? { fileContent: uploadedFile.content, fileName: uploadedFile.name }
            : {}),
        };
        startMigration(file, method, Object.keys(opts).length ? opts : undefined);
      } else {
        responseNode = (
          <div key={history.length + "_res"} className="py-1" style={{ color: C.red }}>
            zsh: command not found: {base}
          </div>
        );
      }

      setHistory(h => {
        const next = [...h, currentCmdNode];
        if (responseNode) next.push(responseNode);
        return next;
      });
    },
    [input, startMigration, history, uploadedFile]
  );

  return (
    <div
      className="flex flex-col h-full w-full select-text cursor-text overflow-hidden"
      style={{ 
        background: "rgba(10, 10, 10, 0.7)", 
        backdropFilter: "blur(24px)",
        WebkitBackdropFilter: "blur(24px)",
        color: C.text,
        fontFamily: '"SF Mono", SFMono-Regular, ui-monospace, Menlo, Monaco, Consolas, monospace',
        fontSize: "13px",
        lineHeight: "1.6",
      }}
      onClick={handleWrapperClick}
    >
      <div ref={scrollRef} className="flex-1 overflow-auto px-5 py-4">
        
        {/* Banner - ALWAYS VISIBLE AT TOP */}
        <div className="mb-6">
          <div className="text-[10px] leading-tight select-none tracking-tight">
            {[
              "███████╗██╗     ██╗   ██╗██╗  ██╗",
              "██╔════╝██║     ██║   ██║╚██╗██╔╝",
              "█████╗  ██║     ██║   ██║ ╚███╔╝ ",
              "██╔══╝  ██║     ██║   ██║ ██╔██╗ ",
              "██║     ███████╗╚██████╔╝██╔╝ ██╗",
              "╚═╝     ╚══════╝ ╚═════╝ ╚═╝  ╚═╝",
            ].map((line, i) => {
              const colors = ["#00E5FF", "#18D5FF", "#30C5FF", "#48B5FF", "#60A5FF", "#7895FF"];
              return (
                <div key={i} className="whitespace-pre font-bold" style={{ color: colors[i] }}>
                  {line}
                </div>
              );
            })}
          </div>
          <div className="mt-4" style={{ color: C.dim }}>
            Welcome to Flux. Type <span style={{ color: C.cyan }} className="font-semibold">help</span> to view commands.
          </div>
        </div>

        {/* History stream */}
        <div className="flex flex-col">
          {history}
        </div>

        {/* Live Pipeline Events */}
        {state.events.length > 0 && (
          <div className="mt-4 flex flex-col gap-3">
            {state.events.map((evt) => {
              const { color, title, lines } = formatEvent(evt);
              const ts = new Date(evt.timestamp).toLocaleTimeString("en-US", { hour12: false });
              return (
                <div key={evt.id} className="flex gap-4">
                  <div className="w-[70px] shrink-0 text-right pt-0.5" style={{ color: C.dim, fontSize: "11px" }}>
                    {ts}
                  </div>
                  <div className="flex-1">
                    <div className="font-bold flex items-center gap-2 mb-1" style={{ color }}>
                      <div className="w-1.5 h-1.5 rounded-full" style={{ background: color }} />
                      {title}
                    </div>
                    <div className="pl-3 border-l-2" style={{ borderColor: color + "40" }}>
                      {lines.map((line, li) => (
                        <div key={li} className="whitespace-pre-wrap font-medium" style={{ color: C.text }}>
                          {line}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Active Inline Prompt Line */}
        <div className="flex items-center mt-4 mb-2 gap-2">
          {/* Hidden file input */}
          <input
            ref={fileInputRef}
            type="file"
            accept=".java,.groovy"
            className="hidden"
            onChange={handleFileChange}
          />

          {state.status === "running" ? (
            <div className="flex items-center gap-3 flex-1">
              <div className="w-4 h-4 border-2 border-t-transparent rounded-full animate-spin" style={{ borderColor: C.blue, borderTopColor: "transparent" }} />
              <span style={{ color: C.blue }} className="font-medium">Waiting for {state.currentNode ?? "..."}</span>
            </div>
          ) : (
            <div className="flex items-center w-full gap-2">
              {/* Upload button */}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                title={uploadedFile ? `Loaded: ${uploadedFile.name}` : "Upload a .java file"}
                className="shrink-0 flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-medium transition-colors"
                style={{
                  background: uploadedFile ? "rgba(0,230,118,0.12)" : "rgba(255,255,255,0.06)",
                  color: uploadedFile ? C.green : C.dim,
                  border: `1px solid ${uploadedFile ? C.green + "40" : "rgba(255,255,255,0.1)"}`,
                }}
              >
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                  <polyline points="17 8 12 3 7 8"/>
                  <line x1="12" y1="3" x2="12" y2="15"/>
                </svg>
                {uploadedFile ? uploadedFile.name : "upload .java"}
              </button>

              <Prompt />
              <form onSubmit={handleSubmit} className="flex-1">
                <input
                  ref={inputRef}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  className="w-full bg-transparent outline-none border-none p-0 m-0 font-medium"
                  style={{ color: C.text }}
                  autoFocus
                  spellCheck={false}
                  autoComplete="off"
                />
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
