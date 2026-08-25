"use client";

import React, { useRef, useMemo, useState, useCallback, useEffect, Component, ReactNode } from 'react';

class DockErrorBoundary extends Component<{ children: ReactNode }, { errored: boolean }> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { errored: false };
  }
  static getDerivedStateFromError() {
    return { errored: true };
  }
  render() {
    if (this.state.errored) return null;
    return this.props.children;
  }
}
import { FluxMenubar } from './FluxMenubar';
import { WindowManager, useWindowManager } from './WindowManager';
import { FloatingDock } from '@/components/ui/floating-dock';
import { appRegistry, appToWindowDef, getAppById } from './appRegistry';
import { getWindowState } from '@/components/windows/types';
import { DynamicIsland } from './DynamicIsland';

// ── Canvas pan offset state ──
interface PanState {
  x: number;
  y: number;
}

function DockContainer() {
  const { windows, actions } = useWindowManager();

  // Auto-open CLI on first load if no windows are open
  useEffect(() => {
    if (windows.length === 0) {
      const cli = getAppById('cli');
      if (cli) actions.launchApp(appToWindowDef(cli));
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Listen for menu-dispatched app-open events
  useEffect(() => {
    const handler = (e: Event) => {
      const { appId } = (e as CustomEvent).detail;
      const app = getAppById(appId);
      if (app) actions.launchApp(appToWindowDef(app));
    };
    const closeAll = () => {
      windows.forEach(w => actions.closeWindow(w.id));
    };
    window.addEventListener('flux:open-app', handler);
    window.addEventListener('flux:close-all', closeAll);
    return () => {
      window.removeEventListener('flux:open-app', handler);
      window.removeEventListener('flux:close-all', closeAll);
    };
  }, [actions, windows]);

  const maxZIndex = windows.length > 0
    ? Math.max(...windows.map(w => w.zIndex))
    : -1;

  const dockItems = useMemo(() => {
    const activeAppIds = ['cli', 'ast', 'graph', 'parity'];

    return activeAppIds.flatMap(appId => {
      const app = getAppById(appId);
      if (!app) return [];

      const state = getWindowState(windows, appId);
      const isFocused = (state === 'normal' || state === 'maximized') &&
        windows.find(w => w.id === appId)?.zIndex === maxZIndex;

      const showIndicator = state !== 'closed' && state !== 'not-open';
      const indicatorClass = isFocused
        ? "w-1 h-1 rounded-full"
        : "w-1 h-1 rounded-full opacity-40";
      const indicatorStyle = isFocused
        ? { background: '#00E5FF', boxShadow: '0 0 6px rgba(0,229,255,0.9)' }
        : { background: '#4a90a4' };

      return [{
        title: app.title,
        href: "#",
        onClick: (e: React.MouseEvent) => {
          e.preventDefault();
          actions.launchApp(appToWindowDef(app));
        },
        icon: (
          <div className="relative flex items-center justify-center h-full w-full">
            {app.icon}
            {showIndicator && (
              <div className={`absolute -bottom-3 left-1/2 -translate-x-1/2 transition-all duration-200 ${indicatorClass}`} style={indicatorStyle} />
            )}
          </div>
        ),
      }];
    });
  }, [windows, actions, maxZIndex]);

  return (
    <div className="absolute bottom-5 left-1/2 -translate-x-1/2 z-50">
      <FloatingDock
        items={dockItems}
        desktopClassName=""
      />
    </div>
  );
}

export function FluxDesktop() {
  const desktopRef = useRef<HTMLDivElement>(null);
  const [pan, setPan] = useState<PanState>({ x: 0, y: 0 });
  const [zoom, setZoom] = useState<number>(1);
  const isPanning = useRef(false);
  const panStart = useRef({ mx: 0, my: 0, px: 0, py: 0 });
  const [isPanningVisual, setIsPanningVisual] = useState(false);

  // Handle zoom via wheel event
  useEffect(() => {
    const el = desktopRef.current;
    if (!el) return;

    const handleWheel = (e: WheelEvent) => {
      // Allow zooming with Ctrl/Cmd or normal scroll depending on preference, but here we'll just use any wheel event on the desktop background
      const target = e.target as HTMLElement;
      const isWindow = target.closest('[data-window]');
      // If we're scrolling inside a window, let it scroll normally unless Ctrl is pressed
      if (isWindow && !e.ctrlKey && !e.metaKey) return;

      e.preventDefault();

      setZoom(prevZoom => {
        // Adjust zoom speed — clamp deltaY to [-100,100] for cross-OS consistency
        const clampedDelta = Math.max(-100, Math.min(100, e.deltaY));
        const zoomDelta = clampedDelta * -0.002;
        const newZoom = prevZoom + zoomDelta;
        // Clamp between 0.2 and 2.0
        return Math.min(Math.max(newZoom, 0.2), 2.0);
      });
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, []);

  // Middle-mouse or space+drag to pan the infinite canvas
  const onDesktopPointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    // Only pan on middle mouse (button 1) or if clicking bare desktop (not a window)
    const target = e.target as HTMLElement;
    const isWindow = target.closest('[data-window]');
    const isDock = target.closest('[data-dock]');
    const isMenubar = target.closest('[data-menubar]');
    if (isWindow || isDock || isMenubar) return;

    // Middle mouse or Ctrl+left-drag to pan (standard UX)
    if (e.button === 1 || (e.ctrlKey && e.button === 0)) {
      e.preventDefault();
      isPanning.current = true;
      setIsPanningVisual(true);
      panStart.current = { mx: e.clientX, my: e.clientY, px: pan.x, py: pan.y };

      const onMove = (ev: PointerEvent) => {
        if (!isPanning.current) return;
        const dx = ev.clientX - panStart.current.mx;
        const dy = ev.clientY - panStart.current.my;
        setPan({ x: panStart.current.px + dx, y: panStart.current.py + dy });
      };

      const onUp = () => {
        isPanning.current = false;
        setIsPanningVisual(false);
        document.removeEventListener('pointermove', onMove);
        document.removeEventListener('pointerup', onUp);
      };

      document.addEventListener('pointermove', onMove);
      document.addEventListener('pointerup', onUp);
    }
  }, [pan]);

  return (
    <div
      ref={desktopRef}
      data-desktop
      className="relative w-full h-screen overflow-hidden flex flex-col font-sans select-none"
      style={{
        background: 'linear-gradient(135deg, #04040a 0%, #07091a 30%, #0a0d1f 55%, #080912 80%, #050508 100%)',
        cursor: isPanningVisual ? 'grabbing' : 'default',
      }}
      onPointerDown={onDesktopPointerDown}
    >
      {/* Aurora ambient layers */}
      <div className="absolute inset-0 pointer-events-none" style={{
        background: 'radial-gradient(ellipse 70% 55% at 15% 10%, rgba(0,180,255,0.09) 0%, transparent 70%)',
      }} />
      <div className="absolute inset-0 pointer-events-none" style={{
        background: 'radial-gradient(ellipse 60% 50% at 85% 85%, rgba(120,60,255,0.08) 0%, transparent 65%)',
      }} />
      <div className="absolute inset-0 pointer-events-none" style={{
        background: 'radial-gradient(ellipse 50% 40% at 50% 50%, rgba(0,100,200,0.05) 0%, transparent 70%)',
      }} />

      {/* Vignette */}
      <div className="absolute inset-0 pointer-events-none" style={{
        background: 'radial-gradient(ellipse 100% 100% at 50% 50%, transparent 40%, rgba(0,0,0,0.55) 100%)',
      }} />

      <FluxMenubar
        onZoomIn={() => setZoom(z => Math.min(z + 0.1, 2.0))}
        onZoomOut={() => setZoom(z => Math.max(z - 0.1, 0.2))}
        onZoomReset={() => setZoom(1)}
      />
      <DynamicIsland />

      {/* Infinite canvas — all windows live inside this translate/scale layer */}
      <WindowManager desktopRef={desktopRef} canvasOffset={pan} zoom={zoom}>
        <DockErrorBoundary>
          <DockContainer />
        </DockErrorBoundary>
      </WindowManager>

      {/* Grid dots — electric cyan tint */}
      <div
        className="absolute inset-0 pointer-events-none opacity-[0.06]"
        style={{
          backgroundImage: 'radial-gradient(circle, rgba(0,229,255,0.7) 1px, transparent 1px)',
          backgroundSize: `${32 * zoom}px ${32 * zoom}px`,
          backgroundPosition: `${pan.x % (32 * zoom)}px ${pan.y % (32 * zoom)}px`,
        }}
      />
    </div>
  );
}

export default FluxDesktop;
