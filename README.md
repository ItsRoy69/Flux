# Flux

AI-powered legacy code modernization engine. Extracts Java methods from monolith systems and generates validated Python equivalents using LLMs, AST analysis, and equivalence testing.

**Stack:** Python 3.10+ · FastAPI · LangGraph · Groq LLM · Next.js 15 · React 19 · Neo4j · Three.js

---

## Prerequisites

| Tool | Version | Notes |
|------|---------|-------|
| Python | 3.10+ | 3.11 recommended |
| Node.js | 18+ | For the Next.js frontend |
| Groq API key | — | [console.groq.com](https://console.groq.com) |
| Neo4j | 5.x | Optional — pipeline degrades gracefully without it |

---

## Setup

```bash
# 1. Clone
git clone https://github.com/ItsRoy69/Flux
cd Flux

# 2. Environment
cp .env.example .env
# Edit .env — GROQ_API_KEY is required

# 3. Python dependencies (venv recommended)
python -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt

# 4. Frontend dependencies
cd flux-workspace && npm install && cd ..
```

---

## Running

Open two terminals:

```bash
# Terminal 1 — backend (port 8000)
python flux-engine/server.py

# Terminal 2 — frontend (port 3000)
cd flux-workspace && npm run dev
```

Trigger a migration via the frontend or directly:

```bash
# Basic — javalang AST parser
curl -N -X POST http://localhost:8000/api/migrate/stream \
  -H "Content-Type: application/json" \
  -d '{
    "file_path": "ofbiz-framework/applications/order/src/main/java/org/apache/ofbiz/order/shoppingcart/ShoppingCart.java",
    "target_method": "getGrandTotal"
  }'

# Skip Neo4j (code-only mode, no graph context)
curl -N -X POST http://localhost:8000/api/migrate/stream \
  -H "Content-Type: application/json" \
  -d '{
    "file_path": "...",
    "target_method": "getGrandTotal",
    "neo4j_bypass": true
  }'

# OpenRewrite fast-path (high-accuracy AST from pre-generated CSV)
curl -N -X POST http://localhost:8000/api/migrate/stream \
  -H "Content-Type: application/json" \
  -d '{
    "file_path": "...",
    "target_method": "getGrandTotal",
    "call_graph_csv_path": "/path/to/CallGraph.csv"
  }'
```

---

## Environment Variables

See `.env.example` for the full template.

| Variable | Required | Description |
|----------|----------|-------------|
| `GROQ_API_KEY` | **yes** | Groq API key for LLM calls |
| `NEO4J_URI` | no | Neo4j URI (default: `bolt://localhost:7687`) |
| `NEO4J_USERNAME` | no | Neo4j username (default: `neo4j`) |
| `NEO4J_PASSWORD` | no | Neo4j password — required only if Neo4j is running |
| `ALLOWED_ORIGINS` | no | Comma-separated CORS origins (default: `http://localhost:3000`) |
| `NEXT_PUBLIC_API_BASE` | no | Backend URL for the frontend (default: `http://localhost:8000`) |

---

## Pipeline

```
POST /api/migrate/stream
  │
  ├─ Neo4j Health Gate   connected → graph path | bypassed → code-only path
  ├─ AST Ingestion       Java → Neo4j call graph (or OpenRewrite CSV fast-path)
  ├─ Discovery Agent     LLM → logic_json, formula_ir, test cases
  ├─ Architecture Agent  LLM → Python implementation (retries up to 3×)
  ├─ Validator T1        schema probe — all required fields present?
  ├─ Validator T3        golden fixtures (committed baseline JSONs)
  ├─ Shadow Validation   cross-check against Discovery test cases
  │
  └─ Wrapper             generated function → FastAPI router
```

SSE events: `migration_started`, `node`, `migration_completed`, `migration_failed`, `stream_end`. Heartbeat comment every 30s.

---

## Project Structure

```
Flux/
├── flux-engine/          # Python backend
│   ├── core/
│   │   ├── agents.py        # Discovery + Architecture LLM agents
│   │   ├── validator.py     # T1 / T3 / Shadow validation tiers
│   │   ├── equivalence.py   # Decimal normalization + diff
│   │   ├── golden.py        # Golden fixture loader
│   │   ├── graph.py         # LangGraph pipeline orchestration
│   │   ├── state.py         # Pipeline state schema (TypedDict)
│   │   └── wrapper.py       # FastAPI router generator
│   ├── parsers/
│   │   └── ast_ingester.py  # Java AST → Neo4j
│   ├── baselines/           # 7 golden fixtures for getGrandTotal
│   └── server.py            # FastAPI entry point (port 8000)
│
├── flux-workspace/       # Next.js 15 frontend
│   └── src/
│       ├── app/             # Next.js app router
│       └── components/      # FluxDesktop, WindowManager, DynamicIsland, FluxWindow
│
├── ofbiz-framework/         # Migration source (Apache OFBiz)
├── .env.example             # Environment variable template  ← copy this to .env
├── docker-compose.yml
└── requirements.txt
```

---

## Validation Tiers

**T1 — Schema probe:** Executes the generated function with a minimal payload. Checks return type is `dict` with `grand_total: float`. Fails fast on syntax errors.

**T3 — Golden fixtures:** Runs 7 fixtures from `baselines/getGrandTotal/`. Decimal-normalized comparison with tolerance. Known issue: fixtures with percentage adjustments currently fail due to LLM rounding differences.

**Shadow:** LLM's own generated test cases are cross-checked against the implementation. Catches hallucinated expected values.

---

## Troubleshooting

**Server exits immediately** — `GROQ_API_KEY` missing. Check `.env`.

**Frontend can't reach backend** — set `NEXT_PUBLIC_API_BASE` in `flux-workspace/.env.local`.

**Neo4j errors in logs** — Neo4j is optional. Pass `"neo4j_bypass": true` in the POST body or `--neo4j-bypass` in the CLI to run without it.

**javalang parse error in logs** — javalang supports Java 8 syntax only. For Java 9+ codebases, use `--call-graph-csv` with a pre-generated OpenRewrite `CallGraph.csv` to bypass the javalang parser.

**SSE hangs with no events** — check server terminal for a Python traceback. Server sends heartbeats every 30s; silence beyond that means an internal crash.

**Groq model discovery slow on startup** — LLM init is lazy; the HTTP call fires on the first actual migration, not at server start. Cold start on first migration is normal (~1–2s extra).

---

## CLI

```bash
# Migrate a single method
python flux-cli/flux.py migrate \
  --file path/to/File.java \
  --target methodName \
  --source-framework ofbiz \
  --baseline-mode golden_file

# Skip Neo4j (code-only, no graph context)
python flux-cli/flux.py migrate ... --neo4j-bypass

# OpenRewrite fast-path (pre-generated call graph CSV)
python flux-cli/flux.py migrate ... --call-graph-csv /path/to/CallGraph.csv

# Run golden-file equivalence test suite
python flux-cli/flux.py test --filter golden

# Map monolith bounded contexts → roadmap graph JSON
python flux-cli/flux.py plan --dir ofbiz-framework --output dashboard/data
```

---

## API

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/api/migrate/stream` | Run migration pipeline (SSE stream) |
| `GET`  | `/api/health` | Liveness probe |
| `GET`  | `/api/migrate/{id}/files` | List generated files for a completed migration |
| `GET`  | `/api/migrate/{id}/code/function` | Download generated pure function `.py` |
| `GET`  | `/api/migrate/{id}/code/service` | Download generated FastAPI service `.py` |

**POST `/api/migrate/stream` body:**

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| `file_path` | string | required | Java source path (basename resolved automatically) |
| `target_method` | string | required | Method name to migrate |
| `source_lang` | string | `"java"` | Parser plugin (`java`, `groovy`) |
| `source_framework` | string | `"ofbiz"` | Framework rules (`ofbiz`, `swing_java`, `spring_boot`) |
| `neo4j_bypass` | bool | `false` | Skip Neo4j health gate; run code-only mode |
| `call_graph_csv_path` | string | `null` | Path to OpenRewrite `CallGraph.csv` for high-accuracy AST |
| `baseline_mode` | string | `"provisional"` | Validation oracle (`provisional`, `golden_file`, `approved`) |
