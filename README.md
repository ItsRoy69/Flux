# Flux

AI-powered legacy code modernization engine. Extracts Java methods from monolith systems and generates validated Python equivalents using LLMs, AST analysis, and equivalence testing.

**Stack:** Python 3.10+ Â· FastAPI Â· LangGraph Â· Groq LLM Â· Next.js 16 Â· React 19 Â· Neo4j Â· Three.js

---

## Prerequisites

| Tool | Version | Notes |
|------|---------|-------|
| Python | 3.10+ | 3.11 recommended |
| Node.js | 18+ | For the Next.js frontend |
| Groq API key | â€” | [console.groq.com](https://console.groq.com) |
| Neo4j | 5.x | Optional â€” pipeline degrades gracefully without it |

---

## Setup

```bash
# 1. Clone
git clone https://github.com/ItsRoy69/Flux
cd Flux

# 2. Environment
cp .env.example .env
# Edit .env â€” GROQ_API_KEY is required

# 3. Python dependencies (venv recommended)
python -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt

# 4. Frontend dependencies
cd Flux-workspace && npm install && cd ..
```

---

## Running

Open two terminals:

```bash
# Terminal 1 â€” backend (port 8000)
python Flux-engine/server.py

# Terminal 2 â€” frontend (port 3000)
cd Flux-workspace && npm run dev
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
| `NEO4J_PASSWORD` | no | Neo4j password â€” required only if Neo4j is running |
| `ALLOWED_ORIGINS` | no | Comma-separated CORS origins (default: `http://localhost:3000`) |
| `NEXT_PUBLIC_API_BASE` | no | Backend URL for the frontend (default: `http://localhost:8000`) |

---

## Pipeline

```
POST /api/migrate/stream
  â”‚
  â”œâ”€ AST Ingestion       parse Java â†’ Neo4j call graph
  â”œâ”€ Discovery Agent     LLM â†’ logic_json, formula_ir, test cases
  â”œâ”€ Architecture Agent  LLM â†’ Python implementation
  â”œâ”€ Validator T1        schema probe (type check)
  â”œâ”€ Validator T3        golden fixtures (7 baselines)
  â”œâ”€ Shadow Validation   cross-check LLM test cases
  â”‚
  â””â”€ SSE Stream â†’ frontend 3D graph
```

Events emitted: `migration_started`, `node_update`, `migration_completed`, `migration_failed`, `stream_end`. Heartbeat comment sent every 30s.

---

## Project Structure

```
Flux/
â”œâ”€â”€ Flux-engine/          # Python backend
â”‚   â”œâ”€â”€ core/
â”‚   â”‚   â”œâ”€â”€ agents.py        # Discovery + Architecture LLM agents
â”‚   â”‚   â”œâ”€â”€ validator.py     # T1 / T3 / Shadow validation tiers
â”‚   â”‚   â”œâ”€â”€ equivalence.py   # Decimal normalization + diff
â”‚   â”‚   â”œâ”€â”€ golden.py        # Golden fixture loader
â”‚   â”‚   â”œâ”€â”€ graph.py         # LangGraph pipeline orchestration
â”‚   â”‚   â”œâ”€â”€ state.py         # Pipeline state schema (TypedDict)
â”‚   â”‚   â””â”€â”€ wrapper.py       # FastAPI router generator
â”‚   â”œâ”€â”€ parsers/
â”‚   â”‚   â””â”€â”€ ast_ingester.py  # Java AST â†’ Neo4j
â”‚   â”œâ”€â”€ tests/baselines/     # 7 golden fixtures for getGrandTotal
â”‚   â””â”€â”€ server.py            # FastAPI entry point (port 8000)
â”‚
â”œâ”€â”€ Flux-workspace/       # Next.js 16 frontend
â”‚   â””â”€â”€ src/
â”‚       â”œâ”€â”€ app/             # Next.js app router
â”‚       â””â”€â”€ components/      # FluxDesktop, WindowManager, DynamicIsland, FluxWindow
â”‚
â”œâ”€â”€ ofbiz-framework/         # Migration source (Apache OFBiz)
â”œâ”€â”€ .env.example             # Environment variable template  â† copy this to .env
â”œâ”€â”€ docker-compose.yml
â””â”€â”€ requirements.txt
```

---

## Validation Tiers

**T1 â€” Schema probe:** Executes the generated function with a minimal payload. Checks return type is `dict` with `grand_total: float`. Fails fast on syntax errors.

**T3 â€” Golden fixtures:** Runs 7 fixtures from `tests/baselines/getGrandTotal/`. Decimal-normalized comparison with tolerance. Known issue: fixtures with percentage adjustments currently fail due to LLM rounding differences.

**Shadow:** LLM's own generated test cases are cross-checked against the implementation. Catches hallucinated expected values.

---

## Troubleshooting

**Server exits immediately** â€” `GROQ_API_KEY` missing. Check `.env`.

**Frontend can't reach backend** â€” set `NEXT_PUBLIC_API_BASE` in `Flux-workspace/.env.local`.

**Neo4j errors in logs** â€” Neo4j is optional. Leave `NEO4J_PASSWORD` empty to skip graph persistence.

**T3 always fails** â€” expected for percentage-adjustment fixtures. Open prompt-engineering issue, not a setup problem.

**SSE hangs with no events** â€” check the server terminal for a Python traceback. Server sends heartbeats every 30s; silence beyond that indicates an internal crash.

---

## API

`POST /api/migrate/stream` â€” trigger migration pipeline (SSE response)  
`GET /health` â€” liveness probe, returns `{"status": "ok"}`

