# Flux

AI-powered legacy code modernization engine. Extracts Java methods from monolith systems and generates validated Python, Go, or TypeScript equivalents using LLMs, AST analysis, and equivalence testing.

**Stack:** Python 3.10+ · FastAPI · LangGraph · Groq LLM · Next.js 15 · React 19 · Neo4j · Three.js

---

## Table of Contents

- [Prerequisites](#prerequisites)
- [Quick Start](#quick-start)
- [Neo4j Setup](#neo4j-setup)
- [Environment Variables](#environment-variables)
- [Running](#running)
- [Deployment](#deployment)
- [Pipeline](#pipeline)
- [Project Structure](#project-structure)
- [Validation Tiers](#validation-tiers)
- [CLI](#cli)
- [API](#api)
- [Troubleshooting](#troubleshooting)

---

## Prerequisites

| Tool | Version | Notes |
|------|---------|-------|
| Python | 3.10+ | 3.11 recommended |
| Node.js | 18+ | For the Next.js frontend |
| Groq API key | — | [console.groq.com](https://console.groq.com) |
| Neo4j | 5.x | Optional — pipeline degrades gracefully without it |

---

## Quick Start

```bash
# 1. Clone
git clone https://github.com/ItsRoy69/Flux
cd Flux

# 2. Environment
cp .env.example .env
# Edit .env — set GROQ_API_KEY at minimum

# 3. Python dependencies (venv recommended)
python -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt

# 4. Frontend dependencies
cd flux-workspace && npm install && cd ..
```

---

## Neo4j Setup

Neo4j is **optional**. Without it the pipeline runs in code-only mode (no call-graph context). With it, the AST ingestion builds a dependency graph that improves LLM accuracy on complex methods.

There are three ways to run Neo4j. Pick one.

---

### Option A — Docker (recommended for local dev)

Requires Docker Desktop installed and running.

```bash
# Start Neo4j (from the repo root)
docker-compose up -d neo4j

# Verify it started
docker logs flux-neo4j
# Look for: "Remote interface available at http://localhost:7474/"
```

The `docker-compose.yml` already sets:
- **HTTP browser UI:** `http://localhost:7474`
- **Bolt port:** `7687`
- **Username:** `neo4j`
- **Password:** `flux_hackathon2026`

Add these to your `.env`:

```env
NEO4J_URI=bolt://localhost:7687
NEO4J_USERNAME=neo4j
NEO4J_PASSWORD=flux_hackathon2026
```

Open `http://localhost:7474` in a browser to verify: log in with the credentials above. If you see the Neo4j browser UI, it's working.

To stop: `docker-compose down`

---

### Option B — Neo4j Desktop (GUI, local dev)

1. Download Neo4j Desktop from [neo4j.com/download](https://neo4j.com/download/)
2. Install and open it
3. Click **New** → **Create a local DBMS**
4. Set a name (e.g. `flux-local`) and a password (e.g. `password`)
5. Click **Create**, then **Start**
6. The DBMS runs on `bolt://localhost:7687` by default

Add to `.env`:

```env
NEO4J_URI=bolt://localhost:7687
NEO4J_USERNAME=neo4j
NEO4J_PASSWORD=your_chosen_password
```

To verify: click **Open** in Neo4j Desktop → Neo4j Browser opens. Run `RETURN 1` in the query box — if it returns `1`, it's connected.

---

### Option C — Neo4j AuraDB (cloud, required for deployed apps)

AuraDB is Neo4j's managed cloud service. The free tier (1 GB) is enough for Flux.

**Step 1 — Create a free instance**

1. Go to [console.neo4j.io](https://console.neo4j.io)
2. Sign up or log in
3. Click **New Instance** → select **AuraDB Free**
4. Choose a region close to your backend server
5. Click **Create Instance**

**Step 2 — Save credentials immediately**

After creation, Neo4j shows a popup with your credentials. **This is the only time the password is shown.** Download the `.txt` file or copy the values now:

```
NEO4J_URI=neo4j+s://xxxxxxxx.databases.neo4j.io
NEO4J_USERNAME=xxxxxxxx      ← the instance ID, NOT "neo4j"
NEO4J_PASSWORD=<generated-password>
```

> **Important:** AuraDB Free uses the **instance ID** (e.g. `a13dc14b`) as the username — not `neo4j`. Check the downloaded `.txt` file for the correct value.

The URI scheme is `neo4j+s://` (TLS) — not `bolt://`. This is important.

**Step 3 — Add to your environment**

Local `.env`:
```env
NEO4J_URI=neo4j+s://xxxxxxxx.databases.neo4j.io
NEO4J_USERNAME=neo4j
NEO4J_PASSWORD=your_aura_password
```

On Render / Railway (deployed backend): add the same three variables in the service's environment settings dashboard.

**Step 4 — Verify the connection**

```bash
# With your venv active
python - <<'EOF'
import os
from dotenv import load_dotenv
from neo4j import GraphDatabase
load_dotenv()
driver = GraphDatabase.driver(
    os.getenv("NEO4J_URI"),
    auth=(os.getenv("NEO4J_USERNAME"), os.getenv("NEO4J_PASSWORD"))
)
with driver.session() as s:
    print(s.run("RETURN 1 AS n").single()["n"])
driver.close()
EOF
# Should print: 1
```

**AuraDB notes:**
- Free instances pause after 3 days of inactivity. Resume them from [console.neo4j.io](https://console.neo4j.io).
- Free tier allows 1 instance. Delete it and recreate if you need a fresh database.
- If the instance is paused, the health check fails and the pipeline short-circuits. Resume the instance or use `neo4j_bypass: true`.

---

### Skipping Neo4j entirely

Pass `neo4j_bypass: true` in every API request, or `--neo4j-bypass` in the CLI. The pipeline skips graph ingestion and runs on the raw Java source only.

```bash
curl -N -X POST http://localhost:8000/api/migrate/stream \
  -H "Content-Type: application/json" \
  -d '{"file_path": "ShoppingCart.java", "target_method": "getGrandTotal", "neo4j_bypass": true}'
```

---

## Environment Variables

Copy `.env.example` to `.env` and fill in the values.

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `GROQ_API_KEY` | **yes** | — | Groq API key — get one at [console.groq.com](https://console.groq.com) |
| `NEO4J_URI` | no | `bolt://localhost:7687` | Neo4j connection URI. Use `neo4j+s://` for AuraDB |
| `NEO4J_USERNAME` | no | `neo4j` | Neo4j username |
| `NEO4J_PASSWORD` | no | — | Neo4j password — required when Neo4j is running |
| `ALLOWED_ORIGINS` | no | `http://localhost:3000` | Comma-separated CORS origins for the backend |
| `NEXT_PUBLIC_API_BASE` | no | `http://localhost:8000` | Backend URL the Next.js frontend calls |

For the frontend, create `flux-workspace/.env.local` (not `.env`) if you need to override `NEXT_PUBLIC_API_BASE`:

```env
NEXT_PUBLIC_API_BASE=http://localhost:8000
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

Open `http://localhost:3000`. The terminal UI accepts these commands:

### File commands

| Command | Description |
|---------|-------------|
| `upload` / `load` | Open OS file picker — select a single `.java` or `.groovy` file |
| `fetch <github-url>` | Load a Java file directly from a GitHub URL (blob or raw URL accepted) |
| `ingest` | Open directory picker — indexes **all** `.java` files into Neo4j for rich call-graph context |
| `methods` | List every method name indexed in the active graph |
| `status` | Show loaded file and active graph stats |
| `eject` | Unload the current file and clear the active graph |
| `history` | Show past migrations (persisted in browser localStorage) |

### Migration commands

| Command | Description |
|---------|-------------|
| `migrate <method>` | Migrate a method — resolves source from active graph or loaded file |
| `migrate <method> --lang go` | Migrate to Go instead of Python (`go`, `typescript`, `python`) |
| `migrate all` | Batch-migrate every method in the active graph sequentially |
| `migrate <method> --csv <path>` | Use an OpenRewrite `CallGraph.csv` for high-accuracy AST |
| `migrate <filepath> <method>` | Migrate by server-side path (local dev only) |

### General

| Command | Description |
|---------|-------------|
| `settings` | Set your own Groq API key, model, and target language (stored in browser localStorage) |
| `bundle` | Download a zip of all generated files from completed migrations in this session |
| `clear` | Clear terminal output |
| `help` | Show all commands |

**Recommended workflow:**

```
# 1. Index the whole codebase (builds Neo4j graph + stores source files)
flux in ~/sandbox ❯ ingest
[directory picker — select your src/ folder]
Indexing 47 files into Neo4j graph...
[✓] Graph built: 44 files, 27 unique methods indexed
    graph_id: graph-a1b2c3d4

# 2. Browse what got indexed
flux in ~/sandbox ❯ methods
27 methods indexed in graph-a1b2c3d4:
· authenticate  · checkBalance  · deposit  · login  · withdraw ...
→ run migrate <methodName> directly — no upload needed

# 3a. Migrate a single method (server resolves source file automatically)
flux in ~/sandbox ❯ migrate authenticate
[framework auto-detected: swing_java]
[pipeline streams: NEO4J_HEALTH → AST_DISCOVERY → LOGIC_EXTRACTION → ...]
SHADOW_VALIDATOR: PASS 2/2 tiers
→ AST Explorer: click Diff tab to compare Java ↔ Python, download files

# 3b. Or batch-migrate every method in one command
flux in ~/sandbox ❯ migrate all
Batch started: 27 methods. Results appear in history as each completes.
[1/27] ✓ authenticate → starting checkBalance…
[2/27] ✓ checkBalance → starting deposit…
...

# 4. Review results
flux in ~/sandbox ❯ history
✓ authenticate   Login.java   14:23:01
✓ checkBalance   Account.java 14:23:45
✗ withdraw       Withdraw.java 14:24:12  ← check parity tiers in AST Explorer

# 5. Optional: use your own Groq API key + model
flux in ~/sandbox ❯ settings
[modal opens — paste key, pick model]
```

**Note:** Framework is auto-detected from Java imports (`ofbiz`, `spring_boot`, `swing_java`). When a graph is active, `migrate <method>` works without uploading a file — the server resolves the source from its stored index. If the method isn't in the graph, the pipeline returns a clear error instead of hallucinating.

Or trigger a migration directly via curl:

```bash
# From a file already on the server
curl -N -X POST http://localhost:8000/api/migrate/stream \
  -H "Content-Type: application/json" \
  -d '{
    "file_path": "ofbiz-framework/applications/order/src/main/java/org/apache/ofbiz/order/shoppingcart/ShoppingCart.java",
    "target_method": "getGrandTotal"
  }'

# From raw Java source (deployed-friendly)
curl -N -X POST http://localhost:8000/api/migrate/stream \
  -H "Content-Type: application/json" \
  -d '{
    "file_content": "public class Foo { public int bar() { return 42; } }",
    "target_method": "bar"
  }'

# Skip Neo4j (code-only mode)
curl -N -X POST http://localhost:8000/api/migrate/stream \
  -H "Content-Type: application/json" \
  -d '{
    "file_path": "ShoppingCart.java",
    "target_method": "getGrandTotal",
    "neo4j_bypass": true
  }'

# OpenRewrite fast-path (high-accuracy AST from pre-generated CSV)
curl -N -X POST http://localhost:8000/api/migrate/stream \
  -H "Content-Type: application/json" \
  -d '{
    "file_path": "ShoppingCart.java",
    "target_method": "getGrandTotal",
    "call_graph_csv_path": "/path/to/CallGraph.csv"
  }'
```

---

## Deployment

### Frontend → Vercel

1. Push repo to GitHub
2. [vercel.com](https://vercel.com) → **New Project** → import the repo
3. Set **Root Directory**: `flux-workspace`
4. Add environment variable:
   ```
   NEXT_PUBLIC_API_BASE=https://your-backend.onrender.com
   ```
5. Deploy

### Backend → Render

FastAPI with SSE and LangGraph runs as a persistent process — not suitable for serverless. Use Render or Railway.

**Render setup:**

| Setting | Value |
|---------|-------|
| Runtime | Python 3.11 |
| Root Directory | *(leave blank)* |
| Build Command | `pip install -r requirements.txt` |
| Start Command | `cd flux-engine && python server.py` |

**Environment variables on Render:**

```
GROQ_API_KEY=gsk_...
ALLOWED_ORIGINS=https://your-app.vercel.app
NEO4J_URI=neo4j+s://xxxxxxxx.databases.neo4j.io
NEO4J_USERNAME=xxxxxxxx        ← instance ID from the AuraDB credential file
NEO4J_PASSWORD=your_aura_password
```

Render free tier sleeps after 15 min inactivity (30s cold start). Use the $7/mo plan to avoid sleep.

### Neo4j → AuraDB

See [Option C](#option-c--neo4j-auradb-cloud-required-for-deployed-apps) above.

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
├── ofbiz-framework/         # Migration source (Apache OFBiz Java)
├── .env.example             # Environment variable template — copy to .env
├── docker-compose.yml       # Neo4j + Postgres for local dev
└── requirements.txt
```

---

## Validation Tiers

**T1 — Schema probe:** Executes the generated function with a minimal payload. Checks return type is `dict` with `grand_total: float`. Fails fast on syntax errors.

**T3 — Golden fixtures:** Runs 7 fixtures from `baselines/getGrandTotal/`. Decimal-normalized comparison with tolerance. Known issue: fixtures with percentage adjustments currently fail due to LLM rounding differences.

**Shadow:** LLM's own generated test cases are cross-checked against the implementation. Catches hallucinated expected values.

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
| `POST` | `/api/ingest/directory` | Pre-ingest a directory of Java files into Neo4j; returns `graph_id` |
| `GET`  | `/api/graph/{graph_id}/methods` | List all method names indexed under a graph (used by `methods` command) |
| `GET`  | `/api/health` | Liveness probe |
| `GET`  | `/api/migrate/{id}/files` | List generated files for a completed migration |
| `GET`  | `/api/migrate/{id}/code/function` | Download generated pure function (`.py` / `.go` / `.ts` depending on `target_lang`) |
| `GET`  | `/api/migrate/{id}/code/service` | Download generated FastAPI service `.py` |
| `GET`  | `/api/migrate/bundle?ids=id1,id2` | Download a zip of all generated files for the given migration IDs |

**POST `/api/ingest/directory` body:**

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| `files` | array | required | `[{name: "File.java", content: "<source>"}]` |
| `framework` | string | `"ofbiz"` | Framework rules to apply during ingestion |
| `graph_id` | string | `null` | Reuse an existing graph namespace instead of creating a new one |

**POST `/api/migrate/stream` body:**

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| `file_path` | string | `""` | Java source path on the server (basename resolved automatically). Ignored if `file_content` is set |
| `file_content` | string | `null` | Raw Java/Groovy source code sent directly. Takes priority over `file_path`. Use this from the browser or deployed frontend |
| `target_method` | string | required | Method name to migrate. Must exist in the file — returns error immediately if not found |
| `source_lang` | string | `"java"` | Parser plugin (`java`, `groovy`) |
| `source_framework` | string | `"ofbiz"` | Framework rules (`ofbiz`, `swing_java`, `spring_boot`) |
| `neo4j_bypass` | bool | `false` | Skip Neo4j health gate; run code-only mode |
| `call_graph_csv_path` | string | `null` | Path to OpenRewrite `CallGraph.csv` for high-accuracy AST |
| `baseline_mode` | string | `"provisional"` | Validation oracle (`provisional`, `golden_file`, `approved`) |
| `graph_id` | string | `null` | Pre-built directory graph ID (from `/api/ingest/directory`). Skips re-ingestion and queries the existing graph |
| `groq_api_key` | string | `null` | User-supplied Groq API key. Overrides server `GROQ_API_KEY` for this request |
| `llm_model` | string | `null` | Groq model ID to use (e.g. `llama-3.3-70b-versatile`). Defaults to server auto-detect |
| `target_lang` | string | `"python"` | Output language: `python`, `go`, or `typescript` |

---

## Troubleshooting

**Server exits immediately** — `GROQ_API_KEY` missing or invalid. Check `.env`.

**Frontend can't reach backend** — set `NEXT_PUBLIC_API_BASE` in `flux-workspace/.env.local`. On Vercel, set it as an environment variable in the project settings.

**Neo4j health check fails** — three possible causes:
1. Neo4j not running locally → `docker-compose up -d neo4j`
2. Wrong credentials → check `NEO4J_USERNAME` and `NEO4J_PASSWORD` in `.env`
3. AuraDB instance paused → resume it at [console.neo4j.io](https://console.neo4j.io)

To bypass Neo4j and run anyway: pass `"neo4j_bypass": true` in the request body, or `--neo4j-bypass` in the CLI.

**`'methodName' returns void` error** — void methods and `main` are not migratable (no return value to translate). Run `methods` to see which methods are indexed (void methods are excluded at ingest time). Pick a method that computes and returns a value.

**`File not found` error in the UI** — the backend cannot find the Java file on its filesystem. On a deployed server, use the `upload` command in the terminal to load a local `.java` file — it is sent as raw content and does not need to exist on the server.

**javalang parse error in logs** — javalang supports Java 8 syntax only. For Java 9+ codebases, use `--call-graph-csv` with a pre-generated OpenRewrite `CallGraph.csv` to bypass the javalang parser.

**SSE hangs with no events** — check the server terminal for a Python traceback. Server sends heartbeats every 30s; silence beyond that means an internal crash.

**Groq model discovery slow on first request** — LLM init is lazy; the HTTP call fires on the first actual migration, not at server start. Cold start on first migration is normal (~1–2s extra).

**AuraDB instance paused** — free AuraDB instances pause after 3 days without a connection. Log in to [console.neo4j.io](https://console.neo4j.io), find your instance, click **Resume**. It takes ~30s to wake up.
