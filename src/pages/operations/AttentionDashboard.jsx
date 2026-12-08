import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { appRoleOf, appRoleLabel } from "@/lib/permissions";
import { sweepOverdue } from "@/lib/overdue";
import { Button } from "@/components/ui/button";
import { ClipboardList, ClipboardCheck, AlertTriangle } from "lucide-react";
import KpiCard from "@/components/factoryops/KpiCard";
import DashboardFilterBar from "@/components/factoryops/DashboardFilterBar";
import CriticalAttentionTable from "@/components/factoryops/CriticalAttentionTable";
import TodayScheduleSummary from "@/components/dashboard/TodayScheduleSummary";
import LossTodayTile from "@/components/yieldloss/LossTodayTile";
import { todayStr } from "@/lib/warehouse";

const ENTITIES = ["Downtime", "QualityDefect", "ProductHold", "Task", "CAPA"];
const VERIFIED = ["Verified", "Resolved", "Released", "Completed"];
const todayISO = () => todayStr();
const fmt = (n) => (n || 0).toLocaleString("en-US");

const EMPTY_DATA = {
  down: [],
  defects: [],
  holds: [],
  tasks: [],
  capas: [],
};

const isVerified = (r) => VERIFIED.includes(r.status);
const isOverdue = (r, today) => !isVerified(r) && !!r.due_date && String(r.due_date).slice(0, 10) < today;
const isActiveHold = (r) => !["Released", "Completed", "Verified"].includes(r.status);

export default function AttentionDashboard() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [filters, setFilters] = useState({ date: todayISO(), shift: "all", line: "all", status: "all" });
  const [data, setData] = useState(EMPTY_DATA);
  const [loading, setLoading] = useState(false);
  const filtersRef = useRef(filters);
  filtersRef.current = filters;

  const load = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const f = filtersRef.current;
      const q = { shift_date: f.date };
      if (f.shift !== "all") q.shift_type = f.shift;
      const opt = { limit: 200, throwOnError: true };
      const settled = await Promise.allSettled([
        base44.entities.Downtime.filter(q, opt).then((p) => (p?.items || []).filter((r) => !r.is_demo)),
        base44.entities.QualityDefect.filter(q, opt).then((p) => p?.items || []),
        base44.entities.ProductHold.filter({ status: { $ne: "Verified" } }, opt).then((p) => p?.items || []),
        base44.entities.Task.list({ sort: "-created_date", limit: 200, throwOnError: true }).then((p) => (Array.isArray(p) ? p : p?.items || [])),
        base44.entities.CAPA.list({ sort: "-created_date", limit: 200, throwOnError: true }).then((p) => (Array.isArray(p) ? p : p?.items || [])),
      ]);
      const failures = settled.filter((r) => r.status === "rejected");
      if (failures.length && !silent) {
        toast.error(`Some dashboard items failed to load (${failures.length}/${settled.length}).`);
      }
      const val = (i) => (settled[i].status === "fulfilled" ? settled[i].value : []);
      setData({ down: val(0), defects: val(1), holds: val(2), tasks: val(3), capas: val(4) });
    } catch (err) {
      console.warn("Could not load attention dashboard data:", err);
      if (!silent) toast.error(err?.message || "Could not load attention dashboard data.");
      setData(EMPTY_DATA);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    sweepOverdue().catch(() => {}).finally(() => load());
  }, [filters.date, filters.shift]);

  useEffect(() => {
    let timer = null;
    const reload = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        load(true);
      }, 350);
    };
    const subs = ENTITIES.map((name) => {
      try {
        return base44.entities[name]?.subscribe?.(reload);
      } catch {
        return null;
      }
    });
    return () => {
      if (timer) clearTimeout(timer);
      subs.forEach((u) => { if (typeof u === "function") u(); });
    };
  }, []);

  const { date, shift, line, status } = filters;

  const view = useMemo(() => {
    const d = data || EMPTY_DATA;
    const today = date;
    const matchesScope = (r) => (line === "all" || !r.production_line || r.production_line === line);
    const matchesStatus = (r) => {
      if (status === "all") return true;
      if (status === "Verified") return isVerified(r);
      if (status === "Overdue") return isOverdue(r, today) || r.status === "Overdue";
      return !isVerified(r) && !isOverdue(r, today);
    };
    const scope = (list) => (list || []).filter((r) => matchesScope(r) && matchesStatus(r));

    const down = scope(d.down);
    const defects = scope(d.defects);
    const holds = scope(d.holds);
    const tasks = scope(d.tasks);
    const capas = scope(d.capas);

    const defectQty = defects.reduce((s, r) => s + (r.defect_qty || 0), 0);
    const activeHolds = holds.filter(isActiveHold).length;
    const openCapas = capas.filter((r) => !isVerified(r)).length;

    const attention = [...tasks, ...capas];
    const overdueActions = attention.filter((r) => isOverdue(r, today) || r.status === "Overdue").length;
    const dueToday = attention.filter((r) => !isVerified(r) && String(r.due_date || "").slice(0, 10) === today).length;
    const verifiedActions = attention.filter((r) => isVerified(r)).length;

    // Attention Required: only CAPA Tracker entries and Requests & Stoppages
    const critical = [];
    capas.forEach((r) => {
      if (!isVerified(r)) {
        critical.push({
          item: r.title,
          module: "CAPA Tracker",
          owner: r.owner,
          due: r.due_date || r.shift_date,
          status: r.status === "Overdue" || isOverdue(r, today) ? "Overdue" : "Pending Verification",
          path: "/capa-tracker",
        });
      }
    });
    down.forEach((r) => {
      if (r.status === "Open") {
        critical.push({
          item: r.reason,
          module: "Requests & Stoppages",
          owner: r.owner,
          due: r.shift_date,
          status: "Open",
          path: "/downtime",
        });
      }
    });
    critical.sort((a, b) => {
      const ao = a.status === "Overdue" ? 0 : 1;
      const bo = b.status === "Overdue" ? 0 : 1;
      if (ao !== bo) return ao - bo;
      return (a.due || "").localeCompare(b.due || "");
    });

    return { defectQty, activeHolds, openCapas, overdueActions, dueToday, verifiedActions, critical };
  }, [data, date, shift, line, status]);

  if (loading && data === EMPTY_DATA) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f7ecde]">
        <div className="w-8 h-8 border-4 border-[#efd5b6] border-t-[#51426e] rounded-full animate-spin" />
      </div>
    );
  }

  const role = appRoleOf(user);
  const firstName = String(user?.full_name || user?.name || "").trim().split(/\s+/)[0] || "Team";
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const prettyToday = new Date().toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });

  return (
    <div className="min-h-screen bg-[#fdf8f1] p-4 sm:p-6 space-y-5">
      <div className="bg-white rounded-3xl border-2 border-[#efd5b6] px-5 py-4 flex flex-wrap items-center justify-between gap-3 shadow-sm">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-[#41335c] leading-tight">
            {greeting}, {firstName}
          </h1>
          <p className="text-sm text-[#5f4d43] mt-0.5">
            Here&apos;s your live WMG Factory quality &amp; operations snapshot.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="px-3.5 py-1.5 rounded-full bg-[#f9ca76]/45 text-[#41335c] border border-[#fab247]/60 text-xs font-extrabold">
            {prettyToday}
          </span>
          <span className="px-3.5 py-1.5 rounded-full bg-[#51426e] text-white text-xs font-extrabold shadow-sm">
            {role === "admin" ? "Admin" : role ? appRoleLabel(role) : "Custom"}
          </span>
        </div>
      </div>

      <DashboardFilterBar
        date={date}
        shift={shift}
        line={line}
        status={status}
        onChange={(key, value) => setFilters((f) => ({ ...f, [key]: value }))}
        onReset={() => setFilters({ date: todayISO(), shift: "all", line: "all", status: "all" })}
      />

      {view.activeHolds > 0 && (
        <div className="bg-[#ec532f]/12 border border-[#ec532f]/50 rounded-2xl px-4 py-3 flex flex-wrap items-center gap-3">
          <AlertTriangle className="w-5 h-5 text-[#ec532f] shrink-0" />
          <div className="flex-1 min-w-[200px]">
            <h3 className="text-[#c93b1a] text-sm font-semibold">Quality Alert</h3>
            <p className="text-[#51426e] text-xs mt-0.5">
              {view.activeHolds} active hold{view.activeHolds === 1 ? "" : "s"}
            </p>
          </div>
          <Button size="sm" onClick={() => navigate("/qa-haccp?tab=holds")} className="bg-[#ec532f] hover:bg-[#d44220] text-white">
            Review
          </Button>
        </div>
      )}

      <TodayScheduleSummary />

      <LossTodayTile />

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <KpiCard
          icon={ClipboardCheck}
          title="Quality & CAPA"
          value={`${fmt(view.openCapas)} Open CAPAs`}
          stats={[
            { text: `${view.defectQty} Defects`, tone: "white" },
            { text: `${view.activeHolds} Active Holds`, tone: view.activeHolds > 0 ? "red" : "green" },
          ]}
          onClick={() => navigate("/capa-tracker")}
        />
        <KpiCard
          icon={ClipboardList}
          title="Attention Actions"
          value={`${view.overdueActions} Overdue`}
          alert={view.overdueActions > 0}
          stats={[
            { text: `${view.dueToday} Due Today`, tone: "white" },
            { text: `${view.verifiedActions} Verified`, tone: "green" },
          ]}
          onClick={() => navigate("/qa-haccp?tab=tasks&status=Overdue")}
        />
      </div>

      <CriticalAttentionTable items={view.critical} onOpen={(item) => navigate(item.path)} />
    </div>
  );
}
