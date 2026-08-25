"use client";

import { FluxDesktop } from "@/components/desktop/FluxDesktop";
import { MigrationProvider } from "@/lib/migration";
import { useEffect, useState } from "react";

function MobileGate({ children }: { children: React.ReactNode }) {
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 768);
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);

  if (isMobile) {
    return (
      <div
        className="min-h-screen flex flex-col items-center justify-center px-8 text-center"
        style={{ background: "#04040a", color: "#e2e8f0" }}
      >
        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#00E5FF" strokeWidth="2.5" style={{ marginBottom: "1.5rem" }}>
          <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />
        </svg>
        <h1 style={{ fontFamily: "system-ui, sans-serif", fontSize: "1.25rem", fontWeight: 700, color: "#00E5FF", marginBottom: "0.75rem" }}>
          Flux Migration Engine
        </h1>
        <p style={{ fontSize: "0.875rem", color: "#8d99aa", lineHeight: 1.7, maxWidth: "340px" }}>
          Flux is a desktop-class developer tool that requires a larger screen.
          Please open it on a laptop or desktop to get started.
        </p>
        <a
          href="https://github.com/ItsRoy69/Flux"
          target="_blank"
          rel="noreferrer"
          style={{ marginTop: "2rem", fontSize: "0.8rem", color: "#00E5FF", textDecoration: "none", borderBottom: "1px solid rgba(0,229,255,0.3)", paddingBottom: "2px" }}
        >
          View on GitHub →
        </a>
      </div>
    );
  }

  return <>{children}</>;
}

export default function Home() {
  return (
    <main className="min-h-screen bg-black">
      <MigrationProvider>
        <MobileGate>
          <FluxDesktop />
        </MobileGate>
      </MigrationProvider>
    </main>
  );
}
