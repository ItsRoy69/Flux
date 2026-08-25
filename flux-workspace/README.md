# flux-workspace

macOS-style desktop UI for the Flux migration engine. Renders the Java→Python pipeline as a live, interactive desktop environment — floating windows, infinite canvas, SSE-driven progress.

**Stack:** Next.js 15 · React 19 · TypeScript · Tailwind CSS · Three.js

---

## What It Is

Not a dashboard. A simulated desktop OS where each migration stage (CLI input, AST graph, code output, parity harness) lives in its own draggable, resizable window. Pipeline state streams in real-time from the backend via Server-Sent Events and drives all UI state.

---

## Getting Started

```bash
npm install
npm run dev       # http://localhost:3000
```

Requires the backend (`flux-engine/server.py`) running on port 8000. Set `NEXT_PUBLIC_API_BASE` if the backend is elsewhere.

```bash
# flux-workspace/.env.local
NEXT_PUBLIC_API_BASE=http://localhost:8000
```

---

## Architecture

### Canvas

`FluxDesktop` — infinite pan/zoom canvas. Pan with Ctrl+drag or middle-mouse. Zoom with scroll wheel. Aurora gradient layers render behind all windows.

### Window System

`WindowManager` — React context acting as a window state machine. Tracks open/minimized/maximized state and z-index stack for all windows. Windows are connected by animated SVG curves (`WindowConnections`) that trace the pipeline flow: CLI → AST → Graph → Parity.

`FluxWindow` — individual window shell. Traffic-light controls (close/minimize/maximize), draggable title bar, resizable right/bottom edges, double-click to maximize.

### Apps (window contents)

| App | Window | Purpose |
|-----|--------|---------|
| `CliApp` | CLI | Terminal emulator — submit migration requests |
| `AstApp` | AST | AST call graph visualizer |
| `GraphApp` | Graph | 3D dependency graph (Three.js) |
| `ParityHarness` | Parity | Run T1/T3/Shadow validation tiers, view results |

### Pipeline State

`MigrationContext` (`src/components/lib/migration.tsx`) — React context that owns the SSE connection to `POST /api/migrate/stream`. Parses `node_update`, `migration_completed`, `migration_failed`, and `stream_end` events and exposes pipeline state to all components.

`DynamicIsland` — pill-shaped status indicator in the menu bar. Expands on active migration to show current node label and progress percentage. Collapses on idle.

---

## Project Structure

```
src/
├── app/
│   ├── page.tsx              entry point — MigrationProvider + FluxDesktop
│   ├── layout.tsx            root layout
│   ├── error.tsx             error boundary
│   └── docs/page.tsx         documentation page
├── components/
│   ├── desktop/
│   │   ├── FluxDesktop.tsx   infinite canvas + aurora
│   │   ├── WindowManager.tsx window state machine
│   │   ├── DynamicIsland.tsx pipeline progress pill
│   │   ├── FluxMenubar.tsx   top menu bar
│   │   ├── WindowConnections.tsx SVG pipeline connectors
│   │   ├── CliApp.tsx        CLI window
│   │   ├── AstApp.tsx        AST window
│   │   ├── GraphApp.tsx      Graph window (Three.js)
│   │   ├── ParityHarness.tsx Parity window
│   │   └── appRegistry.tsx   app metadata + factory
│   ├── windows/
│   │   ├── FluxWindow.tsx    draggable/resizable window
│   │   └── types.ts          window TypeScript types
│   └── ui/
│       ├── liquid-glass.tsx       frosted glass base
│       ├── liquid-glass-card.tsx  glass card component
│       └── floating-dock.tsx     bottom dock
└── lib/
    └── utils.ts              Tailwind class helpers
```

---

## SSE Event Contract

The frontend consumes these events from `POST /api/migrate/stream`:

| Event | Payload | Triggers |
|-------|---------|----------|
| `migration_started` | `{run_id}` | opens windows, resets state |
| `node_update` | `{node, status, data}` | updates window for that node |
| `migration_completed` | `{result}` | final state, enables parity |
| `migration_failed` | `{error}` | error state, DynamicIsland red |
| `stream_end` | — | closes SSE connection |

Heartbeat comment sent every 30s to keep the connection alive.
