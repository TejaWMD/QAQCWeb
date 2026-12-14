import React, { useState } from "react";
import { Outlet } from "react-router-dom";
import { Eye, Menu } from "lucide-react";
import FactorySidebar from "@/components/factoryops/FactorySidebar";
import NotificationBell from "@/components/NotificationBell";
import { useAuth } from "@/lib/AuthContext";
import { VIEW_AS_ROLES } from "@/lib/permissions";
import { Button } from "@/components/ui/button";

export default function Layout() {
  const { user, viewAsRole, setViewAsRole, logout } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem("factory_sidebar_collapsed") === "true";
    } catch {
      return false;
    }
  });
  const activeRole = VIEW_AS_ROLES.find((r) => r.key === viewAsRole);
  const logoSrc = `${import.meta.env.BASE_URL}wmd-logo.jpg`;

  const toggleSidebar = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("factory_sidebar_collapsed", String(next));
      } catch { /* ignore */ }
      return next;
    });
  };

  return (
    <div className="h-[100dvh] overflow-hidden bg-[#fdf7ef] text-[#3a2e52] flex">
      <FactorySidebar
        mobileOpen={mobileMenuOpen}
        onClose={() => setMobileMenuOpen(false)}
        collapsed={sidebarCollapsed}
        onToggleCollapse={toggleSidebar}
      />

      <div className="flex-1 min-w-0 flex flex-col h-[100dvh] overflow-y-auto overflow-x-hidden overscroll-y-contain">
        <div
          aria-hidden="true"
          className="h-1.5 w-full shrink-0"
          style={{ background: "linear-gradient(90deg, #fab247 0%, #f5b26e 22%, #8eba4e 48%, #cdb550 68%, #ec532f 85%, #51426e 100%)" }}
        />
        <div className="lg:hidden min-h-16 px-4 py-2 safe-top bg-gradient-to-r from-[#5d4c80] to-[#51426e] border-b border-[#3f3257]/60 shadow-sm flex items-center justify-between shrink-0 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="h-10 w-10 rounded-full bg-white/10 border border-white/20 text-[#efd5b6] hover:text-white hover:bg-white/20 shrink-0"
            >
              <Menu className="w-5 h-5" />
            </Button>
            <button
              type="button"
              onClick={() => logout(true)}
              title="Main Hub"
              aria-label="Main Hub"
              className="wmd-hub-logo-trigger flex items-center gap-2.5 min-w-0 text-left rounded-lg cursor-pointer focus:outline-none"
            >
              <div className="wmd-hub-logo-btn w-9 h-9 shrink-0">
                <img src={logoSrc} alt="WMD Logo" className="w-full h-full object-contain rounded" />
              </div>
              <span className="font-extrabold text-base tracking-tight text-white truncate">WMG QAQC</span>
            </button>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <NotificationBell compact suppressToasts />
            {user && (
              <div className="w-9 h-9 rounded-full bg-[#fab247]/25 text-[#f9ca76] ring-1 ring-[#f9ca76]/50 text-xs font-bold flex items-center justify-center shrink-0">
                {user.avatar_initials || "U"}
              </div>
            )}
          </div>
        </div>

        {activeRole && (
          <div className="bg-[#f9ca76]/35 border-b border-[#fab247]/60 px-4 py-2 flex flex-wrap items-center gap-2.5">
            <Eye className="w-4 h-4 text-[#c48044] shrink-0" />
            <p className="text-xs sm:text-sm text-[#51426e] font-medium">
              Viewing as {activeRole.label}
            </p>
            <Button
              size="sm"
              onClick={() => setViewAsRole("")}
              className="ml-auto h-7 rounded-full bg-[#fab247] hover:bg-[#c48044] text-[#51426e] hover:text-white font-semibold text-xs px-3"
            >
              Exit
            </Button>
          </div>
        )}

        <main className="flex-1 min-w-0 overflow-x-clip safe-bottom">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
