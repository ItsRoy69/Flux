# I5 — call_graph_csv_path UI exposure

**Feature:** Expose the existing `call_graph_csv_path` OpenRewrite fast-path parameter
through the server API, frontend CLI, and flux-cli so users can supply a pre-generated
`CallGraph.csv` to bypass javalang parsing and get higher-accuracy AST ingestion.

**Background:**  
The backend pipeline already supports this end-to-end:
- `core/state.py:18` — `call_graph_csv_path: NotRequired[str]` in `FluxState`
- `core/graph.py:86,107` — reads from state and passes to adapter
- `plugins/source/java_adapter.py:30,53` — accepts param; fast-path fires when file exists

**Gap:** Nothing upstream of `core/graph.py` can set `call_graph_csv_path` — the server
API, migration.tsx POST body, and CliApp CLI parser all omit it.

**Tasks:** 4 (each touches a single file; independently executable)

---

### Task 1: Add call_graph_csv_path to server MigrateRequest

**Files:** `flux-engine/server.py` (modify)

**Acceptance tests (BDD)**
- Given a POST to `/api/migrate/stream` with `call_graph_csv_path` set  
  When the pipeline runs  
  Then `initial_state["call_graph_csv_path"]` equals the supplied path and the
  adapter's CSV fast-path fires (log line `"OpenRewrite fast-path"` appears)
- Given a POST without `call_graph_csv_path`  
  Then `initial_state["call_graph_csv_path"]` is `None` and javalang fallback runs

**Unit tests (TDD)**
- should accept `call_graph_csv_path: null` without error
- should accept `call_graph_csv_path: "/tmp/CallGraph.csv"` and reflect it in state

**Implementation**

1. In `MigrateRequest` (around line 82), add:
   ```python
   call_graph_csv_path: str | None = None
   ```

2. In `initial_state` dict (around line 247), add:
   ```python
   "call_graph_csv_path": request.call_graph_csv_path,
   ```

That's the complete change. No other server.py edits needed — `core/graph.py` already
reads `state.get("call_graph_csv_path")`.

---

### Task 2: Thread call_graph_csv_path through migration.tsx

**Files:** `flux-workspace/src/lib/migration.tsx` (modify)

**Acceptance tests (BDD)**
- Given `startMigration` called with `options.callGraphCsvPath = "/data/CallGraph.csv"`  
  When fetch fires  
  Then POST body JSON includes `"call_graph_csv_path": "/data/CallGraph.csv"`
- Given `startMigration` called without options  
  Then POST body omits `call_graph_csv_path` (or sends `null`)

**Unit tests (TDD)**
- should include `call_graph_csv_path` in POST body when options.callGraphCsvPath provided
- should not break existing two-arg call sites — options is optional

**Implementation**

1. Update `MigrationContextValue` interface (line 74–77):
   ```tsx
   startMigration: (
     filePath: string,
     targetMethod: string,
     options?: { callGraphCsvPath?: string }
   ) => void;
   ```

2. Update `startMigration` signature (line 133–134) to match.

3. In the `fetch` call body (around line 151), extend the JSON:
   ```tsx
   body: JSON.stringify({
     file_path: filePath,
     target_method: targetMethod,
     ...(options?.callGraphCsvPath
       ? { call_graph_csv_path: options.callGraphCsvPath }
       : {}),
   }),
   ```

Existing callers (`CliApp.tsx` line 232: `startMigration(file, method)`) continue to
work unchanged — third arg is optional.

---

### Task 3: Parse --csv flag in CliApp CLI

**Files:** `flux-workspace/src/components/desktop/CliApp.tsx` (modify)

**Acceptance tests (BDD)**
- Given input `migrate ShoppingCart.java getGrandTotal --csv /data/CallGraph.csv`  
  When command executes  
  Then `startMigration` is called with `options.callGraphCsvPath = "/data/CallGraph.csv"`
- Given input `migrate ShoppingCart.java getGrandTotal` (no --csv)  
  Then `startMigration` called without options — existing behaviour unchanged
- Given `help` command  
  Then help text shows `--csv <path>` as an optional flag

**Unit tests (TDD)**
- should extract `--csv` value regardless of position after method name
- should ignore `--csv` without a value gracefully (treat as undefined)

**Implementation**

1. After extracting `file` and `method` (line 230–231), parse flags from remaining
   parts:
   ```tsx
   const offset = base === "migrate" ? 1 : 2;
   const file   = parts[offset]     || "<default ShoppingCart path>";
   const method = parts[offset + 1] || "getGrandTotal";

   // Parse optional flags from the rest of the tokens
   const restParts = parts.slice(offset + 2);
   let csvPath: string | undefined;
   for (let i = 0; i < restParts.length; i++) {
     if (restParts[i] === "--csv" && restParts[i + 1]) {
       csvPath = restParts[i + 1];
       i++;
     }
   }

   startMigration(file, method, csvPath ? { callGraphCsvPath: csvPath } : undefined);
   ```

2. In the help `responseNode` grid (around line 213), add a row:
   ```tsx
   <span style={{ color: C.blue }}>  --csv &lt;path&gt;</span>
   <span style={{ color: C.dim }}>Optional OpenRewrite CallGraph.csv for high-accuracy AST</span>
   ```

---

### Task 4: Add --call-graph-csv flag to flux-cli

**Files:** `flux-cli/flux.py` (modify)

**Acceptance tests (BDD)**
- Given `python flux.py migrate ShoppingCart.java getGrandTotal --call-graph-csv /data/CallGraph.csv`  
  When CLI runs  
  Then `initial_state["call_graph_csv_path"]` equals the supplied path
- Given no `--call-graph-csv` flag  
  Then `initial_state["call_graph_csv_path"]` is `None`

**Unit tests (TDD)**
- should accept `--call-graph-csv` with a path string
- should default to `None` when flag absent

**Implementation**

1. Locate the `migrate` subcommand's `add_argument` block in `flux.py`. Add:
   ```python
   migrate_parser.add_argument(
       "--call-graph-csv",
       metavar="PATH",
       default=None,
       help="Path to OpenRewrite CallGraph.csv for high-accuracy AST ingestion (optional)",
   )
   ```

2. When building `initial_state` for the `migrate` command, add:
   ```python
   "call_graph_csv_path": args.call_graph_csv,
   ```

   Note: argparse converts `--call-graph-csv` to `args.call_graph_csv` automatically
   (hyphens → underscores).

---

## Execution order

Tasks 1–4 are independent — each touches a different file. Recommended order for a
single agent pass: **1 → 2 → 3 → 4** (backend first so API contract is clear, then
wire frontend top-down, then CLI).

## Validation checklist

- [ ] T1: `MigrateRequest` accepts `call_graph_csv_path`
- [ ] T2: POST body includes field when provided; omits when not
- [ ] T3: `migrate ShoppingCart.java getGrandTotal --csv /data/x.csv` wires through
- [ ] T4: `flux.py migrate file.java method --call-graph-csv /data/x.csv` wires through
- [ ] Existing two-arg `startMigration(file, method)` calls still work
- [ ] `flux migrate file.java method` (no CSV flag) still works
