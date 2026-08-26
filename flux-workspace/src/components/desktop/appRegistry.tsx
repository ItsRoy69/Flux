"use client";

import React from "react";
import {
  IconTerminal2,
  IconBraces,
  IconTopologyStar3,
  IconScaleOutline,
} from "@tabler/icons-react";
import type { WindowDefinition } from "@/components/windows/types";

import { CliApp } from "./CliApp";
import { AstApp } from "./AstApp";
import { GraphApp } from "./GraphApp";
import { ParityHarness } from "./ParityHarness";

// ── Application definition ──
export interface FluxApp {
  id: string;
  title: string;
  icon: React.ReactNode;
  defaultWidth: number;
  defaultHeight: number;
  defaultPosition: { x: number; y: number };
  content: React.ReactNode;
}

// ── Helper: create a WindowDefinition from an app ──
export function appToWindowDef(app: FluxApp): WindowDefinition {
  return {
    id: app.id,
    title: app.title,
    initialPosition: app.defaultPosition,
    initialWidth: app.defaultWidth,
    initialHeight: app.defaultHeight,
    content: app.content,
  };
}

// ── Registered applications ──
export const appRegistry: FluxApp[] = [
  {
    id: "cli",
    title: "Flux CLI",
    icon: (
      <IconTerminal2 className="h-full w-full text-zinc-300 hover:text-white transition-colors" />
    ),
    defaultWidth: 700,
    defaultHeight: 500,
    defaultPosition: { x: 48, y: 48 },
    content: <CliApp />,
  },
  {
    id: "ast",
    title: "Code Structure",
    icon: (
      <IconBraces className="h-full w-full text-zinc-300 hover:text-white transition-colors" />
    ),
    defaultWidth: 720,
    defaultHeight: 500,
    defaultPosition: { x: 200, y: 80 },
    content: <AstApp />,
  },
  {
    id: "graph",
    title: "Knowledge Graph",
    icon: (
      <IconTopologyStar3 className="h-full w-full text-zinc-300 hover:text-white transition-colors" />
    ),
    defaultWidth: 720,
    defaultHeight: 500,
    defaultPosition: { x: 360, y: 100 },
    content: <GraphApp />,
  },
  {
    id: "parity",
    title: "Migration Validator",
    icon: (
      <IconScaleOutline className="h-full w-full text-zinc-300 hover:text-white transition-colors" />
    ),
    defaultWidth: 880,
    defaultHeight: 560,
    defaultPosition: { x: 180, y: 56 },
    content: <ParityHarness />,
  },
];

// ── Lookup helper ──
export function getAppById(id: string): FluxApp | undefined {
  return appRegistry.find((app) => app.id === id);
}
