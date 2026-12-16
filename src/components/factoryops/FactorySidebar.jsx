import React, { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { MODULES, canAccess, isEffectiveAdmin } from "@/lib/permissions";
import NotificationBell from "@/components/NotificationBell";
import {
  Radar, Clock, ShieldCheck, AlertTriangle, ScrollText,
  LayoutDashboard, Users, Upload,
  Package, PackageCheck, ListChecks, ClipboardList,
  CalendarDays, Trash2, Tag, Scale, X, PanelLeftClose, PanelLeftOpen, LayoutGrid, QrCode, MessageSquareText, ShoppingBag
} from "lucide-react";

const factoryItems = [
  { key: "attention_dashboard", label: "Attention Dashboard", icon: Radar },
  { key: "downtime", label: "Requests & Stoppages", icon: Clock },
  { key: "qa_haccp", label: "QA & HACCP Safety", icon: ShieldCheck },
  { key: "positive_release", label: "Product Positive Release", icon: PackageCheck },
  { key: "qaqc_queries", label: "Query Within Depts", icon: MessageSquareText },
  { key: "capa_tracker", label: "CAPA Tracker", icon: AlertTriangle, badge: "capa" },
  { key: "audit_trail", label: "Audit Trail", icon: ScrollText },
];

const planningItems = [
  { key: "product_master", label: "Product Master", icon: Package },
  { key: "production_orders", label: "Production Orders", icon: ListChecks },
  { key: "production_schedule", label: "Schedule", icon: CalendarDays },
];

const productionItems = [
  { key: "create_batch", label: "Label Generator", icon: Tag },
  { key: "batch_scan", label: "Barcode Lookup", icon: QrCode },
  { key: "shift_log", label: "Daily Packaging Entry", icon: ClipboardList },
  { key: "production_line_logs", label: "Daily Packaging Data", icon: LayoutDashboard },
  { key: "yield_loss", label: "Residual Product Loss", icon: Scale },
];

const warehouseItems = [
  { key: "wms_warehouse", label: "Finished Goods WMS", icon: LayoutGrid },
  { key: "ecommerce", label: "E-commerce", icon: ShoppingBag },
];

const systemItems = [
  { key: "user_management", label: "Users", icon: Users, adminOnly: true },
  { key: "data_import", label: "Data Import", icon: Upload, adminOnly: true },
  { key: "recently_deleted", label: "Recently Deleted", icon: Trash2, adminOnly: true },
];

const pathOf = (key) => MODULES.find((m) => m.key === key)?.path;

export default function FactorySidebar({
  mobileOpen = false,
  onClose = () => {},
  collapsed = false,
  onToggleCollapse = () => {},
}) {
  const location = useLocation();
  const { user, logout } = useAuth();
  const [capaOpen, setCapaOpen] = useState(0);
  const logoSrc = `${import.meta.env.BASE_URL}wmd-logo.jpg`;

  useEffect(() => {
    let timer = null;
    const loadCount = async () => {
      try {
        setCapaOpen(await base44.entities.CAPA.count({ status: { $ne: "Verified" } }));
      } catch {
        setCapaOpen(0);
      }
    };
    const debouncedLoad = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(loadCount, 300);
    };
    loadCount();
    const unsubscribe = base44.entities.CAPA.subscribe(debouncedLoad);
    return () => {
      if (timer) clearTimeout(timer);
      if (typeof unsubscribe === "function") unsubscribe();
    };
  }, []);

  const isCollapsed = collapsed && !mobileOpen;

  const sectionColors = {
    Modules: "text-[#f9ca76]",
    Planning: "text-[#b6df78]",
    Production: "text-[#f5b26e]",
    Warehouse: "text-[#e4cf78]",
    System: "text-[#efd5b6]",
  };

  const renderSection = (title, items) => {
    const visible = items.filter((item) => (item.adminOnly ? isEffectiveAdmin(user) : canAccess(user, item.key)));
    if (visible.length === 0) return null;
    const iconAccent = sectionColors[title] || "text-[#f9ca76]";
    return (
      <div className={isCollapsed ? "px-2" : "px-3.5"}>
        {!isCollapsed ? (
          <p className="px-3 pt-4 pb-2 text-[11px] font-extrabold tracking-widest text-[#f9ca76] uppercase flex items-center gap-2">
            <span className="w-1.5 h-1.5 rounded-full bg-[#fab247] inline-block" />
            {title}
          </p>
        ) : (
          <div className="my-2.5 mx-2 border-t border-white/15" />
        )}
        <nav className="space-y-1.5">
          {visible.map((item) => {
            const path = pathOf(item.key);
            const active = location.pathname === path;
            return (
              <Link
                key={`${item.key}-${item.label}`}
                to={path}
                onClick={onClose}
                title={isCollapsed ? item.label : undefined}
                aria-label={item.label}
                className={`relative flex items-center ${isCollapsed ? "w-11 h-11 mx-auto justify-center p-0 rounded-2xl" : "gap-3 px-3.5 py-2.5 min-h-[44px] rounded-2xl"} text-[15px] transition-all duration-200 ${
                  active
                    ? "bg-[#fab247] text-[#33274a] font-extrabold shadow-md ring-2 ring-[#f9ca76]/80 translate-x-0.5"
                    : "text-[#fff5e6] hover:text-white hover:bg-white/14 hover:translate-x-0.5 font-semibold"
                }`}
              >
                <span className={`inline-flex items-center justify-center shrink-0 ${
                  active ? "text-[#41335c]" : iconAccent
                }`}>
                  <item.icon className={`${isCollapsed ? "w-5 h-5" : "w-[18px] h-[18px]"}`} />
                </span>
                {!isCollapsed && <span className="truncate">{item.label}</span>}
                {item.badge === "capa" && capaOpen > 0 && (
                  isCollapsed ? (
                    <span className="absolute top-1.5 right-1.5 w-2.5 h-2.5 rounded-full bg-[#ec532f] ring-2 ring-[#51426e]" />
                  ) : (
                    <span className="ml-auto text-xs font-extrabold text-white bg-[#ec532f] rounded-full px-2.5 py-0.5 min-w-[24px] text-center shadow-sm">
                      {capaOpen}
                    </span>
                  )
                )}
              </Link>
            );
          })}
        </nav>
      </div>
    );
  };

  const sidebarContent = (
    <div className="flex flex-col h-full">
      <div className={`flex items-center border-b border-white/15 shrink-0 ${isCollapsed ? "flex-col justify-center gap-2 py-3 px-2" : "h-16 justify-between px-4"}`}>
        <button
          type="button"
          onClick={() => logout(true)}
          title="Back to Main Hub"
          aria-label="Back to Main Hub"
          className={`wmd-hub-logo-trigger flex items-center ${isCollapsed ? "justify-center" : "gap-2.5 min-w-0 text-left"} rounded-xl cursor-pointer focus:outline-none`}
        >
          <div data-logo-badge="true" className="wmd-hub-logo-btn w-9 h-9 shrink-0">
            <img src={logoSrc} alt="WMD Logo" className="w-full h-full object-contain rounded-lg" />
          </div>
          {!isCollapsed && (
            <div className="min-w-0">
              <span className="font-extrabold text-lg tracking-tight text-white block truncate leading-tight">WMG QAQC</span>
            </div>
          )}
        </button>
        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          title={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          className={`hidden lg:flex items-center justify-center shrink-0 transition-colors ${
            isCollapsed
              ? "w-10 h-10 rounded-xl bg-white/10 border border-white/20 text-[#efd5b6] hover:text-white hover:bg-white/20"
              : "w-7 h-7 rounded-full text-[#efd5b6] hover:text-white hover:bg-white/15"
          }`}
        >
          {isCollapsed ? <PanelLeftOpen className="w-[18px] h-[18px]" /> : <PanelLeftClose className="w-4 h-4" />}
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close navigation menu"
          className="lg:hidden w-10 h-10 rounded-full flex items-center justify-center text-[#efd5b6] hover:text-white hover:bg-white/15 shrink-0"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto overflow-x-hidden pb-4">
        {renderSection("Modules", factoryItems)}
        {renderSection("Planning", planningItems)}
        {renderSection("Production", productionItems)}
        {renderSection("Warehouse", warehouseItems)}
        {isEffectiveAdmin(user) && renderSection("System", systemItems)}
      </div>

      {user && (
        <div className={`mt-auto border-t border-white/15 bg-[#413459] safe-bottom ${isCollapsed ? "p-2.5 flex flex-col items-center gap-2" : "px-4 py-3.5"}`}>
          <div className={`flex items-center ${isCollapsed ? "flex-col gap-2" : "gap-2.5 min-w-0"}`}>
            <div
              title={isCollapsed ? (user.name || user.full_name || user.email || "User") : undefined}
              className="w-9 h-9 rounded-full bg-[#fab247]/25 text-[#f9ca76] ring-1 ring-[#f9ca76]/50 text-xs font-bold flex items-center justify-center shrink-0"
            >
              {user.avatar_initials || "U"}
            </div>
            {!isCollapsed && (
              <div className="leading-tight min-w-0 flex-1">
                <p className="text-xs font-semibold text-white truncate">
                  {user.name || user.full_name || user.email || "User"}
                </p>
                <p className="text-[11px] text-[#efd5b6]/80 truncate">
                  {user.role_label || user.role}
                </p>
              </div>
            )}
            <NotificationBell compact />
          </div>
        </div>
      )}
    </div>
  );

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm lg:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      )}
      <aside
        data-wmg-sidebar="true"
        className={`fixed inset-y-0 left-0 z-50 w-72 max-w-[86vw] bg-gradient-to-b from-[#5d4c80] via-[#51426e] to-[#42345c] border-r border-[#3f3257]/60 shadow-xl transition-all duration-200 ease-out lg:sticky lg:top-0 lg:z-auto ${
          isCollapsed ? "lg:w-20" : "lg:w-72"
        } lg:h-screen lg:translate-x-0 shrink-0 ${
          mobileOpen ? "translate-x-0 shadow-2xl" : "-translate-x-full"
        }`}
      >
        {sidebarContent}
      </aside>
    </>
  );
}
