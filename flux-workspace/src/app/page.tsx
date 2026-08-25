import { FluxDesktop } from "@/components/desktop/FluxDesktop";
import { MigrationProvider } from "@/lib/migration";

export default function Home() {
  return (
    <main className="min-h-screen bg-black">
      <MigrationProvider>
        <FluxDesktop />
      </MigrationProvider>
    </main>
  );
}
