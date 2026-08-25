# Flux Migration Engine — Developer README

> **For:** Backend developer onboarding
> **Status:** Active development — pipeline functional, T1/T3/Shadow validation passing
> **Last updated:** 2026-08-25

---

## What Is Flux?

Flux is an **AI-powered legacy code modernisation engine**. It takes a Java method from a monolith, extracts its business logic via AST parsing and an LLM, generates equivalent modern Python code, and validates correctness through a multi-tier equivalence testing framework — all fully automated.

Primary target under test:
```
ShoppingCart.java → getGrandTotal()
```

---

## Repository Structure

```
flux/
├── flux-engine/               # Python backend (FastAPI + LangGraph)
│   ├── server.py                 # FastAPI HTTP server (SSE streaming)
│   ├── core/
│   │   ├── graph.py              # LangGraph pipeline definition
│   │   ├── agents.py             # Discovery + Architecture LLM agents  ← PRIMARY FILE
│   │   ├── validator.py          # Multi-tier equivalence validator (T1/T3/Shadow)
│   │   ├── formula_ir.py         # Formula IR + T1 schema check
│   │   ├── equivalence.py        # JSON normalisation + diff engine
│   │   ├── golden.py             # Golden fixture file loader
│   │   ├── parity_report.py      # Tier result aggregator + console renderer
│   │   ├── state.py              # LangGraph TypedDict state schema
│   │   └── wrapper.py            # Wraps the pure function into a FastAPI service
│   ├── parsers/
│   │   └── ast_ingester.py       # Java AST parser → Neo4j graph
│   ├── plugins/
│   │   ├── source/
│   │   │   ├── java_adapter.py   # javalang + OpenRewrite CSV ingestion
│   │   │   └── groovy_adapter.py # Stub (no-op, same interface as java_adapter)
│   │   └── target/
│   │       └── fastapi_generator.py  # Wraps pure function into FastAPI router
│   ├── rules/                    # Framework-specific AST pattern rules (JSON)
│   ├── tests/
│   │   └── baselines/
│   │       └── getGrandTotal/    # Golden fixtures (7 JSON files + _manifest.json)
│   └── generated/                # Per-migration output (gitignored)
│
├── flux-workspace/            # Next.js 15 frontend (Sandbox UI)
│   └── src/
│       ├── lib/migration.tsx     # MigrationProvider, SSE consumer, global state
│       └── components/desktop/
│           ├── CliApp.tsx        # Terminal UI (accepts migrate commands)
│           ├── AstApp.tsx        # AST panel (dynamic Neo4j edge view)
│           ├── GraphApp.tsx      # 3D force-directed graph (react-force-graph-3d)
│           └── ParityHarness.tsx # Golden fixture diff + generated code view
│
├── flux-cli/
│   └── flux.py                   # CLI — migrate / test / plan / batch
│
├── ofbiz-framework/              # Apache OFBiz source (local monolith under test)
├── .env                          # GROQ_API_KEY, NEO4J_* vars
└── .venv/                        # Python virtualenv
```

---

## Running the Stack

### Backend
```bash
# From repo root, with .venv active
python flux-engine/server.py
# FastAPI on http://0.0.0.0:8000
```

### Frontend
```bash
# From flux-workspace/
npm run dev
# Next.js on http://localhost:3000
```

### CLI
```bash
python flux-cli/flux.py migrate \
  --file ofbiz-framework/.../ShoppingCart.java \
  --target getGrandTotal \
  --source-framework ofbiz \
  --baseline-mode golden_file

# Skip Neo4j entirely
python flux-cli/flux.py migrate ... --neo4j-bypass

# Use OpenRewrite pre-generated call graph (higher accuracy than javalang)
python flux-cli/flux.py migrate ... --call-graph-csv /path/to/CallGraph.csv

# Run golden-file test suite
python flux-cli/flux.py test --filter golden
```

---

## Pipeline Architecture

```
[User / CLI / UI]
       │
       ▼
[FastAPI server.py]  POST /api/migrate/stream → SSE stream
       │
       ▼
[LangGraph flux_pipeline]
       │
       ├─ 1. neo4j_health_check_node
       │       Checks bolt://localhost:7687
       │       "connected"  → proceeds
       │       "unreachable" → fails unless neo4j_bypass=True
       │       "bypassed"   → skips Neo4j entirely (code-only mode)
       │
       ├─ 2. ast_context_node
       │       fast-path: call_graph_csv_path set → OpenRewrite CSV ingestion
       │       fallback:  javalang AST parse → Neo4j graph write + query
       │       degraded:  javalang fails (Java 9+) → empty graph context, continues
       │
       ├─ 3. discovery_agent  (LLM via Groq — auto-selected best available model)
       │       Reads java_code + neo4j_context
       │       Outputs: logic_json, formula_ir, test_payload, test_cases
       │
       ├─ 4. architecture_agent  (same LLM)
       │       Reads logic_json + formula_ir + golden contract (if manifest exists)
       │       Generates: calculate_<method>(request: dict) → dict
       │       On retry: also reads validation_feedback (max 3 attempts)
       │
       ├─ 5. validator  (no LLM — pure Python)
       │       T1: Schema probe — all required fields present?
       │       T3: Golden-file — output matches committed baselines?
       │       Shadow: Cross-check against Discovery expected_output
       │       On failure → routes back to architecture_agent
       │
       └─ 6. wrapper_node
               Generates FastAPI router wrapping the pure function
               Saves function.py + service.py to generated/<migration_id>/
```

---

## The Validator — In Detail

### T1 — Formula Completeness (`core/formula_ir.py`, `core/validator.py`)

Probes the generated function with an empty dict `{}` and checks all required fields
are present in the response. Required fields sourced from `_manifest.json`:
- sub_total, total_shipping, total_sales_tax, order_other_adjustment_total, order_global_adjustments

### T3 — Golden-File Equivalence

Runs 7 hand-authored fixtures through `calculate_getGrandTotal(fixture.input)`.
Comparison via `core/equivalence.py:compare_outputs()` — normalises everything to
`Decimal(2dp)` before diffing.

| Fixture ID | Description | grand_total |
|---|---|---|
| case_01_empty_cart | No lines, no shipping | 0.00 |
| case_02_single_item | One cart line, no shipping/tax/adj | 50.00 |
| case_03_multi_item_with_tax | Multiple lines + tax | computed |
| case_04_fixed_adjustment | Negative fixed discount + global adj | 130.40 |
| case_05_percentage_adjustment | is_percent=true: (sub_total × amount) / 100 | 208.00 |
| case_06_global_adjustment_na | Global adj, no ship_group | computed |
| case_07_ship_group_excluded | Adjustment excluded by ship_group rule | computed |

### Shadow

LLM-synthesised expected output from Discovery is cross-checked against the generated
function. Superseded when `baseline_mode = "golden_file"` (auto-detected when
`_manifest.json` exists for the target method).

### Syntax Auto-Repair

`validator.py:_fix_generator_syntax()` auto-patches LLM-generated code that uses the
Python 2-style `sum(x for x in items, Decimal('0'))` syntax — handles both single-line
and multi-line variants before and after `compile()`.

---

## Key Files Priority

| File | Purpose | Read First? |
|---|---|---|
| `core/agents.py` | LLM prompt engineering (Discovery + Architecture) | YES |
| `core/validator.py` | T1/T3/Shadow + syntax auto-repair | YES |
| `tests/baselines/getGrandTotal/` | 7 golden fixtures + manifest | YES |
| `core/equivalence.py` | Decimal normalisation + diff | Yes |
| `core/formula_ir.py` | T1 schema extractor | Yes |
| `core/graph.py` | LangGraph pipeline wiring + neo4j_bypass routing | Yes |
| `server.py` | FastAPI + SSE bridge + file download endpoints | Reference |
| `plugins/source/java_adapter.py` | javalang + OpenRewrite CSV ingestion | Reference |
| `parsers/ast_ingester.py` | Java AST → Neo4j MERGE operations | Reference |

---

## Groq Model Selection

`core/agents.py:_pick_groq_model()` queries the Groq `/models` endpoint at
**first migration invocation** (lazy, not at server startup) and selects the best
available model from a priority list:

```
openai/gpt-oss-120b → openai/gpt-oss-20b → qwen/qwen3.6-27b →
groq/compound → llama-3.3-70b-versatile → ... → llama-3.1-8b-instant
```

Optional fallback: set `CEREBRAS_API_KEY` to enable Cerebras `llama3.1-70b` as
a `.with_fallbacks()` chain behind the primary Groq model.

---

## Generated File Retrieval

After a successful migration, two files are saved to
`flux-engine/generated/<migration_id>/`:

```
<method>_function.py   — pure Python function (what the validator tested)
<method>_service.py    — FastAPI router wrapping the function
```

Retrieve via API:
```
GET /api/migrate/{migration_id}/files
GET /api/migrate/{migration_id}/code/function
GET /api/migrate/{migration_id}/code/service
```

---

## OpenRewrite Fast-Path

For repositories with an OpenRewrite `CallGraph.csv` available, the javalang parser
is bypassed entirely:

```bash
# Generate CallGraph.csv via OpenRewrite (one-time, run in the Java project)
./gradlew rewrite:run -Drewrite.activeRecipes=org.openrewrite.java.deps.DependencyList

# Then pass to Flux
python flux-cli/flux.py migrate --file File.java --target method \
  --call-graph-csv ./CallGraph.csv
```

This gives higher accuracy than javalang (which only supports Java 8 syntax) and
resolves FQN-namespaced node/edge data directly from the compiled call graph.

---

## Neo4j — Optional

Neo4j is **not required**. Two bypass modes:

1. **`--neo4j-bypass`** / `"neo4j_bypass": true` in API — skips the health gate
   entirely. Pipeline runs in code-only mode with an empty graph context.

2. **javalang degraded fallback** — if `java_adapter.py` encounters a parse error
   (Java 9+ syntax), it logs the failure and returns `{"nodes": [], "edges": []}`.
   The pipeline continues with degraded (empty) graph context.

---

## Environment

```
GROQ_API_KEY=your_key          # required
CEREBRAS_API_KEY=your_key      # optional — enables Cerebras fallback LLM
NEO4J_URI=bolt://localhost:7687 # optional (default)
NEO4J_USERNAME=neo4j               # optional (default)
NEO4J_PASSWORD=                # optional — empty string if Neo4j has no auth
ALLOWED_ORIGINS=http://localhost:3000  # optional
NEXT_PUBLIC_API_BASE=http://localhost:8000  # optional (frontend)
```

---

## Remaining Known Gaps

| Item | Description | Priority |
|---|---|---|
| Groovy bridge | `groovy_adapter.py` is a no-op stub | Low |
| Express generator | `express_generator.py` generates JS but syntax is invalid | Low |
| T2/T4 tiers | Unit arithmetic + property testing not wired into pipeline | Medium |
| I5 OpenRewrite UI | `--call-graph-csv` exposed in CLI/API; no file-picker in frontend UI yet | Low |

---

*Built with LangGraph · LangChain · FastAPI · Next.js · Three.js · Neo4j · Groq*
