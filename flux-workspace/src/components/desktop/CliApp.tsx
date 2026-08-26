"use client";

import React, { useState, useRef, useEffect, useCallback } from "react";
import { useMigration, type MigrationEvent } from "@/lib/migration";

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

function formatEvent(evt: MigrationEvent): { color: string; title: string; lines: string[] } {
  if (evt.event === "migration_started") {
    const d = evt.data as Record<string, string>;
    return {
      color: C.green,
      title: "MIGRATION_INIT",
      lines: [
        `ID:     ${d.migration_id}`,
        `File:   ${d.file_path}`,
        `Method: ${d.target_method}`,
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
            `Fix:    Run "docker-compose up -d" or pass neo4j_bypass=true`,
            s.validation_feedback ? `Detail: ${s.validation_feedback}` : "",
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
        `Edges:  ${ctx?.edges?.length ?? 0} mapped dependencies`,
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
        `Test Cases: ${s.test_cases?.length ?? 0} golden constraints generated`,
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
        `Output:  Synthesized ${(s.pure_function_source ?? s.generated_python ?? "").length} bytes of ${String(s.target_lang ?? "output").toUpperCase()}`,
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
        `Summary: ${s.parity_report?.summary ?? s.validation_feedback ?? ""}`,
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
        s.wrapped_service_source
          ? `Output: ${s.wrapped_service_source.length} bytes written`
          : `Output: Service file saved`,
      ],
    };
  }
  if (evt.event === "migration_completed") {
    return { color: C.green, title: "SUCCESS", lines: [`Migration passed all validation tiers. Type bundle to download generated files.`] };
  }
  if (evt.event === "migration_failed") {
    const d = evt.data as Record<string, unknown>;
    const raw = String(d.error ?? "Validation failed");
    // Make common failure messages human-readable
    const friendly = raw
      .replace(/T1 Formula Completeness FAIL — Missing required fields in response: /, "Output is missing required field(s): ")
      .replace(/Candidate source failed to execute: /, "Generated code has a syntax/runtime error: ")
      .replace(/Method '(.+)' not found in graph '.+'/, "Method '$1' is not in the active graph. Run methods to see what's available.")
      .replace(/0\/1 tiers passed\s*\(baseline: provisional\)/, "Output didn't match expected values. Retrying with updated logic…");
    return { color: C.red, title: "MIGRATION_FAILED", lines: [friendly] };
  }
  if (evt.event === "error") {
    const raw = String((evt.data as any)?.error ?? "Unknown error");
    const friendly = raw
      .replace(/Neo4j is unreachable.*/, "Cannot reach Neo4j. Check your connection and restart the engine.")
      .replace(/No API key (configured|provided).*/, "No API key set. Type settings to configure your provider and key.")
      .replace(/Method '(.+)' not found in .+\. Run `methods`.*/, "Method '$1' not found. Type methods to see available methods.");
    return {
      color: C.red,
      title: "ERROR",
      lines: [friendly],
    };
  }
  if (evt.event === "stream_end") {
    return { color: C.dim, title: "SYS", lines: [`Stream closed.`] };
  }
  return { color: C.dim, title: "RAW", lines: [`${JSON.stringify(evt.data).slice(0, 80)}`] };
}

const PROVIDER_MODELS: Record<string, string[]> = {
  groq: [
    "openai/gpt-oss-120b",
    "qwen/qwen3.6-27b",
    "groq/compound",
    "meta-llama/llama-4-maverick-17b-128e-instruct",
    "meta-llama/llama-4-scout-17b-16e-instruct",
    "openai/gpt-oss-20b",
    "groq/compound-mini",
    "llama-3.3-70b-versatile",
    "llama3-70b-8192",
    "llama-3.1-8b-instant",
  ],
  anthropic: [
    "claude-sonnet-4-5",
    "claude-3-5-sonnet-20241022",
    "claude-3-5-haiku-20241022",
    "claude-3-opus-20240229",
  ],
  openai: [
    "gpt-4o",
    "gpt-4o-mini",
    "gpt-4-turbo",
    "gpt-3.5-turbo",
  ],
  mistral: [
    "mistral-large-latest",
    "mistral-medium",
    "mistral-small",
    "open-mixtral-8x22b",
  ],
  deepseek: [
    "deepseek-chat",
    "deepseek-coder",
    "deepseek-reasoner",
  ],
};

const PROVIDER_KEY_HINTS: Record<string, string> = {
  groq: "gsk_...",
  anthropic: "sk-ant-...",
  openai: "sk-...",
  mistral: "your Mistral API key",
  deepseek: "sk-...",
};

const PROVIDER_KEY_URLS: Record<string, string> = {
  groq: "console.groq.com",
  anthropic: "console.anthropic.com",
  openai: "platform.openai.com/api-keys",
  mistral: "console.mistral.ai",
  deepseek: "platform.deepseek.com",
};

interface MigrationRecord {
  id: string;
  method: string;
  file: string;
  timestamp: string;
  status: "completed" | "failed";
}

export function CliApp() {
  const { state, startMigration, clearEvents } = useMigration();
  const [input, setInput] = useState("");
  const [uploadedFile, setUploadedFile] = useState<{ name: string; content: string } | null>(null);
  const [history, setHistory] = useState<React.ReactNode[]>([]);
  const [cmdHistory, setCmdHistory] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState(-1);

  const [batchQueue, setBatchQueue] = useState<string[]>([]);
  const [migrationLog, setMigrationLog] = useState<MigrationRecord[]>(() => {
    try {
      return JSON.parse(localStorage.getItem("flux_migration_history") || "[]");
    } catch { return []; }
  });

  const batchTotalRef = React.useRef(0);
  const batchDoneRef  = React.useRef(0);

  // Combined effect: save history + advance batch queue on each migration finish
  const prevStatusRef = React.useRef(state.status);
  useEffect(() => {
    const prev = prevStatusRef.current;
    prevStatusRef.current = state.status;
    if ((state.status === "completed" || state.status === "failed") && prev === "running") {
      // Save to migration log
      if (state.migrationId && state.targetMethod) {
        const rec: MigrationRecord = {
          id: state.migrationId,
          method: state.targetMethod,
          file: state.filePath ? state.filePath.split(/[\\/]/).pop()! : "graph",
          timestamp: new Date().toISOString(),
          status: state.status,
        };
        setMigrationLog((prev) => {
          const next = [rec, ...prev].slice(0, 50);
          try { localStorage.setItem("flux_migration_history", JSON.stringify(next)); } catch {}
          return next;
        });
      }

      // Show download hint when a migration completes and no more in queue
      if (state.status === "completed" && state.migrationId) {
        const mid = state.migrationId;
        setBatchQueue((q) => {
          if (q.length === 0) {
            // Single migration OR last in batch — show bundle prompt
            setHistory((h) => [
              ...h,
              <div key={`dl-${mid}`} className="mt-2 pl-2 py-1.5 rounded text-[12px]" style={{ background: "rgba(0,229,255,0.05)", border: "1px solid rgba(0,229,255,0.15)" }}>
                <span style={{ color: C.green }}>✓ Done.</span>{" "}
                <span style={{ color: C.dim }}>Type </span>
                <span style={{ color: C.cyan }}>bundle</span>
                <span style={{ color: C.dim }}> to download all generated files as a zip.</span>
              </div>,
            ]);
          }
          return q;
        });
      }

      // Advance batch queue
      setBatchQueue((q) => {
        if (!q.length) return q;
        const [next, ...rest] = q;
        batchDoneRef.current += 1;
        const done  = batchDoneRef.current;
        const total = batchTotalRef.current;
        const prevMethod = state.targetMethod ?? "?";
        const icon = state.status === "completed" ? "✓" : "✗";
        if (rest.length === 0) {
          // Last method — batch complete
          setHistory((h) => [
            ...h,
            <div key={`bp-${done}`} className="pl-2 text-[12px] font-mono" style={{ color: C.dim }}>
              [{done}/{total}]{" "}
              <span style={{ color: state.status === "completed" ? C.green : C.red }}>{icon}</span>{" "}
              {prevMethod}
            </div>,
            <div key={`batch-done`} className="mt-2 pl-2 py-1.5 rounded text-[12px]" style={{ background: "rgba(0,229,255,0.05)", border: "1px solid rgba(0,229,255,0.15)" }}>
              <span style={{ color: C.green }}>Batch complete — {total} methods processed.</span>{" "}
              <span style={{ color: C.dim }}>Type </span>
              <span style={{ color: C.cyan }}>bundle</span>
              <span style={{ color: C.dim }}> to download all generated files as a zip.</span>
            </div>,
          ]);
          batchTotalRef.current = 0;
          batchDoneRef.current  = 0;
          return rest;
        }
        setHistory((h) => [
          ...h,
          <div key={`bp-${done}`} className="pl-2 text-[12px] font-mono" style={{ color: C.dim }}>
            [{done}/{total}]{" "}
            <span style={{ color: state.status === "completed" ? C.green : C.red }}>{icon}</span>{" "}
            {prevMethod} → starting <span style={{ color: C.cyan }}>{next}</span>…
          </div>,
        ]);
        const key      = llmKeyRef.current.trim() || undefined;
        const model    = llmModelRef.current.trim() || undefined;
        const lang     = llmLangRef.current || "python";
        const provider = llmProviderRef.current || "groq";
        const graph    = graphRef.current;
        startMigration("", next, {
          ...(key   ? { groqApiKey: key }   : {}),
          ...(model ? { llmModel: model }   : {}),
          llmProvider: provider,
          ...(graph ? { graphId: graph.graphId } : {}),
          targetLang: lang,
        });
        return rest;
      });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.status]);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [llmProvider, setLlmProvider] = useState("groq");
  const [llmKey, setLlmKey] = useState("");
  const [llmModel, setLlmModel] = useState("");
  const [llmTargetLang, setLlmTargetLang] = useState("python");
  const [showKey, setShowKey] = useState(false);

  const _keyForProvider = (p: string) => `flux_api_key_${p}`;

  useEffect(() => {
    try {
      const savedProvider = localStorage.getItem("flux_llm_provider") || "groq";
      setLlmProvider(savedProvider);
      setLlmKey(localStorage.getItem(_keyForProvider(savedProvider)) || "");
      setLlmModel(localStorage.getItem("flux_llm_model") || "");
      setLlmTargetLang(localStorage.getItem("flux_target_lang") || "python");
    } catch {}
  }, []);

  // When provider changes in settings UI, load that provider's stored key
  const handleProviderChange = useCallback((p: typeof llmProvider) => {
    setLlmProvider(p);
    setLlmModel("");
    try {
      setLlmKey(localStorage.getItem(_keyForProvider(p)) || "");
    } catch {}
  }, []);

  const saveSettings = useCallback(() => {
    try {
      const prevProvider = localStorage.getItem("flux_llm_provider") || "groq";
      const providerChanged = prevProvider !== llmProvider;
      localStorage.setItem("flux_llm_provider", llmProvider);
      // Store key per-provider so switching providers never overwrites another provider's key
      if (llmKey.trim()) localStorage.setItem(_keyForProvider(llmProvider), llmKey.trim());
      else localStorage.removeItem(_keyForProvider(llmProvider));
      if (providerChanged || !llmModel.trim()) localStorage.removeItem("flux_llm_model");
      else localStorage.setItem("flux_llm_model", llmModel.trim());
      localStorage.setItem("flux_target_lang", llmTargetLang);
    } catch {}
    window.dispatchEvent(new CustomEvent('flux:settings-saved'));
    setSettingsOpen(false);
    setHistory((h) => [
      ...h,
      <div key={`ss-${h.length}`} className="py-1 pl-2" style={{ color: C.green }}>
        Settings saved.{" "}
        {llmKey.trim()
          ? <span style={{ color: C.dim }}>Provider: {llmProvider}.</span>
          : <span style={{ color: C.red }}>No API key set — add one in settings.</span>}
        {" "}<span style={{ color: C.dim }}>Target: {llmTargetLang}.</span>
      </div>,
    ]);
  }, [llmKey, llmModel, llmTargetLang, llmProvider]);

  const [ingestedGraph, setIngestedGraph] = useState<{ graphId: string; fileCount: number; methodCount: number } | null>(() => {
    try {
      const raw = localStorage.getItem("flux:ingestedGraph");
      return raw ? JSON.parse(raw) : null;
    } catch { return null; }
  });
  const [ingesting, setIngesting] = useState(false);

  // Persist graph across sessions — no re-ingest needed after refresh
  useEffect(() => {
    try {
      if (ingestedGraph) {
        localStorage.setItem("flux:ingestedGraph", JSON.stringify(ingestedGraph));
      } else {
        localStorage.removeItem("flux:ingestedGraph");
      }
    } catch { /* storage unavailable */ }
  }, [ingestedGraph]);

  // Refs so status effect always reads latest values without stale closures
  const llmProviderRef = React.useRef(llmProvider);
  const llmKeyRef   = React.useRef(llmKey);
  const llmModelRef = React.useRef(llmModel);
  const llmLangRef  = React.useRef(llmTargetLang);
  const graphRef    = React.useRef(ingestedGraph);
  llmProviderRef.current = llmProvider;
  llmKeyRef.current  = llmKey;
  llmModelRef.current = llmModel;
  llmLangRef.current  = llmTargetLang;
  graphRef.current    = ingestedGraph;

  // Validate restored graph still exists on server (server restart may wipe Neo4j)
  useEffect(() => {
    if (!ingestedGraph) return;
    const apiBase = process.env.NEXT_PUBLIC_API_BASE || "http://localhost:8000";
    fetch(`${apiBase}/api/graph/${ingestedGraph.graphId}/methods`)
      .then((r) => { if (!r.ok) throw new Error("gone"); return r.json(); })
      .catch(() => setIngestedGraph(null));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dirInputRef = useRef<HTMLInputElement>(null);

  // webkitdirectory is non-standard — set via ref
  useEffect(() => {
    if (dirInputRef.current) {
      dirInputRef.current.setAttribute("webkitdirectory", "");
      dirInputRef.current.setAttribute("multiple", "");
    }
  }, []);

  // Wake up Render free-tier instance on mount (avoids cold-start CORS on first ingest/migrate)
  useEffect(() => {
    const apiBase = process.env.NEXT_PUBLIC_API_BASE || "http://localhost:8000";
    fetch(`${apiBase}/api/health`).catch(() => {});
  }, []);

  // Allow menubar "No Key" indicator to open settings
  useEffect(() => {
    const handler = () => setSettingsOpen(true);
    window.addEventListener('flux:open-settings', handler);
    return () => window.removeEventListener('flux:open-settings', handler);
  }, []);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [state.events, history]);

  useEffect(() => {
    const handler = () => { setHistory([]); clearEvents(); };
    window.addEventListener("flux:clear-terminal", handler);
    return () => window.removeEventListener("flux:clear-terminal", handler);
  }, []);

  const handleFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (ev) => {
        const content = ev.target?.result as string;
        setUploadedFile({ name: file.name, content });
        setHistory((h) => [
          ...h,
          <div key={`load-${h.length}`} className="mt-1" style={{ color: C.green }}>
            [✓] Loaded: <span className="font-semibold">{file.name}</span>{" "}
            <span style={{ color: C.dim }}>({(content.length / 1024).toFixed(1)} KB)</span>
            <div style={{ color: C.dim }} className="text-[11px] mt-0.5">
              Run: migrate &lt;methodName&gt;
            </div>
          </div>,
        ]);
      };
      reader.readAsText(file);
      e.target.value = "";
    },
    []
  );

  const handleDirChange = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = Array.from(e.target.files || []).filter(
        (f) => f.name.endsWith(".java") || f.name.endsWith(".groovy")
      );
      e.target.value = "";
      if (!files.length) {
        setHistory((h) => [...h, <div key={`dir-empty-${h.length}`} style={{ color: C.red }}>No .java or .groovy files found in selected directory.</div>]);
        return;
      }

      setIngesting(true);
      setHistory((h) => [...h,
        <div key={`dir-start-${h.length}`} style={{ color: C.dim }}>
          Indexing {files.length} file{files.length !== 1 ? "s" : ""} into Neo4j graph...
        </div>
      ]);

      // Read all files as text — skip files that fail to load
      const fileData: { name: string; content: string }[] = (await Promise.all(
        files.map((f) => new Promise<{ name: string; content: string } | null>((resolve) => {
          const r = new FileReader();
          r.onload = (ev) => resolve({ name: f.name, content: ev.target?.result as string || "" });
          r.onerror = () => {
            console.warn(`FileReader error for ${f.name}:`, r.error);
            resolve(null);
          };
          r.readAsText(f);
        }))
      )).filter((x): x is { name: string; content: string } => x !== null);

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 120_000);
      try {
        const apiBase = process.env.NEXT_PUBLIC_API_BASE || "http://localhost:8000";
        const joined = fileData.map((f) => f.content).join("\n");
        const framework = joined.includes("org.apache.ofbiz")
          ? "ofbiz"
          : joined.includes("org.springframework")
            ? "spring_boot"
            : (joined.includes("javax.swing") || joined.includes("java.awt"))
              ? "swing_java"
              : "ofbiz";
        const resp = await fetch(`${apiBase}/api/ingest/directory`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ files: fileData, framework }),
          signal: controller.signal,
        });
        clearTimeout(timeoutId);
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const result = await resp.json();
        setIngestedGraph({ graphId: result.graph_id, fileCount: result.files_ingested, methodCount: result.methods_indexed });
        const skipped = result.files_skipped ?? 0;
        setHistory((h) => [...h,
          <div key={`dir-ok-${h.length}`} style={{ color: C.green }}>
            [✓] Graph built ({framework}): <span className="font-semibold">{result.files_ingested}</span> file{result.files_ingested !== 1 ? "s" : ""},{" "}
            <span className="font-semibold">{result.methods_indexed}</span> migratable method{result.methods_indexed !== 1 ? "s" : ""} indexed
            {skipped > 0 && (
              <span style={{ color: C.dim }}> ({skipped} file{skipped !== 1 ? "s" : ""} had only void/entry-point methods — skipped)</span>
            )}
            <div style={{ color: C.dim }} className="text-[11px] mt-0.5">
              graph_id: {result.graph_id} — run: <span style={{ color: C.cyan }}>methods</span> to list, then{" "}
              <span style={{ color: C.cyan }}>migrate &lt;methodName&gt;</span>
            </div>
          </div>
        ]);
      } catch (err: any) {
        clearTimeout(timeoutId);
        const isTimeout = err?.name === "AbortError";
        const msg = isTimeout
          ? "Ingest timed out — server may be cold-starting. Wait 1-2 minutes and run `ingest` again."
          : `Ingest failed: ${err?.message ?? String(err)}`;
        setHistory((h) => [...h,
          <div key={`dir-err-${h.length}`} style={{ color: C.red }}>{msg}</div>
        ]);
      } finally {
        setIngesting(false);
      }
    },
    []
  );

  const handleWrapperClick = () => {
    const sel = window.getSelection();
    if (!sel || sel.toString().length === 0) inputRef.current?.focus();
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
        setHistory((h) => [...h, <div key={`empty-${Date.now()}`} className="flex mt-1"><Prompt /></div>]);
        return;
      }
      // Clear stale pipeline events before any new command so they don't
      // stay visible below the new command output (events render after history in the DOM).
      if (state.status !== "running" && state.status !== "connecting") {
        clearEvents();
      }
      setInput("");
      setCmdHistory((h) => [cmd, ...h]);
      setHistoryIdx(-1);

      const currentCmdNode = (
        <div key={`cmd-${Date.now()}`} className="flex mt-2 mb-1">
          <Prompt />
          <span style={{ color: C.text }} className="font-medium">{cmd}</span>
        </div>
      );

      const parts = cmd.split(/\s+/);
      const base = parts[0].toLowerCase();

      // ── clear ──
      if (base === "clear" || base === "clr") {
        setHistory([]);
        clearEvents();
        return;
      }

      let responseNode: React.ReactNode = null;

      // ── help ──
      if (base === "help") {
        responseNode = (
          <div key="help" className="py-2 pl-2" style={{ color: C.text }}>
            <div className="font-bold mb-3" style={{ color: C.cyan }}>
              Flux CLI — Legacy Java → Python migration engine
            </div>

            <div className="mb-2" style={{ color: C.dim, fontSize: "11px" }}>FILE COMMANDS</div>
            <div className="grid grid-cols-[220px_1fr] gap-x-4 gap-y-1 pl-2 mb-4">
              <span style={{ color: C.blue }}>upload</span>
              <span style={{ color: C.dim }}>Open file picker to load a single .java file</span>
              <span style={{ color: C.blue }}>load</span>
              <span style={{ color: C.dim }}>Alias for upload</span>
              <span style={{ color: C.blue }}>ingest</span>
              <span style={{ color: C.dim }}>Pick a directory — indexes all .java files into Neo4j graph</span>
              <span style={{ color: C.blue }}>methods</span>
              <span style={{ color: C.dim }}>List all method names in the active graph</span>
              <span style={{ color: C.blue }}>status</span>
              <span style={{ color: C.dim }}>Show loaded file and active graph</span>
              <span style={{ color: C.blue }}>eject</span>
              <span style={{ color: C.dim }}>Unload file and clear graph</span>
            </div>

            <div className="mb-2" style={{ color: C.dim, fontSize: "11px" }}>MIGRATION COMMANDS</div>
            <div className="grid grid-cols-[220px_1fr] gap-x-4 gap-y-1 pl-2 mb-4">
              <span style={{ color: C.blue }}>migrate &lt;method&gt;</span>
              <span style={{ color: C.dim }}>Migrate a method (from file or active graph)</span>
              <span style={{ color: C.blue }}>migrate all</span>
              <span style={{ color: C.dim }}>Batch-migrate every method in the active graph</span>
              <span style={{ color: C.blue }}>migrate &lt;method&gt; --lang go</span>
              <span style={{ color: C.dim }}>Override target language (python | go | typescript)</span>
              <span style={{ color: C.blue }}>migrate &lt;method&gt; --csv &lt;path&gt;</span>
              <span style={{ color: C.dim }}>Use OpenRewrite CallGraph.csv for high-accuracy AST</span>
              <span style={{ color: C.blue }}>bundle</span>
              <span style={{ color: C.dim }}>Download a zip of all completed migration files</span>
            </div>

            <div className="mb-2" style={{ color: C.dim, fontSize: "11px" }}>GENERAL</div>
            <div className="grid grid-cols-[220px_1fr] gap-x-4 gap-y-1 pl-2">
              <span style={{ color: C.blue }}>fetch &lt;github-url&gt;</span>
              <span style={{ color: C.dim }}>Fetch a Java file from GitHub (blob or raw URL)</span>
              <span style={{ color: C.blue }}>settings</span>
              <span style={{ color: C.dim }}>Set provider, API key, model, and target language</span>
              <span style={{ color: C.blue }}>history</span>
              <span style={{ color: C.dim }}>Show past migrations (persisted in browser)</span>
              <span style={{ color: C.blue }}>clear</span>
              <span style={{ color: C.dim }}>Clear terminal output</span>
              <span style={{ color: C.blue }}>help</span>
              <span style={{ color: C.dim }}>Show this message</span>
            </div>

            <div
              className="mt-4 pt-3 text-[11px] leading-relaxed"
              style={{ color: C.dim, borderTop: `1px solid rgba(255,255,255,0.08)` }}
            >
              Quick start: <span style={{ color: C.cyan }}>ingest</span> → pick directory →{" "}
              <span style={{ color: C.cyan }}>migrate &lt;methodName&gt;</span>{" "}
              or <span style={{ color: C.cyan }}>migrate all</span>
            </div>
          </div>
        );

      // ── upload / load ──
      } else if (base === "upload" || base === "load") {
        fileInputRef.current?.click();
        setHistory((h) => [...h, currentCmdNode]);
        return;

      // ── ingest (directory) ──
      } else if (base === "ingest") {
        dirInputRef.current?.click();
        setHistory((h) => [...h, currentCmdNode]);
        return;

      // ── status ──
      } else if (base === "status") {
        responseNode = (
          <div key="status" className="py-1 pl-2 flex flex-col gap-1">
            {uploadedFile ? (
              <div style={{ color: C.text }}>
                <span style={{ color: C.green }}>●</span>{" "}
                <span className="font-semibold">{uploadedFile.name}</span>{" "}
                <span style={{ color: C.dim }}>({(uploadedFile.content.length / 1024).toFixed(1)} KB) — ready to migrate</span>
              </div>
            ) : (
              <div style={{ color: C.dim }}>No file loaded. Run <span style={{ color: C.cyan }}>upload</span>.</div>
            )}
            {ingestedGraph ? (
              <div style={{ color: C.cyan }}>
                <span style={{ color: C.green }}>◆</span>{" "}
                Graph active: <span className="font-semibold">{ingestedGraph.fileCount} files</span>,{" "}
                <span className="font-semibold">{ingestedGraph.methodCount} methods</span>{" "}
                <span style={{ color: C.dim }}>(graph_id: {ingestedGraph.graphId})</span>
              </div>
            ) : (
              <div style={{ color: C.dim }}>No graph. Run <span style={{ color: C.cyan }}>ingest</span> to index a directory.</div>
            )}
          </div>
        );

      // ── settings ──
      } else if (base === "settings" || base === "config") {
        setSettingsOpen(true);
        setHistory((h) => [...h, currentCmdNode]);
        return;

      // ── methods ──
      } else if (base === "methods") {
        if (!ingestedGraph) {
          responseNode = (
            <div key="methods-err" className="py-1 pl-2" style={{ color: C.red }}>
              No graph active. Run <span style={{ color: C.cyan }}>ingest</span> first.
            </div>
          );
        } else {
          const gid = ingestedGraph.graphId;
          setHistory((h) => [
            ...h,
            currentCmdNode,
            <div key="methods-loading" style={{ color: C.dim }}>
              Fetching methods from {gid}...
            </div>,
          ]);
          const apiBase = process.env.NEXT_PUBLIC_API_BASE || "http://localhost:8000";
          fetch(`${apiBase}/api/graph/${gid}/methods`)
            .then((r) => {
              if (!r.ok) throw new Error(`HTTP ${r.status}`);
              return r.json();
            })
            .then((data: { graph_id: string; methods: string[]; count: number }) => {
              setHistory((h) => [
                ...h,
                <div key="methods-list" className="py-1 pl-2">
                  <div style={{ color: C.cyan }} className="mb-1">
                    {data.count} method{data.count !== 1 ? "s" : ""} indexed in{" "}
                    <span className="font-semibold">{data.graph_id}</span>:
                  </div>
                  <div
                    className="grid gap-x-6 gap-y-0.5 text-[12px] pl-1"
                    style={{ gridTemplateColumns: "repeat(auto-fill, minmax(160px, 1fr))" }}
                  >
                    {data.methods.map((m) => (
                      <span key={m} style={{ color: C.green }}>· {m}</span>
                    ))}
                  </div>
                  <div className="mt-2 text-[11px]" style={{ color: C.dim }}>
                    These are migratable (non-void) methods. Run{" "}
                    <span style={{ color: C.cyan }}>migrate &lt;methodName&gt;</span> or{" "}
                    <span style={{ color: C.cyan }}>migrate all</span>.
                  </div>
                </div>,
              ]);
            })
            .catch((e: Error) =>
              setHistory((h) => [
                ...h,
                <div key="methods-fetcherr" style={{ color: C.red }}>
                  Failed to fetch methods: {e?.message ?? String(e)}
                </div>,
              ])
            );
          return;
        }

      // ── history ──
      } else if (base === "history") {
        if (migrationLog.length === 0) {
          responseNode = (
            <div key="hist-empty" className="py-1 pl-2" style={{ color: C.dim }}>
              No migration history found. Run <span style={{ color: C.cyan }}>migrate &lt;method&gt;</span> to start.
            </div>
          );
        } else {
          responseNode = (
            <div key="hist" className="py-1 pl-2">
              <div className="text-[11px] mb-2" style={{ color: C.dim }}>
                Last {migrationLog.length} migration{migrationLog.length !== 1 ? "s" : ""}:
              </div>
              {migrationLog.slice(0, 10).map((r) => (
                <div key={r.id} className="flex items-center gap-3 text-[12px] mb-1 font-mono">
                  <span style={{ color: r.status === "completed" ? C.green : C.red }}>
                    {r.status === "completed" ? "✓" : "✗"}
                  </span>
                  <span style={{ color: C.text }} className="font-semibold">{r.method}</span>
                  <span style={{ color: C.dim }}>{r.file}</span>
                  <span style={{ color: C.dim }} className="ml-auto text-[10px]">
                    {new Date(r.timestamp).toLocaleTimeString()}
                  </span>
                </div>
              ))}
            </div>
          );
        }

      // ── eject ──
      } else if (base === "eject") {
        const hadFile = !!uploadedFile;
        const hadGraph = !!ingestedGraph;
        setUploadedFile(null);
        setIngestedGraph(null);
        responseNode = (
          <div key="eject" className="py-1 pl-2" style={{ color: C.dim }}>
            {hadFile ? `Unloaded: ${uploadedFile!.name}. ` : ""}
            {hadGraph ? "Graph cleared." : ""}
            {!hadFile && !hadGraph ? "Nothing to eject." : ""}
          </div>
        );

      // ── migrate ──
      } else if ((base === "flux" && parts[1] === "migrate") || base === "migrate") {
        const offset = base === "migrate" ? 1 : 2;
        const firstArg = parts[offset];
        const secondArg = parts[offset + 1];

        let file: string;
        let method: string;
        let restOffset: number;

        if (!firstArg) {
          responseNode = (
            <div key="err" className="py-1 pl-2" style={{ color: C.red }}>
              Usage: <span style={{ color: C.cyan }}>migrate &lt;methodName&gt;</span>{" "}
              or <span style={{ color: C.cyan }}>migrate all</span> (runs every method in active graph)
            </div>
          );
          setHistory((h) => [...h, currentCmdNode, responseNode]);
          return;
        }

        // ── migrate all ──
        if (firstArg === "all") {
          if (!ingestedGraph) {
            responseNode = (
              <div key="err" className="py-1 pl-2" style={{ color: C.red }}>
                No graph active. Run <span style={{ color: C.cyan }}>ingest</span> first.
              </div>
            );
            setHistory((h) => [...h, currentCmdNode, responseNode]);
            return;
          }
          const gid = ingestedGraph.graphId;
          const apiBase = process.env.NEXT_PUBLIC_API_BASE || "http://localhost:8000";
          setHistory((h) => [...h, currentCmdNode,
            <div key="batch-start" style={{ color: C.dim }}>Fetching method list for batch run…</div>
          ]);
          fetch(`${apiBase}/api/graph/${gid}/methods`)
            .then((r) => r.json())
            .then((data: { methods: string[]; count: number }) => {
              if (!data.methods.length) {
                setHistory((h) => [...h, <div key="batch-empty" style={{ color: C.red }}>No methods in graph.</div>]);
                return;
              }
              const [first, ...rest] = data.methods;
              batchTotalRef.current = data.count;
              batchDoneRef.current  = 0;
              setBatchQueue(rest);
              const activeKey      = llmKeyRef.current.trim() || undefined;
              const activeModel    = llmModelRef.current.trim() || undefined;
              const activeLang     = llmLangRef.current || "python";
              const activeProvider = llmProviderRef.current || "groq";
              startMigration("", first, {
                ...(activeKey ? { groqApiKey: activeKey } : {}),
                ...(activeModel ? { llmModel: activeModel } : {}),
                llmProvider: activeProvider,
                graphId: gid,
                targetLang: activeLang,
              });
              setHistory((h) => [...h,
                <div key="batch-go" style={{ color: C.cyan }}>
                  Batch started: <span className="font-semibold">{data.count}</span> methods.
                  Results appear in <span style={{ color: C.cyan }}>history</span> as each completes.
                </div>
              ]);
            })
            .catch((e: Error) => {
              batchTotalRef.current = 0;
              batchDoneRef.current  = 0;
              setBatchQueue([]);
              setHistory((h) => [...h,
                <div key="batch-err" style={{ color: C.red }}>Batch failed: {e?.message}</div>
              ]);
            });
          return;
        }

        if (!secondArg || secondArg.startsWith("--")) {
          // single token → it's the method; use loaded file or active graph
          if (uploadedFile) {
            file = uploadedFile.name;
            method = firstArg;
            restOffset = offset + 1;
          } else if (ingestedGraph) {
            // Graph-only mode — server resolves source file from index
            file = "";
            method = firstArg;
            restOffset = offset + 1;
          } else {
            responseNode = (
              <div key="err" className="py-1 pl-2" style={{ color: C.red }}>
                No file or graph loaded.{" "}
                Run <span style={{ color: C.cyan }}>ingest</span> to index a directory, or{" "}
                <span style={{ color: C.cyan }}>upload</span> to load a single file.
              </div>
            );
            setHistory((h) => [...h, currentCmdNode, responseNode]);
            return;
          }
        } else {
          // two tokens → server-side filepath + method (local dev)
          file = firstArg;
          method = secondArg;
          restOffset = offset + 2;
        }

        const rest = parts.slice(restOffset);
        let csvPath: string | undefined;
        let langOverride: string | undefined;
        for (let i = 0; i < rest.length; i++) {
          if (rest[i] === "--csv" && rest[i + 1]) {
            csvPath = rest[i + 1];
            i++;
          } else if (rest[i] === "--lang" && rest[i + 1]) {
            langOverride = rest[i + 1];
            i++;
          }
        }

        const activeKey      = llmKey.trim() || undefined;
        const activeModel    = llmModel.trim() || undefined;
        const activeLang     = langOverride || llmTargetLang || "python";
        const activeProvider = llmProvider || "groq";
        const opts = {
          ...(csvPath ? { callGraphCsvPath: csvPath } : {}),
          ...(uploadedFile && file === uploadedFile.name
            ? { fileContent: uploadedFile.content, fileName: uploadedFile.name }
            : {}),
          ...(activeKey ? { groqApiKey: activeKey } : {}),
          ...(activeModel ? { llmModel: activeModel } : {}),
          llmProvider: activeProvider,
          ...(ingestedGraph ? { graphId: ingestedGraph.graphId } : {}),
          targetLang: activeLang,
        };
        startMigration(file, method, Object.keys(opts).length ? opts : undefined);

      // ── fetch <github-url> ──
      } else if (base === "fetch") {
        const rawUrl = parts[1];
        if (!rawUrl) {
          responseNode = (
            <div key="fetch-err" className="py-1 pl-2" style={{ color: C.red }}>
              Usage: <span style={{ color: C.cyan }}>fetch &lt;github-url&gt;</span>{" "}
              (GitHub blob URLs are converted to raw automatically)
            </div>
          );
        } else {
          // Convert GitHub blob URL → raw URL
          let resolvedUrl = rawUrl;
          if (rawUrl.includes("github.com") && rawUrl.includes("/blob/")) {
            resolvedUrl = rawUrl
              .replace("github.com", "raw.githubusercontent.com")
              .replace("/blob/", "/");
          }
          setHistory((h) => [...h, currentCmdNode,
            <div key="fetch-loading" style={{ color: C.dim }}>Fetching {resolvedUrl}…</div>
          ]);
          fetch(resolvedUrl)
            .then((r) => {
              if (!r.ok) throw new Error(`HTTP ${r.status}`);
              return r.text();
            })
            .then((content) => {
              const name = resolvedUrl.split("/").pop() || "file.java";
              setUploadedFile({ name, content });
              setHistory((h) => [...h,
                <div key="fetch-ok" className="py-1 pl-2" style={{ color: C.green }}>
                  [✓] Fetched: <span className="font-semibold">{name}</span>{" "}
                  <span style={{ color: C.dim }}>({(content.length / 1024).toFixed(1)} KB)</span>
                  <div style={{ color: C.dim }} className="text-[11px] mt-0.5">
                    Run: migrate &lt;methodName&gt;
                  </div>
                </div>,
              ]);
            })
            .catch((e: Error) => setHistory((h) => [...h,
              <div key="fetch-fetcherr" style={{ color: C.red }}>Fetch failed: {e?.message ?? String(e)}</div>
            ]));
          return;
        }

      // ── bundle ──
      } else if (base === "bundle") {
        const completed = migrationLog.filter((r) => r.status === "completed");
        if (!completed.length) {
          responseNode = (
            <div key="bundle-empty" className="py-1 pl-2" style={{ color: C.red }}>
              No completed migrations to bundle. Run migrations first.
            </div>
          );
        } else {
          const bundled = completed.slice(0, 20);
          const ids = bundled.map((r) => r.id).join(",");
          const apiBase = process.env.NEXT_PUBLIC_API_BASE || "http://localhost:8000";
          const bundleUrl = `${apiBase}/api/migrate/bundle?ids=${ids}`;
          responseNode = (
            <div key="bundle-ok" className="py-1 pl-2">
              <div style={{ color: C.cyan }} className="mb-1">
                Bundle ready — {bundled.length} migration{bundled.length !== 1 ? "s" : ""}
                {completed.length > 20 ? ` (first 20 of ${completed.length})` : ""}:
              </div>
              <a
                href={bundleUrl}
                target="_blank"
                rel="noreferrer"
                className="text-[12px] underline"
                style={{ color: C.blue }}
              >
                Download flux_bundle.zip
              </a>
            </div>
          );
        }

      // ── unknown ──
      } else {
        responseNode = (
          <div key="unknown" className="py-1 pl-2" style={{ color: C.red }}>
            flux: command not found: <span className="font-semibold">{parts[0]}</span>
            <span style={{ color: C.dim }}> — type </span>
            <span style={{ color: C.cyan }}>help</span>
            <span style={{ color: C.dim }}> for available commands</span>
          </div>
        );
      }

      setHistory((h) => {
        const next = [...h, currentCmdNode];
        if (responseNode) next.push(responseNode);
        return next;
      });
    },
    [input, startMigration, clearEvents, history, uploadedFile, llmKey, llmModel, llmTargetLang, ingestedGraph, migrationLog, state.status]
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
      {/* Hidden file input — triggered by the `upload` command */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".java,.groovy"
        className="hidden"
        onChange={handleFileChange}
      />
      {/* Hidden directory input — triggered by the `ingest` command */}
      <input
        ref={dirInputRef}
        type="file"
        accept=".java,.groovy"
        className="hidden"
        onChange={handleDirChange}
      />

      {/* Settings modal */}
      {settingsOpen && (
        <div
          className="absolute inset-0 z-50 flex items-center justify-center p-3"
          style={{ background: "rgba(0,0,0,0.75)", backdropFilter: "blur(6px)" }}
          onClick={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) setSettingsOpen(false); }}
        >
          <div
            className="w-full max-w-[480px] rounded-xl p-4 flex flex-col gap-3"
            style={{
              background: "#111",
              border: "1px solid rgba(255,255,255,0.1)",
              fontFamily: '"SF Mono", SFMono-Regular, ui-monospace, monospace',
              color: "#fff",
              maxHeight: "calc(100% - 24px)",
              overflowY: "auto",
            }}
          >
            <div className="flex items-center justify-between">
              <div>
                <div className="text-[12px] font-bold" style={{ color: C.cyan }}>LLM Settings</div>
                <div className="text-[10px] mt-0.5" style={{ color: C.dim }}>
                  Stored in browser only. Your key is never sent to our servers.
                </div>
              </div>
              <button
                onClick={() => setSettingsOpen(false)}
                className="w-6 h-6 flex items-center justify-center rounded hover:bg-white/10"
                style={{ color: C.dim, fontSize: "16px" }}
              >×</button>
            </div>

            {/* Provider */}
            <div className="flex flex-col gap-1">
              <label className="text-[10px] font-bold tracking-widest" style={{ color: C.dim }}>
                PROVIDER
              </label>
              <div className="flex flex-wrap gap-1.5">
                {(["groq", "anthropic", "openai", "mistral", "deepseek"] as const).map((p) => (
                  <button
                    key={p}
                    onClick={() => handleProviderChange(p)}
                    className="px-2.5 py-1 rounded text-[11px] font-semibold capitalize"
                    style={{
                      background: llmProvider === p ? C.cyan : "#1a1a1a",
                      border: `1px solid ${llmProvider === p ? C.cyan : "rgba(255,255,255,0.12)"}`,
                      color: llmProvider === p ? "#000" : C.dim,
                    }}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>

            {/* API Key */}
            <div className="flex flex-col gap-1">
              <label className="text-[10px] font-bold tracking-widest" style={{ color: C.dim }}>
                API KEY
              </label>
              <div className="flex gap-2">
                <input
                  type={showKey ? "text" : "password"}
                  value={llmKey}
                  onChange={(e) => setLlmKey(e.target.value)}
                  placeholder={PROVIDER_KEY_HINTS[llmProvider] || "your API key"}
                  className="flex-1 px-2.5 py-1.5 rounded text-[11px] outline-none"
                  style={{
                    background: "#1a1a1a",
                    border: "1px solid rgba(255,255,255,0.12)",
                    color: "#fff",
                    fontFamily: "inherit",
                  }}
                  spellCheck={false}
                  autoComplete="off"
                />
                <button
                  onClick={() => setShowKey((v) => !v)}
                  className="px-3 rounded text-[11px]"
                  style={{ background: "#1a1a1a", border: "1px solid rgba(255,255,255,0.12)", color: C.dim }}
                >
                  {showKey ? "hide" : "show"}
                </button>
              </div>
              <div className="text-[10px]" style={{ color: C.dim }}>
                Get a key at{" "}
                <span style={{ color: C.blue }}>{PROVIDER_KEY_URLS[llmProvider] || "your provider's console"}</span>
              </div>
            </div>

            {/* Model */}
            <div className="flex flex-col gap-1">
              <label className="text-[10px] font-bold tracking-widest" style={{ color: C.dim }}>
                MODEL
              </label>
              <input
                type="text"
                value={llmModel}
                onChange={(e) => setLlmModel(e.target.value)}
                placeholder={`default (${(PROVIDER_MODELS[llmProvider] || [])[0] || "auto"})`}
                list="flux-models"
                className="px-2.5 py-1.5 rounded text-[11px] outline-none"
                style={{
                  background: "#1a1a1a",
                  border: "1px solid rgba(255,255,255,0.12)",
                  color: "#fff",
                  fontFamily: "inherit",
                }}
                autoComplete="off"
              />
              <datalist id="flux-models">
                {(PROVIDER_MODELS[llmProvider] || []).map((m) => <option key={m} value={m} />)}
              </datalist>
              <div className="text-[10px] flex flex-wrap gap-2 mt-0.5">
                {(PROVIDER_MODELS[llmProvider] || []).slice(0, 3).map((m) => (
                  <button
                    key={m}
                    onClick={() => setLlmModel(m)}
                    className="px-1.5 py-0.5 rounded"
                    style={{ background: "#222", border: "1px solid rgba(255,255,255,0.1)", color: C.dim }}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            {/* Target Language */}
            <div className="flex flex-col gap-1">
              <label className="text-[10px] font-bold tracking-widest" style={{ color: C.dim }}>
                TARGET LANGUAGE
              </label>
              <div className="flex gap-1.5">
                {(["python", "go", "typescript"] as const).map((lang) => (
                  <button
                    key={lang}
                    onClick={() => setLlmTargetLang(lang)}
                    className="flex-1 px-2.5 py-1.5 rounded text-[11px] font-semibold"
                    style={{
                      background: llmTargetLang === lang ? C.cyan : "#1a1a1a",
                      border: `1px solid ${llmTargetLang === lang ? C.cyan : "rgba(255,255,255,0.12)"}`,
                      color: llmTargetLang === lang ? "#000" : C.dim,
                      fontFamily: "inherit",
                    }}
                  >
                    {lang === "python" ? "Python" : lang === "go" ? "Go" : "TypeScript"}
                  </button>
                ))}
              </div>
              <div className="text-[10px]" style={{ color: C.dim }}>
                Sets output language for all migrations. Use <span style={{ color: C.cyan }}>--lang go|typescript|python</span> per command to override.
              </div>
            </div>

            {/* Active indicator */}
            {llmKey.trim() ? (
              <div className="text-[10px] px-2.5 py-1.5 rounded" style={{ background: "#0a1f0a", border: "1px solid #00E676", color: "#00E676" }}>
                Key active — migrations will use your <span style={{ textTransform: "capitalize" }}>{llmProvider}</span> account
              </div>
            ) : (
              <div className="text-[10px] px-2.5 py-1.5 rounded" style={{ background: "#1f0a0a", border: "1px solid #f85149", color: "#f85149" }}>
                No API key — migrations will fail. Add your key above.
              </div>
            )}

            {/* Actions */}
            <div className="flex gap-2 justify-end">
              {(llmKey || llmModel) && (
                <button
                  onClick={() => { setLlmKey(""); setLlmModel(""); handleProviderChange("groq"); }}
                  className="px-3 py-1.5 rounded text-[11px]"
                  style={{ background: "transparent", border: "1px solid rgba(255,255,255,0.1)", color: C.dim }}
                >
                  Clear
                </button>
              )}
              <button
                onClick={() => setSettingsOpen(false)}
                className="px-3 py-1.5 rounded text-[11px]"
                style={{ background: "transparent", border: "1px solid rgba(255,255,255,0.1)", color: C.dim }}
              >
                Cancel
              </button>
              <button
                onClick={saveSettings}
                className="px-3 py-1.5 rounded text-[11px] font-semibold"
                style={{ background: C.cyan, color: "#000" }}
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}

      <div ref={scrollRef} className="flex-1 overflow-auto px-5 py-4">

        {/* Banner */}
        <div className="mb-5">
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
          <div className="mt-3 leading-relaxed" style={{ color: C.dim }}>
            AI-powered Java migration engine.{" "}
            Generates <span style={{ color: C.cyan }}>Python</span>{" "}·{" "}
            <span style={{ color: C.cyan }}>TypeScript</span>{" "}·{" "}
            <span style={{ color: C.cyan }}>Go</span> microservices.
          </div>
          <div className="mt-2 text-[11px] flex flex-col gap-1" style={{ color: C.dim }}>
            <div>
              <span style={{ color: C.yellow ?? "#f0c060" }}>Step 0 (first time):</span>{" "}
              <span style={{ color: C.cyan }}>settings</span>
              <span style={{ color: "#555" }}> — choose provider &amp; add your API key</span>
            </div>
            <div>
              <span style={{ color: C.dim }}>Step 1:</span>{" "}
              <span style={{ color: C.cyan }}>ingest</span>
              <span style={{ color: "#555" }}> → pick your Java project directory</span>
            </div>
            <div>
              <span style={{ color: C.dim }}>Step 2:</span>{" "}
              <span style={{ color: C.cyan }}>methods</span>
              <span style={{ color: "#555" }}> → list migratable methods</span>
            </div>
            <div>
              <span style={{ color: C.dim }}>Step 3:</span>{" "}
              <span style={{ color: C.cyan }}>migrate &lt;methodName&gt;</span>
              <span style={{ color: "#555" }}> or </span>
              <span style={{ color: C.cyan }}>migrate all</span>
            </div>
            <div className="mt-1" style={{ color: "#444" }}>
              ↑↓ history · <span style={{ color: C.cyan }}>help</span> for all commands
            </div>
          </div>
        </div>

        {/* Command history */}
        <div className="flex flex-col">{history}</div>

        {/* Live pipeline events */}
        {state.events.length > 0 && (
          <div className="mt-4 flex flex-col gap-3">
            {state.events.map((evt) => {
              const { color, title, lines } = formatEvent(evt);
              const ts = new Date(evt.timestamp).toLocaleTimeString("en-US", { hour12: false });
              return (
                <div key={evt.id} className="flex gap-4">
                  <div
                    className="w-[70px] shrink-0 text-right pt-0.5"
                    style={{ color: C.dim, fontSize: "11px" }}
                  >
                    {ts}
                  </div>
                  <div className="flex-1">
                    <div className="font-bold flex items-center gap-2 mb-1" style={{ color }}>
                      <div className="w-1.5 h-1.5 rounded-full" style={{ background: color }} />
                      {title}
                    </div>
                    <div className="pl-3 border-l-2" style={{ borderColor: color + "40" }}>
                      {lines.map((line, li) => (
                        <div
                          key={li}
                          className="whitespace-pre-wrap font-medium"
                          style={{ color: C.text }}
                        >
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

        {/* Prompt line */}
        <div className="flex items-center mt-4 mb-2">
          {ingesting ? (
            <div className="flex items-center gap-3">
              <div
                className="w-4 h-4 border-2 border-t-transparent rounded-full animate-spin"
                style={{ borderColor: C.cyan, borderTopColor: "transparent" }}
              />
              <span style={{ color: C.cyan }} className="font-medium">Indexing directory into Neo4j...</span>
            </div>
          ) : state.status === "running" ? (
            <div className="flex items-center gap-3 w-full">
              <div
                className="w-4 h-4 border-2 border-t-transparent rounded-full animate-spin shrink-0"
                style={{ borderColor: C.blue, borderTopColor: "transparent" }}
              />
              <span style={{ color: C.blue }} className="font-medium">
                {batchTotalRef.current > 0
                  ? `[${batchDoneRef.current + 1}/${batchTotalRef.current}] ${state.targetMethod ?? "?"} — ${state.currentNode ?? "..."}`
                  : `Running ${state.currentNode ?? "..."}`}
              </span>
            </div>
          ) : (
            <div className="flex items-center w-full">
              <Prompt />
              <form onSubmit={handleSubmit} className="flex-1">
                <input
                  ref={inputRef}
                  value={input}
                  onChange={(e) => { setInput(e.target.value); setHistoryIdx(-1); }}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowUp") {
                      e.preventDefault();
                      const next = Math.min(historyIdx + 1, cmdHistory.length - 1);
                      setHistoryIdx(next);
                      setInput(cmdHistory[next] ?? "");
                    } else if (e.key === "ArrowDown") {
                      e.preventDefault();
                      const next = historyIdx - 1;
                      if (next < 0) { setHistoryIdx(-1); setInput(""); }
                      else { setHistoryIdx(next); setInput(cmdHistory[next] ?? ""); }
                    }
                  }}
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
