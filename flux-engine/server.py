"""
server.py — FastAPI SSE bridge for the Flux LangGraph pipeline.

Exposes the existing flux_pipeline via Server-Sent Events so the
Sandbox frontend can stream real migration progress without any mock data.
"""

import asyncio
import os
import sys
import json
import uuid
import re
import time
import tempfile
import traceback
import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse, FileResponse
from pydantic import BaseModel, Field

engine_path = os.path.abspath(os.path.join(os.path.dirname(__file__)))
if engine_path not in sys.path:
    sys.path.insert(0, engine_path)

from dotenv import load_dotenv
load_dotenv(os.path.join(os.path.dirname(__file__), '..', '.env'))

print(
    "Flux engine starting. Users must supply their own API key via the Flux CLI settings.",
    file=sys.stderr,
)

from core.graph import flux_pipeline

_executor = ThreadPoolExecutor(max_workers=4)

# ── In-memory file registry (migration_id → {function: path, service: path}) ──
_generated_files: dict[str, dict[str, str]] = {}
_generated_files_lock = threading.Lock()
_generated_dir = os.path.join(os.path.dirname(__file__), "generated")


def _rebuild_generated_files_index() -> None:
    """Rebuild the in-memory file registry by scanning the generated/ directory on startup."""
    if not os.path.exists(_generated_dir):
        return
    _fn_suffixes = ("_function.py", "_function.go", "_function.ts")
    _svc_suffixes = ("_service.py", "_service.go", "_service.ts")
    try:
        for entry in os.scandir(_generated_dir):
            if not entry.is_dir() or not entry.name.startswith("mig-"):
                continue
            files: dict[str, str] = {}
            for f in os.scandir(entry.path):
                if any(f.name.endswith(s) for s in _fn_suffixes):
                    files["function"] = f.path
                elif any(f.name.endswith(s) for s in _svc_suffixes):
                    files["service"] = f.path
            if files:
                with _generated_files_lock:
                    _generated_files[entry.name] = files
    except OSError:
        pass

_rebuild_generated_files_index()


def _save_generated_files(migration_id: str, state_update: dict, target_method: str, target_lang: str = "python") -> None:
    safe_name = target_method.replace("<", "").replace(">", "").replace("-", "_")
    ext = {"go": ".go", "typescript": ".ts"}.get(target_lang, ".py")
    out_dir = os.path.join(_generated_dir, migration_id)
    os.makedirs(out_dir, exist_ok=True)
    saved: dict[str, str] = {}

    if state_update.get("pure_function_source"):
        path = os.path.join(out_dir, f"{safe_name}_function{ext}")
        with open(path, "w", encoding="utf-8") as f:
            f.write(state_update["pure_function_source"])
        saved["function"] = path

    if state_update.get("wrapped_service_source"):
        path = os.path.join(out_dir, f"{safe_name}_service{ext}")
        with open(path, "w", encoding="utf-8") as f:
            f.write(state_update["wrapped_service_source"])
        saved["service"] = path

    if saved:
        with _generated_files_lock:
            _generated_files[migration_id] = saved


app = FastAPI(title="Flux Pipeline Server", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=os.environ.get("ALLOWED_ORIGINS", "http://localhost:3000").split(","),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


_MAX_FILE_CONTENT = 500_000   # 500 KB per file
_MAX_INGEST_FILES = 200       # max files per ingest batch


class IngestDirectoryRequest(BaseModel):
    files: list[dict] = Field(..., max_length=_MAX_INGEST_FILES)
    framework: str = "ofbiz"
    graph_id: str | None = Field(None, max_length=64)


class MigrateRequest(BaseModel):
    file_path: str = Field("", max_length=1024)
    file_content: str | None = Field(None, max_length=_MAX_FILE_CONTENT)
    target_method: str = Field(..., max_length=256)
    baseline_mode: str = "provisional"
    source_lang: str = "java"
    source_framework: str = "ofbiz"
    neo4j_bypass: bool = False
    call_graph_csv_path: str | None = None
    groq_api_key: str | None = None   # user-supplied API key for the selected provider
    llm_provider: str | None = None   # "groq" | "anthropic" | "openai" | "mistral" | "deepseek"
    llm_model: str | None = None      # user-selected model ID (e.g. "llama-3.3-70b-versatile")
    graph_id: str | None = None       # pre-built directory graph; skips re-ingestion when set
    target_lang: str = "python"        # output language: "python" | "go" | "typescript"


def _sse_event(event: str, data: dict) -> str:
    """Format a single SSE event string."""
    payload = json.dumps(data, default=str)
    return f"event: {event}\ndata: {payload}\n\n"


def _detect_framework(java_code: str) -> str:
    """Infer source framework from import statements."""
    if "org.apache.ofbiz" in java_code:
        return "ofbiz"
    if "org.springframework" in java_code:
        return "spring_boot"
    if "javax.swing" in java_code or "java.awt" in java_code:
        return "swing_java"
    return "ofbiz"  # default


def _extract_java_method(java_code: str, method_name: str) -> str:
    """Extract a single method from a Java source file."""
    pattern = re.compile(
        rf"(public|protected|private|static|\s)+[\w\<\>\[\]]+\s+{method_name}\s*\("
    )
    match = pattern.search(java_code)
    if not match:
        return java_code

    start_idx = match.start()
    brace_start = java_code.find("{", start_idx)
    if brace_start == -1:
        return java_code

    brace_count = 0
    end_idx = -1
    in_string = False
    in_char = False
    in_line_comment = False
    in_block_comment = False
    i = brace_start
    while i < len(java_code):
        ch = java_code[i]
        if in_line_comment:
            if ch == "\n":
                in_line_comment = False
        elif in_block_comment:
            if ch == "*" and i + 1 < len(java_code) and java_code[i + 1] == "/":
                in_block_comment = False
                i += 1
        elif in_string:
            if ch == "\\":
                i += 1  # skip escaped char
            elif ch == '"':
                in_string = False
        elif in_char:
            if ch == "\\":
                i += 1  # skip escaped char (e.g. '\{')
            elif ch == "'":
                in_char = False
        else:
            if ch == "/" and i + 1 < len(java_code):
                if java_code[i + 1] == "/":
                    in_line_comment = True
                elif java_code[i + 1] == "*":
                    in_block_comment = True
                    i += 1
            elif ch == '"':
                in_string = True
            elif ch == "'":
                in_char = True
            elif ch == "{":
                brace_count += 1
            elif ch == "}":
                brace_count -= 1
                if brace_count == 0:
                    end_idx = i
                    break
        i += 1

    if end_idx != -1:
        return java_code[start_idx : end_idx + 1].strip()
    return java_code


_SAFE_EXTENSIONS = {".java", ".groovy", ".kt"}
_SAFE_SOURCE_SUBDIRS = ("ofbiz-framework", "src", "generated", "tests", "examples", "samples", "demo")

def _resolve_file_path(file_path: str) -> str:
    """Resolve file_path to an absolute path within the safe source tree.

    Only resolves files with safe extensions (.java, .groovy, .kt).
    Never walks outside designated source directories — prevents path-traversal
    attacks where a crafted basename could match .env or server.py.
    """
    repo_root = os.path.realpath(os.path.dirname(engine_path))

    basename = os.path.basename(file_path)
    # Reject anything that's not a source file
    if not any(basename.endswith(ext) for ext in _SAFE_EXTENSIONS):
        return file_path  # will fail with "File not found"

    # 1. As-is (already absolute or correct relative path)
    if os.path.exists(file_path):
        real = os.path.realpath(file_path)
        if real.startswith(repo_root + os.sep) or real.startswith(
            os.path.realpath(_generated_dir) + os.sep
        ):
            return real

    # 2. Relative to repo root
    candidate = os.path.join(repo_root, file_path)
    if os.path.exists(candidate):
        return os.path.realpath(candidate)

    # 3. Recursive search — only within allowlisted subdirectories
    _skip = {'node_modules', '__pycache__', 'target', 'build', '.venv', 'venv', '.git'}
    safe_roots = [
        os.path.join(repo_root, sub)
        for sub in _SAFE_SOURCE_SUBDIRS
    ]
    safe_roots.append(os.path.realpath(_generated_dir))
    for search_root in safe_roots:
        if not os.path.isdir(search_root):
            continue
        for root, dirs, files in os.walk(search_root):
            dirs[:] = [d for d in dirs if d not in _skip and not d.startswith('.')]
            if basename in files:
                return os.path.join(root, basename)

    return file_path  # unchanged — will fail with "File not found" below


_CODE_KEYS = {"pure_function_source", "candidate_source", "generated_python", "wrapped_service_source"}

def _safe_state_snapshot(state_update: dict) -> dict:
    """Create a JSON-serializable snapshot of the state update.
    Truncates very large string fields to keep SSE payloads manageable.
    Code output fields get a larger limit so the UI can display them without a round-trip."""
    safe = {}
    for key, value in state_update.items():
        if isinstance(value, str):
            limit = 51200 if key in _CODE_KEYS else 5000
            if len(value) > limit:
                safe[key] = value[:limit] + f"[TRUNCATED at {limit} chars]"
            else:
                safe[key] = value
        elif isinstance(value, dict):
            safe[key] = value
        elif isinstance(value, list):
            safe[key] = value
        elif isinstance(value, (bool, int, float, type(None))):
            safe[key] = value
        else:
            safe[key] = str(value)
    return safe


@app.get("/api/health")
async def health():
    return {"status": "ok"}


def _sanitize_graph_id(graph_id: str) -> str:
    """Strip any characters that could enable path traversal."""
    return re.sub(r"[^a-z0-9\-]", "", graph_id.lower())


@app.get("/api/graph/{graph_id}/methods")
async def get_graph_methods(graph_id: str):
    """Return all method names indexed under this graph_id, sorted alphabetically."""
    graph_id = _sanitize_graph_id(graph_id)
    if not graph_id:
        raise HTTPException(status_code=400, detail="Invalid graph_id")
    from neo4j import GraphDatabase as _GDB
    uri      = os.getenv("NEO4J_URI",      "bolt://localhost:7687")
    user     = os.getenv("NEO4J_USERNAME", "neo4j")
    password = os.environ.get("NEO4J_PASSWORD", "")
    driver = None
    try:
        driver = _GDB.driver(uri, auth=(user, password))
        with driver.session() as session:
            result = session.run(
                "MATCH (s:Service {migration_id: $mid, declared: true}) RETURN s.name AS name ORDER BY s.name",
                mid=graph_id,
            )
            names = [r["name"] for r in result]
        return {"graph_id": graph_id, "methods": names, "count": len(names)}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
    finally:
        if driver:
            driver.close()


@app.get("/api/migrate/bundle")
async def bundle_migrations(ids: str):
    """
    Create a zip of all generated files for the given comma-separated migration IDs.
    Usage: GET /api/migrate/bundle?ids=mig-abc1,mig-abc2
    """
    import zipfile
    import io as _io
    from fastapi.responses import Response as _Resp

    requested = [i.strip() for i in ids.split(",") if i.strip()]
    buf = _io.BytesIO()
    added = 0
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        with _generated_files_lock:
            snapshot = dict(_generated_files)
        for mid in requested:
            files = snapshot.get(mid, {})
            for file_type, path in files.items():
                if path and os.path.exists(path):
                    arcname = f"{mid}/{os.path.basename(path)}"
                    zf.write(path, arcname)
                    added += 1
    if not added:
        raise HTTPException(status_code=404, detail="No generated files found for the given migration IDs.")
    buf.seek(0)
    return _Resp(
        content=buf.read(),
        media_type="application/zip",
        headers={"Content-Disposition": "attachment; filename=flux_bundle.zip"},
    )


@app.post("/api/ingest/directory")
async def ingest_directory(request: IngestDirectoryRequest):
    """
    Pre-ingest a directory of Java/Groovy files into Neo4j under a shared graph_id.
    Returns the graph_id for use in subsequent /api/migrate/stream calls.
    """
    raw_gid = request.graph_id or f"graph-{uuid.uuid4().hex[:8]}"
    graph_id = _sanitize_graph_id(raw_gid) or f"graph-{uuid.uuid4().hex[:8]}"

    loop = asyncio.get_running_loop()

    def _ingest_all():
        import javalang as _jl
        from parsers.ast_ingester import ingest_all_methods
        from neo4j import GraphDatabase as _GDB

        graph_store_dir = os.path.join(_generated_dir, "graphs", graph_id)
        os.makedirs(graph_store_dir, exist_ok=True)

        method_to_file: dict[str, str] = {}
        files_ok = 0
        files_skipped = 0

        for file_info in request.files:
            name = file_info.get("name", "file.java")
            content = file_info.get("content", "")
            if not content.strip():
                files_skipped += 1
                continue
            if len(content) > _MAX_FILE_CONTENT:
                print(f"[!] Skipping {name}: exceeds {_MAX_FILE_CONTENT // 1000}KB limit")
                files_skipped += 1
                continue

            safe_name = re.sub(r"[^\w.\-]", "_", name)
            store_path = os.path.join(graph_store_dir, safe_name)
            if os.path.exists(store_path):
                base, ext_part = os.path.splitext(safe_name)
                i = 1
                while os.path.exists(store_path):
                    store_path = os.path.join(graph_store_dir, f"{base}_{i}{ext_part}")
                    i += 1

            try:
                with open(store_path, "w", encoding="utf-8") as f:
                    f.write(content)

                count = ingest_all_methods(store_path, request.framework, graph_id)
                if count > 0:
                    files_ok += 1
                    try:
                        tree = _jl.parse.parse(content)
                        for _, node in tree.filter(_jl.tree.MethodDeclaration):
                            if node.name not in method_to_file:
                                method_to_file[node.name] = store_path
                    except Exception:
                        pass
                else:
                    files_skipped += 1
            except Exception as e:
                print(f"[!] Ingest failed for {name}: {e}")
                files_skipped += 1

        index_path = os.path.join(graph_store_dir, "index.json")
        with open(index_path, "w") as f:
            json.dump({"method_to_file": method_to_file}, f)

        uri      = os.getenv("NEO4J_URI",      "bolt://localhost:7687")
        user     = os.getenv("NEO4J_USERNAME", "neo4j")
        password = os.environ.get("NEO4J_PASSWORD", "")
        unique_count = len(method_to_file)
        _neo_driver = None
        try:
            _neo_driver = _GDB.driver(uri, auth=(user, password))
            with _neo_driver.session() as session:
                rec = session.run(
                    "MATCH (s:Service {migration_id: $mid}) RETURN count(s) AS n",
                    mid=graph_id,
                ).single()
                if rec:
                    unique_count = rec["n"]
        except Exception:
            pass
        finally:
            if _neo_driver:
                _neo_driver.close()

        return files_ok, files_skipped, unique_count

    files_ok, files_skipped, unique_count = await loop.run_in_executor(_executor, _ingest_all)
    return {
        "graph_id": graph_id,
        "files_ingested": files_ok,
        "files_skipped": files_skipped,
        "methods_indexed": unique_count,
    }


@app.post("/api/migrate/stream")
async def migrate_stream(request: MigrateRequest):
    """
    Starts a REAL Flux migration and streams pipeline events via SSE.
    Uses the existing flux_pipeline.stream() from LangGraph.
    """

    async def event_generator():
        migration_id = f"mig-{uuid.uuid4().hex[:8]}"
        now = datetime.now(timezone.utc).isoformat()
        temp_file_path: str | None = None

        try:
            # ── Validate user-supplied API key is present ──
            if not request.groq_api_key or not request.groq_api_key.strip():
                yield _sse_event("error", {
                    "migration_id": migration_id,
                    "error": "No API key provided. Open settings in the Flux CLI and add your API key.",
                    "timestamp": now,
                })
                return

            # ── Resolve file: uploaded content → graph lookup → file_path ──
            if request.file_content:
                ext = ".groovy" if (request.source_lang or "java").lower() == "groovy" else ".java"
                os.makedirs(_generated_dir, exist_ok=True)
                fd, resolved_path = tempfile.mkstemp(suffix=ext, dir=_generated_dir)
                try:
                    os.write(fd, request.file_content.encode("utf-8"))
                finally:
                    os.close(fd)
                temp_file_path = resolved_path
            elif request.graph_id and not request.file_path:
                # Graph-only mode — look up which stored file contains the target method
                graph_store_dir = os.path.join(_generated_dir, "graphs", request.graph_id)
                index_path = os.path.join(graph_store_dir, "index.json")
                if not os.path.exists(index_path):
                    yield _sse_event("error", {
                        "migration_id": migration_id,
                        "error": f"Graph '{request.graph_id}' not found on server. Run `ingest` again.",
                        "timestamp": now,
                    })
                    return
                try:
                    with open(index_path) as _f:
                        _idx = json.load(_f)
                except (json.JSONDecodeError, OSError) as _je:
                    yield _sse_event("error", {
                        "migration_id": migration_id,
                        "error": f"Graph index corrupted for '{request.graph_id}'. Run `ingest` again. ({_je})",
                        "timestamp": now,
                    })
                    return
                resolved_path = _idx.get("method_to_file", {}).get(request.target_method)
                if not resolved_path or not os.path.exists(resolved_path):
                    yield _sse_event("error", {
                        "migration_id": migration_id,
                        "error": f"Method '{request.target_method}' not found in graph '{request.graph_id}'. Run `methods` to see available methods.",
                        "timestamp": now,
                    })
                    return
            else:
                resolved_path = _resolve_file_path(request.file_path)
                if not os.path.exists(resolved_path):
                    yield _sse_event("error", {
                        "migration_id": migration_id,
                        "error": f"File not found: {request.file_path}",
                        "timestamp": now,
                    })
                    return

            # ── Read and extract Java method ──
            try:
                with open(resolved_path, "r", encoding="utf-8", errors="replace") as f:
                    full_java_code = f.read()
            except Exception as e:
                yield _sse_event("error", {
                    "migration_id": migration_id,
                    "error": f"Failed to read file: {str(e)}",
                    "timestamp": now,
                })
                return

            # Validate method exists before handing to LLM
            method_exists = re.search(
                rf"(?:public|protected|private|static|final|\s)+[\w\<\>\[\]]+\s+{re.escape(request.target_method)}\s*\(",
                full_java_code,
            )
            if not method_exists:
                file_label = os.path.basename(resolved_path) if resolved_path else (request.file_path or "uploaded file")
                yield _sse_event("error", {
                    "migration_id": migration_id,
                    "error": f"Method '{request.target_method}' not found in {file_label}. Check the method name and try again.",
                    "timestamp": now,
                })
                return

            # ── Guard: void methods and main() have no return value — can't be migrated ──
            void_pattern = re.search(
                rf"(?:(?:public|protected|private|static|final|synchronized|native|abstract|strictfp)\s+)*\bvoid\b\s+{re.escape(request.target_method)}\s*\(",
                full_java_code,
            )
            if void_pattern or request.target_method == "main":
                file_label = os.path.basename(resolved_path) if resolved_path else "file"
                yield _sse_event("error", {
                    "migration_id": migration_id,
                    "error": (
                        f"'{request.target_method}' returns void — no output to migrate. "
                        "Choose a method that computes and returns a value. "
                        "Run `methods` to see all indexed methods."
                    ),
                    "timestamp": now,
                })
                return

            java_code = _extract_java_method(full_java_code, request.target_method)

            # ── Auto-detect framework from imports when caller uses default ──
            source_framework = request.source_framework
            if source_framework == "ofbiz":
                source_framework = _detect_framework(full_java_code)

            # ── Detect Golden Fixtures ──
            baseline_mode = request.baseline_mode
            manifest_path = os.path.join(engine_path, "tests", "baselines", request.target_method, "_manifest.json")
            if os.path.exists(manifest_path):
                baseline_mode = "golden_file"

            # ── Build the initial state (same shape as CLI) ──
            _tl = request.target_lang or "python"
            _target_framework = "express" if _tl == "typescript" else "go" if _tl == "go" else "fastapi"
            initial_state = {
                "migration_id": migration_id,
                "file_path": resolved_path,
                "target_method": request.target_method,
                "java_code": java_code,
                "source_lang": request.source_lang,
                "source_framework": source_framework,
                "target_framework": _target_framework,
                "neo4j_bypass": request.neo4j_bypass,
                "call_graph_csv_path": request.call_graph_csv_path,
                "groq_api_key": request.groq_api_key or None,
                "llm_provider": request.llm_provider or "groq",
                "llm_model": request.llm_model or None,
                "graph_id": request.graph_id or None,
                "target_lang": request.target_lang,
                "test_payload": {},
                "expected_legacy_output": {},
                "formula_ir": None,
                "pure_function_source": None,
                "wrapped_service_source": None,
                "candidate_source": None,
                "test_cases": None,
                "baseline_mode": baseline_mode,
                "baseline_command": None,
                "validation_results": None,
                "parity_report": None,
                "retry_count": 0,
            }

            # ── Emit migration_started ──
            yield _sse_event("migration_started", {
                "migration_id": migration_id,
                "file_path": resolved_path,
                "target_method": request.target_method,
                "detected_framework": source_framework,
                "timestamp": now,
            })

            # ── Echo source so frontend can show diff view ──
            _SOURCE_ECHO_LIMIT = 50_000
            yield _sse_event("source_echo", {
                "migration_id": migration_id,
                "java_source": full_java_code[:_SOURCE_ECHO_LIMIT] + (
                    "\n[TRUNCATED — source exceeds 50KB]" if len(full_java_code) > _SOURCE_ECHO_LIMIT else ""
                ),
                "timestamp": now,
            })

            # ── Stream the REAL pipeline (runs in a thread to avoid blocking the event loop) ──
            loop = asyncio.get_running_loop()
            queue: asyncio.Queue = asyncio.Queue()

            def _run_pipeline():
                try:
                    for chunk in flux_pipeline.stream(initial_state):
                        loop.call_soon_threadsafe(queue.put_nowait, ("chunk", chunk))
                except Exception as exc:
                    loop.call_soon_threadsafe(queue.put_nowait, ("error", exc))
                finally:
                    loop.call_soon_threadsafe(queue.put_nowait, ("done", None))

            loop.run_in_executor(_executor, _run_pipeline)

            last_heartbeat = time.monotonic()
            _validation_passed: bool | None = None
            _last_parity_report = None
            _wrapper_done = False
            _arch_retry_count = 0  # tracks retry_count from architecture_agent node
            try:
                while True:
                    try:
                        kind, item = await asyncio.wait_for(queue.get(), timeout=300)
                    except asyncio.TimeoutError:
                        yield _sse_event("error", {
                            "migration_id": migration_id,
                            "error": "Pipeline timed out after 5 minutes with no progress.",
                            "timestamp": datetime.now(timezone.utc).isoformat(),
                        })
                        return
                    if kind == "done":
                        break
                    if kind == "error":
                        ts = datetime.now(timezone.utc).isoformat()
                        yield _sse_event("error", {
                            "migration_id": migration_id,
                            "error": str(item),
                            "traceback": traceback.format_exc(),
                            "timestamp": ts,
                        })
                        return
                    chunk = item
                    ts = datetime.now(timezone.utc).isoformat()

                    # LangGraph stream v1 yields dict of {node_name: state_update}
                    for node_name, state_update in chunk.items():
                        safe_update = _safe_state_snapshot(state_update)

                        yield _sse_event("node", {
                            "migration_id": migration_id,
                            "node": node_name,
                            "timestamp": ts,
                            "state": safe_update,
                        })

                        now_mono = time.monotonic()
                        if now_mono - last_heartbeat >= 30:
                            yield ": heartbeat\n\n"
                            last_heartbeat = now_mono

                        # Track retry count so we can suppress intermediate failures
                        if node_name == "architecture_agent":
                            _arch_retry_count = state_update.get("retry_count", _arch_retry_count)

                        # Track validation result
                        if state_update.get("validation_passed") is True:
                            _validation_passed = True
                            _last_parity_report = state_update.get("parity_report")
                        elif state_update.get("validation_passed") is False:
                            _validation_passed = False
                            # Suppress intermediate failure events during the retry loop.
                            # Only emit migration_failed for terminal failures:
                            #   - non-validator nodes (neo4j_health_check, ast_context_node)
                            #   - validator at max retries (retry_count >= 3)
                            _is_terminal = node_name != "validator" or _arch_retry_count >= 3
                            if _is_terminal:
                                ts2 = datetime.now(timezone.utc).isoformat()
                                yield _sse_event("migration_failed", {
                                    "migration_id": migration_id,
                                    "timestamp": ts2,
                                    "validation_passed": False,
                                    "error": state_update.get("validation_feedback") or "Validation failed",
                                    "parity_report": state_update.get("parity_report"),
                                })

                        if node_name == "wrapper":
                            _wrapper_done = True
                            _save_generated_files(migration_id, state_update, request.target_method, request.target_lang)

                        # Emit migration_completed only after wrapper node confirms output exists
                        if _validation_passed and _wrapper_done:
                            ts2 = datetime.now(timezone.utc).isoformat()
                            yield _sse_event("migration_completed", {
                                "migration_id": migration_id,
                                "timestamp": ts2,
                                "validation_passed": True,
                                "parity_report": _last_parity_report,
                            })
                            _wrapper_done = False  # prevent double-emit if stream continues

            except (KeyboardInterrupt, SystemExit):
                raise
            except (ValueError, RuntimeError) as e:
                ts = datetime.now(timezone.utc).isoformat()
                yield _sse_event("error", {
                    "migration_id": migration_id,
                    "error": str(e),
                    "traceback": traceback.format_exc(),
                    "timestamp": ts,
                })
                return
            except Exception as e:
                ts = datetime.now(timezone.utc).isoformat()
                yield _sse_event("error", {
                    "migration_id": migration_id,
                    "error": str(e),
                    "traceback": traceback.format_exc(),
                    "timestamp": ts,
                })
                return

            yield _sse_event("stream_end", {
                "migration_id": migration_id,
                "timestamp": datetime.now(timezone.utc).isoformat(),
            })

        finally:
            if temp_file_path:
                try:
                    os.unlink(temp_file_path)
                except OSError:
                    pass

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


# ── Generated code retrieval ──
@app.get("/api/migrate/{migration_id}/files")
async def list_generated_files(migration_id: str):
    """Return paths and metadata for files generated in a migration run."""
    with _generated_files_lock:
        files = _generated_files.get(migration_id)
    if files is None:
        raise HTTPException(status_code=404, detail=f"No generated files for migration '{migration_id}'")
    return {
        "migration_id": migration_id,
        "files": {k: os.path.basename(v) for k, v in files.items()},
    }


@app.get("/api/migrate/{migration_id}/code/{file_type}")
async def download_generated_file(migration_id: str, file_type: str):
    """Download a specific generated file (function | service)."""
    with _generated_files_lock:
        files = _generated_files.get(migration_id)
    if files is None:
        raise HTTPException(status_code=404, detail=f"No generated files for migration '{migration_id}'")
    files = dict(files)
    if file_type not in files:
        raise HTTPException(status_code=404, detail=f"File type '{file_type}' not found. Available: {list(files.keys())}")
    path = files[file_type]
    if not os.path.exists(path):
        raise HTTPException(status_code=410, detail="File was deleted from disk.")
    ext_mime = {".go": "text/x-go", ".ts": "application/typescript"}.get(os.path.splitext(path)[1], "text/x-python")
    return FileResponse(path, media_type=ext_mime, filename=os.path.basename(path))


# ── Main entry point ──
if __name__ == "__main__":
    import uvicorn
    uvicorn.run("server:app", host="0.0.0.0", port=8000, reload=False)
