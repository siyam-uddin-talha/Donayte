import { LogOut } from "lucide-react";
import { Outlet } from "react-router-dom";
import { Brand } from "src/components/logo";
import { Button } from "src/components/ui/button";
import { DashboardNav } from "src/layouts/dashboard/nav";
import { db } from "src/lib/supabase";
export function DashboardLayout() {
  return (
    <div className="h-dvh flex flex-col">
      <header className="bg-white border-b">
        <div className="flex items-center justify-between px-4 sm:px-8 h-16">
          <Brand />
          <Button variant="ghost" onClick={() => db?.auth.signOut()}>
            <LogOut /> Sign out
          </Button>
        </div>
      </header>
      <div className="flex flex-col md:flex-row min-h-0 flex-1">
        <DashboardNav />
        <div className="min-w-0 flex-1 overflow-auto">
          <Outlet />
        </div>
      </div>
    </div>
  );
}
