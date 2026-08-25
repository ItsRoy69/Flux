"use client";

import React, { useEffect, useState, useRef, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { LiquidGlassCard } from '@/components/ui/liquid-glass';

interface MenuAction {
  label: string;
  kbd?: string;
  action?: () => void;
  disabled?: boolean;
}
type MenuItem = MenuAction | { type: 'separator' };

interface FluxMenubarProps {
  onZoomIn?: () => void;
  onZoomOut?: () => void;
  onZoomReset?: () => void;
}

export function FluxMenubar({ onZoomIn, onZoomOut, onZoomReset }: FluxMenubarProps) {
  const [timeStr, setTimeStr] = useState<string>('');
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const menubarRef = useRef<HTMLDivElement>(null);
  const router = useRouter();

  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      setTimeStr(now.toLocaleDateString('en-US', {
        weekday: 'short', month: 'short', day: 'numeric',
        hour: 'numeric', minute: '2-digit', hour12: true,
      }).replace(',', ''));
    };
    updateTime();
    const interval = setInterval(updateTime, 1000);
    return () => clearInterval(interval);
  }, []);

  // Close on outside click
  useEffect(() => {
    if (!openMenu) return;
    const handler = (e: MouseEvent) => {
      if (menubarRef.current && !menubarRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [openMenu]);

  const launchApp = useCallback((appId: string) => {
    window.dispatchEvent(new CustomEvent('flux:open-app', { detail: { appId } }));
    setOpenMenu(null);
  }, []);

  const MENUS: Record<string, MenuItem[]> = {
    File: [
      { label: 'New Terminal', kbd: '⌘T', action: () => launchApp('cli') },
      { label: 'Open AST Viewer', action: () => launchApp('ast') },
      { label: 'Open Graph', action: () => launchApp('graph') },
      { type: 'separator' },
      { label: 'Close All Windows', action: () => window.dispatchEvent(new CustomEvent('flux:close-all')) },
    ],
    Edit: [
      { label: 'Undo', kbd: '⌘Z', disabled: true },
      { label: 'Redo', kbd: '⌘⇧Z', disabled: true },
      { type: 'separator' },
      { label: 'Cut', kbd: '⌘X', disabled: true },
      { label: 'Copy', kbd: '⌘C', disabled: true },
      { label: 'Paste', kbd: '⌘V', disabled: true },
    ],
    View: [
      { label: 'Zoom In', kbd: '⌘+', action: onZoomIn },
      { label: 'Zoom Out', kbd: '⌘−', action: onZoomOut },
      { label: 'Reset Zoom', kbd: '⌘0', action: onZoomReset },
      { type: 'separator' },
      { label: 'CLI Terminal', action: () => launchApp('cli') },
      { label: 'AST Viewer', action: () => launchApp('ast') },
      { label: 'Pipeline Graph', action: () => launchApp('graph') },
      { label: 'Parity Harness', action: () => launchApp('parity') },
    ],
    Go: [
      { label: 'Documentation', kbd: '⌘D', action: () => { router.push('/docs'); setOpenMenu(null); } },
      { label: 'GitHub Repository', action: () => { window.open('https://github.com/ItsRoy69/Flux', '_blank'); setOpenMenu(null); } },
      { type: 'separator' },
      { label: 'Back', kbd: '⌘[', action: () => router.back() },
    ],
    Run: [
      { label: 'Start Migration', kbd: '⌘R', action: () => launchApp('cli') },
      { label: 'Parity Tests', action: () => launchApp('parity') },
      { type: 'separator' },
      { label: 'Stop Pipeline', disabled: true },
    ],
    Terminal: [
      { label: 'New Terminal', kbd: '⌘T', action: () => launchApp('cli') },
      { type: 'separator' },
      { label: 'Clear Terminal', kbd: '⌘K', action: () => window.dispatchEvent(new CustomEvent('flux:clear-terminal')) },
    ],
    Help: [
      { label: 'Flux Documentation', action: () => { router.push('/docs'); setOpenMenu(null); } },
      { label: 'GitHub Repository', action: () => { window.open('https://github.com/ItsRoy69/Flux', '_blank'); setOpenMenu(null); } },
      { type: 'separator' },
      { label: 'About Flux', action: () => { window.dispatchEvent(new CustomEvent('flux:about')); setOpenMenu(null); } },
    ],
  };

  return (
    <div
      ref={menubarRef}
      data-menubar
      className="absolute top-0 left-0 w-full h-12 pointer-events-none z-50 flex items-start justify-between px-4 pt-2"
    >
      {/* Left side */}
      <LiquidGlassCard
        draggable={false}
        expandable={false}
        blurIntensity="xl"
        glowIntensity="xs"
        shadowIntensity="xs"
        borderRadius="999px"
        className="pointer-events-auto relative"
        style={{ background: 'rgba(4,6,18,0.85)', border: '1px solid rgba(0,229,255,0.12)' }}
      >
        <div className="relative z-30 h-full px-4 py-1.5 flex items-center space-x-1">
          {/* Logo */}
          <div className="flex items-center gap-2 cursor-pointer pr-3 border-r border-white/10 transition-opacity hover:opacity-80 mr-1">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#00E5FF" strokeWidth="2.5">
              <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />
            </svg>
            <span className="text-[12px] font-bold tracking-tight" style={{ color: '#00E5FF', textShadow: '0 0 12px rgba(0,229,255,0.5)' }}>FLUX</span>
          </div>

          {/* Menu items */}
          <nav className="flex items-center space-x-0.5 relative">
            {Object.entries(MENUS).map(([name, items]) => {
              const isOpen = openMenu === name;
              return (
                <div key={name} className="relative">
                  <button
                    onClick={() => setOpenMenu(isOpen ? null : name)}
                    className={`px-3 py-1.5 rounded-full transition-colors text-[12px] font-medium ${
                      isOpen
                        ? 'bg-white/15 text-white'
                        : 'hover:bg-white/10 hover:text-white text-[#A3A3A3]'
                    }`}
                  >
                    {name}
                  </button>

                  {isOpen && (
                    <div
                      className="absolute top-full left-0 mt-2 min-w-[200px] rounded-xl overflow-hidden z-[200]"
                      style={{
                        background: 'rgba(8,10,24,0.95)',
                        border: '1px solid rgba(0,229,255,0.15)',
                        backdropFilter: 'blur(24px)',
                        WebkitBackdropFilter: 'blur(24px)',
                        boxShadow: '0 20px 40px rgba(0,0,0,0.6), 0 0 0 0.5px rgba(255,255,255,0.05)',
                      }}
                    >
                      <div className="py-1.5">
                        {items.map((item, i) => {
                          if ('type' in item && item.type === 'separator') {
                            return <div key={i} className="my-1 mx-2 border-t border-white/[0.07]" />;
                          }
                          const mi = item as MenuAction;
                          return (
                            <button
                              key={i}
                              disabled={mi.disabled}
                              onClick={() => {
                                if (mi.action) {
                                  mi.action();
                                  if (!['Go', 'Help'].includes(name)) setOpenMenu(null);
                                }
                              }}
                              className={`w-full flex items-center justify-between px-3 py-1.5 text-[12.5px] text-left transition-colors ${
                                mi.disabled
                                  ? 'text-white/25 cursor-default'
                                  : 'text-white/80 hover:bg-white/08 hover:text-white cursor-pointer'
                              }`}
                              style={mi.disabled ? {} : {}}
                            >
                              <span>{mi.label}</span>
                              {mi.kbd && (
                                <span className="ml-6 text-[11px] text-white/35 font-mono">{mi.kbd}</span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </nav>
        </div>
      </LiquidGlassCard>

      {/* Right side */}
      <LiquidGlassCard
        draggable={false}
        expandable={false}
        blurIntensity="xl"
        glowIntensity="xs"
        shadowIntensity="xs"
        borderRadius="999px"
        className="pointer-events-auto"
        style={{ background: 'rgba(4,6,18,0.85)', border: '1px solid rgba(0,229,255,0.12)' }}
      >
        <div className="relative z-30 px-5 py-1.5 flex items-center space-x-4">
          <div className="flex items-center gap-2" title="CLI Connected">
            <div className="w-1.5 h-1.5 rounded-full" style={{ background: '#00E676', boxShadow: '0 0 6px rgba(0,230,118,0.8)' }} />
            <span className="font-medium text-[11px] text-white">CLI Ready</span>
          </div>
          <div className="text-[12px] font-medium text-white tracking-tight border-l border-white/10 pl-4">
            {timeStr || '...'}
          </div>
        </div>
      </LiquidGlassCard>
    </div>
  );
}
