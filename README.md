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
curl -N -X POST http://localhost:8000/api/migrate/stream \
  -H "Content-Type: application/json" \
  -d '{
    "file_path": "ofbiz-framework/applications/order/src/main/java/org/apache/ofbiz/order/shoppingcart/ShoppingCart.java",
    "target_method": "getGrandTotal"
  }'
```

---

## Environment Variables

See `.env.example` for the full template.

| Variable | Required | Description |
|----------|----------|-------------|
| `GROQ_API_KEY` | **yes** | Groq API key for LLM calls |
| `NEO4J_URI` | no | Neo4j URI (default: `bolt://localhost:7687`) |
| `NEO4J_USER` | no | Neo4j username (default: `neo4j`) |
| `NEO4J_PASSWORD` | no | Neo4j password — required only if Neo4j is running |
| `ALLOWED_ORIGINS` | no | Comma-separated CORS origins (default: `http://localhost:3000`) |
| `NEXT_PUBLIC_API_BASE` | no | Backend URL for the frontend (default: `http://localhost:8000`) |

---

## Pipeline

```
POST /api/migrate/stream
  │
  ├─ AST Ingestion       parse Java → Neo4j call graph
  ├─ Discovery Agent     LLM → logic_json, formula_ir, test cases
  ├─ Architecture Agent  LLM → Python implementation
  ├─ Validator T1        schema probe (type check)
  ├─ Validator T3        golden fixtures (7 baselines)
  ├─ Shadow Validation   cross-check LLM test cases
  │
  └─ SSE Stream → frontend 3D graph
```

Events emitted: `migration_started`, `node_update`, `migration_completed`, `migration_failed`, `stream_end`. Heartbeat comment sent every 30s.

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

**Neo4j errors in logs** — Neo4j is optional. Leave `NEO4J_PASSWORD` empty to skip graph persistence.

**T3 always fails** — expected for percentage-adjustment fixtures. Open prompt-engineering issue, not a setup problem.

**SSE hangs with no events** — check the server terminal for a Python traceback. Server sends heartbeats every 30s; silence beyond that indicates an internal crash.

---

## API

`POST /api/migrate/stream` — trigger migration pipeline (SSE response)  
`GET /health` — liveness probe, returns `{"status": "ok"}`
