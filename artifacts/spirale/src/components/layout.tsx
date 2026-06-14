import { ReactNode } from "react";
import { Link } from "wouter";
import { LayoutDashboard, Plus, Activity } from "lucide-react";

export function Layout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col md:flex-row dark">
      <aside className="w-full md:w-64 border-r border-border bg-card/50 backdrop-blur shrink-0 flex flex-col">
        <div className="p-4 border-b border-border flex items-center gap-3">
          <Activity className="text-primary w-6 h-6" />
          <span className="font-playfair italic text-xl">Spirale</span>
        </div>
        <nav className="flex-1 p-4 space-y-2">
          <Link href="/dashboard" className="flex items-center gap-3 px-3 py-2 rounded-md hover:bg-white/5 text-sm font-medium transition-colors">
            <LayoutDashboard className="w-4 h-4" />
            Dashboard
          </Link>
          <Link href="/new" className="flex items-center gap-3 px-3 py-2 rounded-md hover:bg-white/5 text-sm font-medium transition-colors text-primary">
            <Plus className="w-4 h-4" />
            New Test
          </Link>
        </nav>
      </aside>
      <main className="flex-1 overflow-auto">
        {children}
      </main>
    </div>
  );
}
