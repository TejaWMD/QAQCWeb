import React, { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { lazyWithRetry } from "@/lib/lazyWithRetry";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { base44 } from "@/api/base44Client";
import { productService } from "@/services/productService";
import { deriveDisplayName, productDisplayName } from "@/lib/productMaster";
import { useAuth } from "@/lib/AuthContext";
import { actingUserName, appRoleOf, canAccess, statusChangeGuard } from "@/lib/permissions";
import RaiseCapaButton from "@/components/qaqc/RaiseCapaButton";
import RetentionSampleImportDialog from "@/components/qaqc/RetentionSampleImportDialog";
import RecordsTable from "@/components/factoryops/RecordsTable";
import EvidenceLink from "@/components/factoryops/EvidenceLink";
import { createCapaDraft } from "@/lib/capaDraft";
const TaskMatrix = lazyWithRetry(() => import("@/pages/operations/TaskMatrix"));
const ReworkTab = lazyWithRetry(() => import("@/components/yieldloss/ReworkTab"));
import YieldLossSettingsDialog from "@/components/yieldloss/YieldLossSettingsDialog";
import { DEFAULT_SETTINGS as DEFAULT_YIELD_SETTINGS, canEditYieldSettings, loadYieldSettings } from "@/lib/yieldLoss";
import { ACTUAL_PACKAGING_LINES } from "@/lib/shiftLogConstants";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { TableScrollBox } from "@/components/ui/TableScrollBox";
import { ChevronLeft, ChevronRight, Pencil, Plus, Settings2, Trash2, Upload } from "lucide-react";
import {
  DEFAULT_HACCP_DOCS,
  DEFAULT_IMPORTANT_DATES,
  DEFAULT_RETENTION_SAMPLES,
  DEFAULT_WEEKLY_VERIFICATION,
  loadQaSection,
  saveQaSection,
} from "@/lib/qaHaccpStore";

const DATE_CATEGORIES = [
  { key: "Audit or drill", dot: "bg-[#51426e]", bar: "bg-[#51426e]", label: "Audit or drill" },
  { key: "Certification", dot: "bg-[#c48044]", bar: "bg-[#c48044]", label: "Certification" },
  { key: "Document due", dot: "bg-[#fab247]", bar: "bg-[#fab247]", label: "Document due" },
  { key: "Visit", dot: "bg-[#8eba4e]", bar: "bg-[#8eba4e]", label: "Visit" },
  { key: "Training", dot: "bg-[#ec532f]", bar: "bg-[#ec532f]", label: "Training" },
];

const categoryMeta = (key) =>
  DATE_CATEGORIES.find((c) => c.key === key) ||
  (key === "Visit or training" ? DATE_CATEGORIES[3] : DATE_CATEGORIES[2]);

const DOC_STATUSES = ["In progress", "Due soon", "Overdue", "Done"];

const STATUS_PILL = {
  "In progress": "bg-[#f9ca76]/35 text-[#8a5514] border border-[#fab247]/55",
  "Due soon": "bg-[#f5b26e]/40 text-[#9a4d19] border border-[#c48044]/55",
  Overdue: "bg-[#ec532f]/15 text-[#c93b1a] border border-[#ec532f]/45",
  Done: "bg-[#8eba4e]/20 text-[#4a6b1e] border border-[#8eba4e]/50",
};

const EMPTY_SAMPLE = {
  product: "",
  batch_number: "",
  number_of_sample: "",
  ph: "",
  brix: "",
  keep_until: "",
  remarks: "",
};

const fmtShortDate = (iso) => {
  if (!iso) return "—";
  const clean = String(iso).slice(0, 10);
  const [y, m, d] = clean.split("-");
  if (y && m && d) return `${d}/${m}/${y}`;
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return String(iso);
  return dt.toLocaleDateString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric" });
};

const fmtLongDate = fmtShortDate;

const fmtWeekdayDate = fmtShortDate;

const daysDiff = (targetIso) => {
  if (!targetIso) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const t = new Date(`${String(targetIso).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(t.getTime())) return null;
  return Math.round((t.getTime() - today.getTime()) / 86400000);
};

const getWeekStartMonday = (refDate = new Date()) => {
  const d = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate());
  const dow = (d.getDay() + 6) % 7; // Mon=0 .. Sun=6
  d.setDate(d.getDate() - dow);
  return d;
};

const toIsoLocal = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const formatWeekRange = (mondayDate) => {
  const sun = new Date(mondayDate);
  sun.setDate(mondayDate.getDate() + 6);
  return `${fmtShortDate(toIsoLocal(mondayDate))} – ${fmtShortDate(toIsoLocal(sun))}`;
};

const VALID_TABS = ["certifications", "control", "holds", "rework", "tasks"];

const HOLD_STATUSES = ["Open", "In Progress", "Released", "Completed", "Verified"];

const HOLD_COLUMNS = [
  { key: "batch_number", label: "Batch #" },
  { key: "product_name", label: "Product" },
  { key: "production_line", label: "Packaging Line" },
  { key: "hold_qty", label: "Hold Qty" },
  { key: "hold_reason", label: "Reason" },
  { key: "held_by", label: "Held By" },
  { key: "release_approval", label: "Release Approval" },
  {
    key: "evidence_file_name",
    label: "Evidence",
    render: (r) => <EvidenceLink uri={r.evidence_file_uri} name={r.evidence_file_name} />,
  },
];

export default function QaHaccp() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const role = appRoleOf(user);
  // QA/QC team & admins (and non-manager staff assigned QA & HACCP) can edit;
  // Manager / MD views read-only on QA/HACCP tables, while also allowed to raise CAPA (matches RaiseCapaButton).
  const canEditQa =
    role === "admin" ||
    role === "qa_officer" ||
    (role !== "manager" && role !== "sales" && canAccess(user, "qa_haccp"));
  const canRaiseCapa = canEditQa || role === "manager";
  const holdGuard = useMemo(() => statusChangeGuard(user), [user]);

  const requestedTab = searchParams.get("tab");
  const [tab, setTab] = useState(() => (VALID_TABS.includes(requestedTab) ? requestedTab : "certifications"));

  useEffect(() => {
    if (requestedTab && VALID_TABS.includes(requestedTab) && requestedTab !== tab) {
      setTab(requestedTab);
    }
  }, [requestedTab]);

  const handleTabChange = (nextTab) => {
    setTab(nextTab);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set("tab", nextTab);
    if (nextTab !== "tasks") nextParams.delete("status");
    setSearchParams(nextParams, { replace: true });
  };

  const [docs, setDocs] = useState([]);
  const [dates, setDates] = useState([]);
  const [samples, setSamples] = useState([]);
  const [weeklyData, setWeeklyData] = useState(DEFAULT_WEEKLY_VERIFICATION);
  const [weekMonday, setWeekMonday] = useState(() => getWeekStartMonday(new Date()));
  const [batches, setBatches] = useState([]);
  const [products, setProducts] = useState([]);
  const [reworkSettings, setReworkSettings] = useState(DEFAULT_YIELD_SETTINGS);
  const [reworkSettingsOpen, setReworkSettingsOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [modalSaving, setModalSaving] = useState(false);
  const weeklyDataRef = useRef(weeklyData);
  weeklyDataRef.current = weeklyData;

  // Calendar state
  const [calMode, setCalMode] = useState("month");
  const [calCursor, setCalCursor] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });

  // Modals (Add / Edit Important Date)
  const [dateModalOpen, setDateModalOpen] = useState(false);
  const [editingDateId, setEditingDateId] = useState(null);
  const [newDate, setNewDate] = useState({ title: "", category: "Document due", date: "" });

  // Modals (Add / Edit HACCP Document)
  const [docModalOpen, setDocModalOpen] = useState(false);
  const [editingDocId, setEditingDocId] = useState(null);
  const [newDoc, setNewDoc] = useState({ document_name: "", pic: "", remarks: "", due_date: "", status: "In progress" });

  // Modals (Add / Edit Weekly Verified Document)
  const [weeklyDocModalOpen, setWeeklyDocModalOpen] = useState(false);
  const [editingWeeklyDocId, setEditingWeeklyDocId] = useState(null);
  const [newWeeklyDoc, setNewWeeklyDoc] = useState({ document_name: "", pic: "", remarks: "" });

  // Modals (Add / Edit / Import Retention Sample)
  const [sampleModalOpen, setSampleModalOpen] = useState(false);
  const [editingSampleId, setEditingSampleId] = useState(null);
  const [newSample, setNewSample] = useState(EMPTY_SAMPLE);
  const [sampleImportOpen, setSampleImportOpen] = useState(false);

  const fileInputRef = useRef(null);

  const reloadReworkSettings = async () => {
    try {
      setReworkSettings(await loadYieldSettings());
    } catch {
      // Keep default settings if unavailable
    }
  };

  useEffect(() => {
    let active = true;
    let remoteWarned = false;
    const warnRemote = (err) => {
      if (remoteWarned) return;
      remoteWarned = true;
      toast.error(err?.message ? `Database unavailable (${err.message}); showing cached QA records.` : "Database unavailable; showing cached QA records.");
    };
    const warnSecondary = (label) => (err) => {
      toast.warning(`Could not load ${label} (${err?.message || "database error"}).`);
      return null;
    };
    Promise.all([
      loadQaSection("docs", DEFAULT_HACCP_DOCS, { onRemoteError: warnRemote }),
      loadQaSection("dates", DEFAULT_IMPORTANT_DATES, { onRemoteError: warnRemote }),
      loadQaSection("samples", DEFAULT_RETENTION_SAMPLES, { onRemoteError: warnRemote }),
      loadQaSection("weekly_verification", DEFAULT_WEEKLY_VERIFICATION, { onRemoteError: warnRemote }),
      base44.entities.BatchRecord.list({ sort: "-production_date", limit: 200, throwOnError: true }).catch((err) => {
        warnSecondary("batch records")(err);
        return [];
      }),
      productService.getActiveProducts().catch((err) => {
        warnSecondary("products")(err);
        return [];
      }),
      loadYieldSettings().catch((err) => {
        warnSecondary("yield settings")(err);
        return DEFAULT_YIELD_SETTINGS;
      }),
    ])
      .then(([d, dt, smp, wk, br, prodRows, ySettings]) => {
        if (!active) return;
        setDocs(Array.isArray(d) ? d : DEFAULT_HACCP_DOCS);
        setDates(Array.isArray(dt) ? dt : DEFAULT_IMPORTANT_DATES);
        setSamples(Array.isArray(smp) ? smp : DEFAULT_RETENTION_SAMPLES);
        setWeeklyData(
          wk && typeof wk === "object"
            ? {
                customDocs: Array.isArray(wk.customDocs) ? wk.customDocs : [],
                checks: wk.checks && typeof wk.checks === "object" ? wk.checks : {},
              }
            : DEFAULT_WEEKLY_VERIFICATION
        );
        setBatches(Array.isArray(br) ? br.filter((b) => !b.deleted) : []);
        setProducts(Array.isArray(prodRows) ? prodRows.filter((p) => p.active !== false && p.status !== "Inactive" && !p.hidden) : []);
        setReworkSettings(ySettings || DEFAULT_YIELD_SETTINGS);
      })
      .catch((err) => {
        if (active) toast.error(err?.message || "Failed to load QA & HACCP data.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    let timer = null;
    const unsub = base44.entities.FormConfig.subscribe((payload) => {
      const changedKey = payload?.new?.key || payload?.old?.key;
      if (changedKey && !["wmg_qa_haccp_docs", "wmg_qa_haccp_dates", "wmg_qa_haccp_samples", "wmg_qa_haccp_weekly_verification"].includes(changedKey)) {
        return;
      }
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        if (!active) return;
        Promise.all([
          loadQaSection("docs", DEFAULT_HACCP_DOCS, { throwOnError: true }),
          loadQaSection("dates", DEFAULT_IMPORTANT_DATES, { throwOnError: true }),
          loadQaSection("samples", DEFAULT_RETENTION_SAMPLES, { throwOnError: true }),
          loadQaSection("weekly_verification", DEFAULT_WEEKLY_VERIFICATION, { throwOnError: true }),
        ])
          .then(([d, dt, smp, wk]) => {
            if (!active) return;
            setDocs(Array.isArray(d) ? d : DEFAULT_HACCP_DOCS);
            setDates(Array.isArray(dt) ? dt : DEFAULT_IMPORTANT_DATES);
            setSamples(Array.isArray(smp) ? smp : DEFAULT_RETENTION_SAMPLES);
            setWeeklyData(
              wk && typeof wk === "object"
                ? {
                    customDocs: Array.isArray(wk.customDocs) ? wk.customDocs : [],
                    checks: wk.checks && typeof wk.checks === "object" ? wk.checks : {},
                  }
                : DEFAULT_WEEKLY_VERIFICATION
            );
          })
          .catch((err) => {
            console.warn("[QaHaccp] Realtime FormConfig reload failed:", err?.message || err);
          });
      }, 350);
    }, 0);
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
      unsub?.();
    };
  }, []);

  const packagingLineOptions = useMemo(() => {
    const map = new Map();
    ACTUAL_PACKAGING_LINES.forEach((line) => map.set(line.toUpperCase(), line));
    products.forEach((p) => {
      const raw = String(p.line_type || "").trim();
      if (!raw) return;
      const key = raw.toUpperCase();
      if (!map.has(key)) map.set(key, raw);
    });
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [products]);

  const productOptions = useMemo(
    () =>
      products
        .filter((p) => p.product_name)
        .map((p) => ({
          value: p.product_name,
          label: p.product_name,
          sublabel: [p.product_code, p.brand].filter(Boolean).join(" · ") || undefined,
          meta: {
            product_id: p.id || "",
            product_code: p.product_code || "",
          },
        })),
    [products]
  );

  // Retention sample dropdown uses Product Name (not Carton Description)
  const retentionProductLookup = useMemo(() => {
    const byCartonDesc = new Map();
    const byCode = new Map();
    const byDisplayKey = new Map();
    products.forEach((p) => {
      const displayName = productDisplayName(p);
      if (!displayName) return;
      const cartonKey = String(p.product_name || "").trim().toLowerCase();
      if (cartonKey && !byCartonDesc.has(cartonKey)) {
        byCartonDesc.set(cartonKey, displayName);
      }
      const codeKey = String(p.product_code || "").trim().toLowerCase();
      if (codeKey && !byCode.has(codeKey)) {
        byCode.set(codeKey, displayName);
      }
      const key = displayName.toLowerCase();
      const existing = byDisplayKey.get(key);
      if (!existing) {
        byDisplayKey.set(key, {
          value: displayName,
          label: displayName,
          codes: p.product_code ? [p.product_code] : [],
          brands: p.brand ? [p.brand] : [],
        });
      } else {
        if (p.product_code && !existing.codes.includes(p.product_code)) {
          existing.codes.push(p.product_code);
        }
        if (p.brand && !existing.brands.includes(p.brand)) {
          existing.brands.push(p.brand);
        }
      }
    });
    const options = Array.from(byDisplayKey.values())
      .map((item) => ({
        value: item.value,
        label: item.label,
        sublabel: [...item.brands, ...item.codes].filter(Boolean).join(" · ") || undefined,
      }))
      .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: "base" }));
    return { options, byCartonDesc, byCode, byDisplayKey };
  }, [products]);

  const retentionProductOptions = retentionProductLookup.options;

  const resolveRetentionProductName = (raw) => {
    const trimmed = String(raw || "").trim();
    if (!trimmed) return "";
    const lower = trimmed.toLowerCase();
    const exactDisplay = retentionProductLookup.byDisplayKey.get(lower);
    if (exactDisplay) return exactDisplay.value;
    const mapped = retentionProductLookup.byCartonDesc.get(lower) || retentionProductLookup.byCode.get(lower);
    if (mapped) return mapped;
    return deriveDisplayName(trimmed) || trimmed;
  };

  const holdFields = useMemo(
    () => [
      { key: "batch_number", label: "Batch #", required: true, placeholder: "e.g. DSJ291026A" },
      { key: "product_name", label: "Product", type: "select", options: productOptions, allowCustom: true, required: true },
      { key: "product_code", label: "Product Code", placeholder: "Auto-filled or optional SKU code" },
      { key: "production_line", label: "Packaging Line", type: "select", options: packagingLineOptions },
      { key: "hold_qty", label: "Hold Quantity (pcs)", type: "number", placeholder: "e.g. 240" },
      { key: "hold_reason", label: "Hold Reason", type: "textarea", required: true, placeholder: "Reason batch is placed on quarantine/hold" },
      { key: "held_by", label: "Held By", default: actingUserName(user) || "" },
      { key: "owner", label: "Owner", default: actingUserName(user) || "" },
      { key: "release_approval", label: "Release Approval / Disposition", placeholder: "QA disposition or approver name" },
      { key: "notes", label: "Notes", type: "textarea" },
      { key: "evidence_file", label: "Evidence", type: "file" },
    ],
    [productOptions, packagingLineOptions, user]
  );

  const persistDocs = async (next) => {
    const prev = docs;
    setDocs(next);
    try {
      await saveQaSection("docs", next);
      return true;
    } catch (err) {
      setDocs(prev);
      toast.error(err?.message || "Failed to sync HACCP documents to database.");
      return false;
    }
  };
  const persistDates = async (next) => {
    const prev = dates;
    setDates(next);
    try {
      await saveQaSection("dates", next);
      return true;
    } catch (err) {
      setDates(prev);
      toast.error(err?.message || "Failed to sync important dates to database.");
      return false;
    }
  };
  const persistSamples = async (next) => {
    const prev = samples;
    setSamples(next);
    try {
      await saveQaSection("samples", next);
      return true;
    } catch (err) {
      setSamples(prev);
      toast.error(err?.message || "Failed to sync retention samples to database.");
      return false;
    }
  };
  const persistWeeklyData = async (next) => {
    const prev = weeklyDataRef.current;
    weeklyDataRef.current = next;
    setWeeklyData(next);
    try {
      await saveQaSection("weekly_verification", next);
      return true;
    } catch (err) {
      weeklyDataRef.current = prev;
      setWeeklyData(prev);
      toast.error(err?.message || "Failed to sync weekly document verification to database.");
      return false;
    }
  };

  // Weekly verified documents (custom weekly checks only, independent from HACCP Documentation)
  const weekKey = toIsoLocal(weekMonday);
  const weekChecks = weeklyData.checks?.[weekKey] || {};
  const allWeeklyDocs = useMemo(
    () =>
      (weeklyData.customDocs || []).map((d) => ({
        id: `weekly:${d.id}`,
        rawId: d.id,
        document_name: d.document_name,
        pic: d.pic || "",
        defaultRemarks: d.remarks || "",
      })),
    [weeklyData.customDocs]
  );

  const verifiedWeeklyCount = allWeeklyDocs.filter((d) => Boolean(weekChecks[d.id]?.verified)).length;
  const weeklyPct = allWeeklyDocs.length ? Math.round((verifiedWeeklyCount / allWeeklyDocs.length) * 100) : 0;

  const toggleWeeklyVerify = async (docRow) => {
    if (!canEditQa) return;
    const current = weeklyDataRef.current;
    const currentWeekChecks = current.checks?.[weekKey] || {};
    const prevEntry = currentWeekChecks[docRow.id] || {};
    const nextVerified = !prevEntry.verified;
    const nextWeekChecks = {
      ...currentWeekChecks,
      [docRow.id]: {
        ...prevEntry,
        verified: nextVerified,
        verified_by: nextVerified ? actingUserName(user) || user?.name || user?.email || "QA/QC" : "",
        verified_at: nextVerified ? new Date().toISOString() : "",
      },
    };
    const ok = await persistWeeklyData({
      ...current,
      checks: { ...(current.checks || {}), [weekKey]: nextWeekChecks },
    });
    if (ok) {
      toast.success(nextVerified ? `"${docRow.document_name}" verified for this week.` : `"${docRow.document_name}" marked pending.`);
    }
  };

  const updateWeeklyRemark = async (docRow, remarkText) => {
    if (!canEditQa) return false;
    const current = weeklyDataRef.current;
    const currentWeekChecks = current.checks?.[weekKey] || {};
    const prevEntry = currentWeekChecks[docRow.id] || {};
    const nextWeekChecks = {
      ...currentWeekChecks,
      [docRow.id]: {
        ...prevEntry,
        remarks: remarkText,
      },
    };
    return await persistWeeklyData({
      ...current,
      checks: { ...(current.checks || {}), [weekKey]: nextWeekChecks },
    });
  };

  const openAddWeeklyDoc = () => {
    setEditingWeeklyDocId(null);
    setNewWeeklyDoc({ document_name: "", pic: "", remarks: "" });
    setWeeklyDocModalOpen(true);
  };

  const openEditWeeklyDoc = (docRow) => {
    setEditingWeeklyDocId(docRow.rawId);
    setNewWeeklyDoc({
      document_name: docRow.document_name || "",
      pic: docRow.pic || "",
      remarks: docRow.defaultRemarks || "",
    });
    setWeeklyDocModalOpen(true);
  };

  const pruneWeeklyChecksForDocKey = (checks, docKey) => {
    if (!checks || typeof checks !== "object") return { nextChecks: checks || {}, changed: false };
    let changed = false;
    const nextChecks = {};
    for (const [wk, weekMap] of Object.entries(checks)) {
      if (!weekMap || typeof weekMap !== "object") continue;
      if (Object.prototype.hasOwnProperty.call(weekMap, docKey)) {
        changed = true;
        const { [docKey]: _removed, ...rest } = weekMap;
        if (Object.keys(rest).length > 0) nextChecks[wk] = rest;
      } else {
        nextChecks[wk] = weekMap;
      }
    }
    return { nextChecks, changed };
  };

  const deleteWeeklyDoc = async (rawId) => {
    if (!window.confirm("Remove this custom weekly document?")) return;
    const current = weeklyDataRef.current;
    const nextCustom = (current.customDocs || []).filter((d) => d.id !== rawId);
    const { nextChecks } = pruneWeeklyChecksForDocKey(current.checks, `weekly:${rawId}`);
    const ok = await persistWeeklyData({ ...current, customDocs: nextCustom, checks: nextChecks });
    if (ok) toast.success("Weekly document removed.");
  };

  // KPI metrics
  const doneDocsCount = docs.filter((d) => d.status === "Done").length;
  const pctDone = docs.length ? Math.round((doneDocsCount / docs.length) * 100) : 0;
  const dueIn7Days =
    dates.filter((d) => {
      const diff = daysDiff(d.date);
      return diff !== null && diff >= 0 && diff <= 7;
    }).length +
    docs.filter((d) => d.status === "Due soon").length;
  const overdueDatesCount =
    dates.filter((d) => {
      const diff = daysDiff(d.date);
      return diff !== null && diff < 0;
    }).length +
    docs.filter((d) => d.status === "Overdue").length;
  const certsExpiring90 = dates.filter((d) => {
    if (d.category !== "Certification") return false;
    const diff = daysDiff(d.date);
    return diff !== null && diff >= 0 && diff <= 90;
  }).length;

  // Calendar grid helpers
  const calYear = calCursor.getFullYear();
  const calMonth = calCursor.getMonth();
  const monthLabel = calCursor.toLocaleDateString("en-US", { month: "long", year: "numeric" });
  const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
  const firstWeekday = (new Date(calYear, calMonth, 1).getDay() + 6) % 7; // Mon=0 .. Sun=6
  const calendarCells = useMemo(() => {
    const cells = [];
    for (let i = 0; i < firstWeekday; i++) cells.push(null);
    for (let day = 1; day <= daysInMonth; day++) {
      const iso = `${calYear}-${String(calMonth + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      const evts = dates.filter((d) => String(d.date || "").slice(0, 10) === iso);
      cells.push({ day, iso, evts });
    }
    return cells;
  }, [calYear, calMonth, firstWeekday, daysInMonth, dates]);

  const weekCells = useMemo(() => {
    const start = new Date(calCursor);
    const dow = (start.getDay() + 6) % 7; // Mon=0 .. Sun=6
    start.setDate(start.getDate() - dow);
    const out = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      const evts = dates.filter((ev) => String(ev.date || "").slice(0, 10) === iso);
      out.push({ day: d.getDate(), iso, evts });
    }
    return out;
  }, [calCursor, dates]);

  const sortedDates = useMemo(
    () => [...dates].sort((a, b) => String(a.date || "").localeCompare(String(b.date || ""))),
    [dates]
  );

  // Import spreadsheet (.xlsx / .csv)
  const handleSpreadsheetImport = async (file) => {
    if (!file) return;
    try {
      const XLSX = await import("xlsx");
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: "array", cellDates: true });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(ws, { defval: "" });
      const imported = rows
        .map((r, idx) => {
          const norm = {};
          Object.entries(r).forEach(([k, v]) => {
            norm[String(k).trim().toLowerCase()] = v;
          });
          const document_name = String(norm["document name"] || norm["document"] || norm["name"] || "").trim();
          if (!document_name) return null;
          const rawDueVal = norm["due date"] ?? norm["due_date"] ?? "";
          let isoDue = "";
          if (rawDueVal instanceof Date && !Number.isNaN(rawDueVal.getTime())) {
            isoDue = toIsoLocal(rawDueVal);
          } else {
            const rawDue = String(rawDueVal).trim();
            if (/^\d{4}-\d{2}-\d{2}/.test(rawDue)) {
              isoDue = rawDue.slice(0, 10);
            } else if (/^\d{1,2}[/-]\d{1,2}[/-]\d{4}$/.test(rawDue)) {
              const [dPart, mPart, yPart] = rawDue.split(/[/-]/);
              isoDue = `${yPart}-${mPart.padStart(2, "0")}-${dPart.padStart(2, "0")}`;
            } else if (rawDue) {
              const parsed = new Date(rawDue);
              if (!Number.isNaN(parsed.getTime())) isoDue = toIsoLocal(parsed);
            }
          }
          const matchedStatus = DOC_STATUSES.find(
            (st) => st.toLowerCase() === String(norm["status"] || "").trim().toLowerCase()
          );
          return {
            id: `imp-${Date.now()}-${idx}`,
            document_name,
            pic: String(norm["pic"] || norm["owner"] || "QA/QC Team").trim(),
            remarks: String(norm["remarks"] || norm["notes"] || "").trim(),
            due_date: isoDue || (typeof rawDueVal === "string" ? rawDueVal.trim() : ""),
            status: matchedStatus || "In progress",
          };
        })
        .filter(Boolean);

      if (!imported.length) {
        toast.error("No valid rows found. Columns expected: document name, PIC, remarks, due date.");
        return;
      }
      const ok = await persistDocs([...imported, ...docs]);
      if (ok) toast.success(`Imported ${imported.length} document(s).`);
    } catch (err) {
      toast.error(err?.message || "Failed to import spreadsheet.");
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  // Cooked yesterday / Quality Control data
  const yesterdayIso = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return toIsoLocal(d);
  }, []);

  const cookedGroups = useMemo(() => {
    let yBatches = batches.filter((b) => String(b.production_date || "").slice(0, 10) === yesterdayIso);
    if (!yBatches.length && batches.length > 0) {
      const latestDate = String(batches[0]?.production_date || "").slice(0, 10);
      if (latestDate) {
        yBatches = batches.filter((b) => String(b.production_date || "").slice(0, 10) === latestDate);
      }
    }
    if (!yBatches.length) return [];
    const byProd = new Map();
    yBatches.forEach((b) => {
      const key = b.product_code || b.product_name || "PROD";
      if (!byProd.has(key)) {
        const prefix = String(b.batch_number || key).replace(/[^A-Za-z]/g, "").slice(0, 3).toUpperCase() || "BCH";
        const pName = b.product_name || b.product_code || key;
        byProd.set(key, {
          code: prefix,
          product: pName,
          batch: b.batch_number,
          batchesCount: 0,
        });
      }
      byProd.get(key).batchesCount += 1;
    });
    return Array.from(byProd.values());
  }, [batches, yesterdayIso]);

  const cookedDisplayDate = useMemo(() => {
    const yBatches = batches.filter((b) => String(b.production_date || "").slice(0, 10) === yesterdayIso);
    if (yBatches.length > 0) return yesterdayIso;
    const latest = String(batches[0]?.production_date || "").slice(0, 10);
    return latest || yesterdayIso;
  }, [batches, yesterdayIso]);

  const openAddDate = (presetIso = "") => {
    setEditingDateId(null);
    setNewDate({ title: "", category: "Document due", date: presetIso || "" });
    setDateModalOpen(true);
  };

  const openEditDate = (item) => {
    setEditingDateId(item.id);
    setNewDate({ title: item.title || "", category: item.category || "Document due", date: String(item.date || "").slice(0, 10) });
    setDateModalOpen(true);
  };

  const deleteDate = async (id) => {
    if (!window.confirm("Remove this important date?")) return;
    const ok = await persistDates(dates.filter((d) => d.id !== id));
    if (ok) toast.success("Important date removed.");
  };

  const openAddDoc = () => {
    setEditingDocId(null);
    setNewDoc({ document_name: "", pic: "", remarks: "", due_date: "", status: "In progress" });
    setDocModalOpen(true);
  };

  const openEditDoc = (doc) => {
    setEditingDocId(doc.id);
    setNewDoc({
      document_name: doc.document_name || "",
      pic: doc.pic || "",
      remarks: doc.remarks || "",
      due_date: String(doc.due_date || "").slice(0, 10),
      status: DOC_STATUSES.includes(doc.status) ? doc.status : "In progress",
    });
    setDocModalOpen(true);
  };

  const deleteDoc = async (id) => {
    if (!window.confirm("Delete this HACCP document?")) return;
    const ok = await persistDocs(docs.filter((d) => d.id !== id));
    if (ok) {
      toast.success("Document deleted.");
    }
  };

  const openAddSample = () => {
    setEditingSampleId(null);
    setNewSample(EMPTY_SAMPLE);
    setSampleModalOpen(true);
  };

  const openEditSample = (s) => {
    setEditingSampleId(s.id);
    setNewSample({
      product: resolveRetentionProductName(s.product),
      batch_number: s.batch_number || "",
      number_of_sample: s.number_of_sample ?? "",
      ph: s.ph ?? "",
      brix: s.brix ?? "",
      keep_until: String(s.keep_until || "").slice(0, 10),
      remarks: s.remarks || "",
    });
    setSampleModalOpen(true);
  };

  const deleteSample = async (id) => {
    if (!window.confirm("Delete this retention sample?")) return;
    const ok = await persistSamples(samples.filter((s) => s.id !== id));
    if (ok) toast.success("Retention sample deleted.");
  };

  const handleRetentionSamplesImport = async (importedRows) => {
    if (!Array.isArray(importedRows) || !importedRows.length) return false;
    const ok = await persistSamples([...importedRows, ...samples]);
    if (ok) {
      toast.success(`Imported ${importedRows.length} retention sample${importedRows.length === 1 ? "" : "s"}.`);
    }
    return ok;
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#f7ecde] flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-[#efd5b6] border-t-[#51426e] rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f7ecde] text-[#3d3154] p-4 sm:p-6 space-y-4 sm:space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <h2 className="text-lg sm:text-xl font-semibold text-[#51426e]">QA &amp; HACCP Safety</h2>
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          {tab === "certifications" && canEditQa && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => handleSpreadsheetImport(e.target.files?.[0])}
              />
              <Button
                variant="outline"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
                className="flex-1 sm:flex-none min-h-[44px] sm:min-h-[38px] bg-[#fffdf9] border-[#bfbcb4] text-[#51426e] hover:bg-[#efd5b6]"
              >
                <Upload className="w-4 h-4 mr-1.5" /> Import
              </Button>
              <Button
                size="sm"
                onClick={() => openAddDate("")}
                className="flex-1 sm:flex-none min-h-[44px] sm:min-h-[38px] bg-[#51426e] hover:bg-[#3f3257] text-white"
              >
                <Plus className="w-4 h-4 mr-1" /> Add Date
              </Button>
            </>
          )}
          {tab === "control" && canEditQa && (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setSampleImportOpen(true)}
                className="flex-1 sm:flex-none min-h-[44px] sm:min-h-[38px] bg-[#fffdf9] border-[#bfbcb4] text-[#51426e] hover:bg-[#efd5b6]"
              >
                <Upload className="w-4 h-4 mr-1.5" /> Import
              </Button>
              <Button
                size="sm"
                onClick={openAddSample}
                className="flex-1 sm:flex-none min-h-[44px] sm:min-h-[38px] bg-[#51426e] hover:bg-[#3f3257] text-white"
              >
                <Plus className="w-4 h-4 mr-1" /> Add Item
              </Button>
            </>
          )}
          {tab === "rework" && canEditYieldSettings(user) && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setReworkSettingsOpen(true)}
              className="flex-1 sm:flex-none min-h-[44px] sm:min-h-[38px] bg-[#fffdf9] border-[#bfbcb4] text-[#51426e] hover:bg-[#efd5b6]"
            >
              <Settings2 className="w-4 h-4 mr-1.5" /> Rework Settings
            </Button>
          )}
          {canRaiseCapa && <RaiseCapaButton className="w-full sm:w-auto" />}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-4 sm:gap-6 overflow-x-auto no-scrollbar border-b border-[#bfbcb4] -mx-1 px-1">
        <button
          type="button"
          onClick={() => handleTabChange("certifications")}
          className={`shrink-0 whitespace-nowrap min-h-[44px] pb-2.5 pt-1 text-sm font-medium border-b-2 transition-colors ${
            tab === "certifications" ? "border-[#51426e] text-[#51426e] font-semibold" : "border-transparent text-[#756256] hover:text-[#51426e]"
          }`}
        >
          QA / Certifications
        </button>
        <button
          type="button"
          onClick={() => handleTabChange("control")}
          className={`shrink-0 whitespace-nowrap min-h-[44px] pb-2.5 pt-1 text-sm font-medium border-b-2 transition-colors ${
            tab === "control" ? "border-[#51426e] text-[#51426e] font-semibold" : "border-transparent text-[#756256] hover:text-[#51426e]"
          }`}
        >
          Quality Control
        </button>
        <button
          type="button"
          onClick={() => handleTabChange("holds")}
          className={`shrink-0 whitespace-nowrap min-h-[44px] pb-2.5 pt-1 text-sm font-medium border-b-2 transition-colors ${
            tab === "holds" ? "border-[#51426e] text-[#51426e] font-semibold" : "border-transparent text-[#756256] hover:text-[#51426e]"
          }`}
        >
          Product Holds
        </button>
        <button
          type="button"
          onClick={() => handleTabChange("rework")}
          className={`shrink-0 whitespace-nowrap min-h-[44px] pb-2.5 pt-1 text-sm font-medium border-b-2 transition-colors ${
            tab === "rework" ? "border-[#51426e] text-[#51426e] font-semibold" : "border-transparent text-[#756256] hover:text-[#51426e]"
          }`}
        >
          Rework Items
        </button>
        <button
          type="button"
          onClick={() => handleTabChange("tasks")}
          className={`shrink-0 whitespace-nowrap min-h-[44px] pb-2.5 pt-1 text-sm font-medium border-b-2 transition-colors ${
            tab === "tasks" ? "border-[#51426e] text-[#51426e] font-semibold" : "border-transparent text-[#756256] hover:text-[#51426e]"
          }`}
        >
          Task
        </button>
      </div>

      {/* TAB 1: QA / Certifications */}
      {tab === "certifications" && (
        <div className="space-y-4">
          {/* 4 KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <div className="rounded-xl bg-[#111827] border border-[#1e293b] p-4">
              <p className="text-xs text-slate-400">HACCP docs done</p>
              <p className="text-xl font-semibold text-cyan-400 mt-1">{doneDocsCount} of {docs.length}</p>
            </div>
            <div className="rounded-xl bg-[#111827] border border-[#1e293b] p-4">
              <p className="text-xs text-slate-400">Due in 7 days</p>
              <p className="text-xl font-semibold text-amber-400 mt-1">{dueIn7Days}</p>
            </div>
            <div className="rounded-xl bg-[#111827] border border-[#1e293b] p-4">
              <p className="text-xs text-slate-400">Overdue</p>
              <p className="text-xl font-semibold text-rose-400 mt-1">{overdueDatesCount}</p>
            </div>
            <div className="rounded-xl bg-[#111827] border border-[#1e293b] p-4">
              <p className="text-xs text-slate-400">Certs expiring (90d)</p>
              <p className="text-xl font-semibold text-white mt-1">{certsExpiring90}</p>
            </div>
          </div>

          {/* Calendar + Upcoming dates */}
          <div className="grid grid-cols-1 lg:grid-cols-[1.45fr_1fr] gap-4">
            <div className="rounded-xl bg-[#111827] border border-[#1e293b] p-3.5 sm:p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  {calMode !== "agenda" ? (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          setCalCursor(
                            calMode === "week"
                              ? new Date(calCursor.getFullYear(), calCursor.getMonth(), calCursor.getDate() - 7)
                              : new Date(calYear, calMonth - 1, 1)
                          )
                        }
                        className="h-9 w-9 sm:h-8 sm:w-8 inline-flex items-center justify-center rounded-lg hover:bg-[#1e293b] text-slate-400"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <span className="text-sm font-semibold text-white">
                        {calMode === "week" ? formatWeekRange(getWeekStartMonday(calCursor)) : monthLabel}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setCalCursor(
                            calMode === "week"
                              ? new Date(calCursor.getFullYear(), calCursor.getMonth(), calCursor.getDate() + 7)
                              : new Date(calYear, calMonth + 1, 1)
                          )
                        }
                        className="h-9 w-9 sm:h-8 sm:w-8 inline-flex items-center justify-center rounded-lg hover:bg-[#1e293b] text-slate-400"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </>
                  ) : (
                    <span className="text-sm font-semibold text-white">Scheduled Dates ({sortedDates.length})</span>
                  )}
                </div>
                <div className="flex items-center gap-1 text-xs text-slate-400">
                  {["month", "week", "agenda"].map((m, idx) => (
                    <React.Fragment key={m}>
                      {idx > 0 && <span className="text-slate-600">·</span>}
                      <button
                        type="button"
                        onClick={() => {
                          if (m === "week") {
                            const now = new Date();
                            if (calCursor.getFullYear() === now.getFullYear() && calCursor.getMonth() === now.getMonth()) {
                              setCalCursor(now);
                            }
                          }
                          setCalMode(m);
                        }}
                        className={`min-h-[36px] px-2 py-1 rounded capitalize ${calMode === m ? "text-cyan-300 font-semibold" : "text-slate-400 hover:text-slate-200"}`}
                      >
                        {m}
                      </button>
                    </React.Fragment>
                  ))}
                </div>
              </div>

              {calMode === "agenda" ? (
                <div className="space-y-2 max-h-64 overflow-y-auto">
                  {sortedDates.length === 0 && (
                    <p className="text-xs text-slate-500 py-4 text-center">No scheduled events.</p>
                  )}
                  {sortedDates.map((d) => {
                    const cat = categoryMeta(d.category);
                    return (
                      <div key={d.id} className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 rounded-lg bg-[#0b1120] border border-[#1e293b] px-3 py-2 text-xs">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className={`w-2 h-2 rounded-full shrink-0 ${cat.dot}`} />
                          <span className="text-slate-200 font-medium truncate">{d.title}</span>
                          <span className="text-slate-500 shrink-0">· {d.category}</span>
                        </div>
                        <span className="text-slate-400 whitespace-nowrap pl-4 sm:pl-0">{fmtShortDate(d.date)}</span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-7 gap-1 text-[11px] text-slate-400 text-center">
                    {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
                      <div key={d} className="py-1">{d}</div>
                    ))}
                  </div>
                  <div className="grid grid-cols-7 gap-1">
                    {(calMode === "week" ? weekCells : calendarCells).map((cell, idx) =>
                      !cell ? (
                        <div key={`empty-${idx}`} className="min-h-[44px] sm:h-12 rounded-md bg-[#0b1120]/40" />
                      ) : (
                        <button
                          key={cell.iso}
                          type="button"
                          disabled={!canEditQa}
                          onClick={() => canEditQa && openAddDate(cell.iso)}
                          title={canEditQa ? `Add important date on ${fmtLongDate(cell.iso)}` : undefined}
                          className={`min-h-[44px] sm:h-12 rounded-md bg-[#0b1120] border border-[#1e293b]/70 p-1 sm:p-1.5 flex flex-col justify-between text-left ${
                            canEditQa ? "hover:border-cyan-400/60 hover:bg-[#132238] cursor-pointer transition-colors" : "cursor-default"
                          }`}
                        >
                          <span className="text-[11px] text-slate-300">{cell.day}</span>
                          <div className="space-y-0.5 w-full">
                            {cell.evts.slice(0, 2).map((ev) => {
                              const cat = categoryMeta(ev.category);
                              return <div key={ev.id} title={`${ev.title} (${ev.category})`} className={`h-1.5 rounded-full ${cat.bar}`} />;
                            })}
                          </div>
                        </button>
                      )
                    )}
                  </div>
                </>
              )}

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-1 text-[11px] text-slate-400">
                {DATE_CATEGORIES.map((c) => (
                  <span key={c.key} className="inline-flex items-center gap-1.5">
                    <span className={`w-2 h-2 rounded-full ${c.dot}`} />
                    {c.label}
                  </span>
                ))}
              </div>
            </div>

            <div className="rounded-xl bg-[#111827] border border-[#1e293b] p-3.5 sm:p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-white">Upcoming dates</h3>
                {canEditQa && (
                  <button
                    type="button"
                    onClick={() => openAddDate("")}
                    className="min-h-[36px] px-2 text-cyan-300 hover:text-cyan-200 inline-flex items-center gap-1 text-xs font-medium"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add date
                  </button>
                )}
              </div>
              <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
                {sortedDates.map((item) => {
                  const diff = daysDiff(item.date);
                  const badge =
                    diff === null ? "" : diff < 0 ? "Overdue" : diff === 0 ? "Today" : `${diff} days`;
                  const badgeClass =
                    diff !== null && diff < 0
                      ? "bg-rose-500/15 text-rose-300 border-rose-500/30"
                      : diff !== null && diff <= 7
                      ? "bg-amber-500/15 text-amber-300 border-amber-500/30"
                      : "bg-slate-700/40 text-slate-300 border-slate-600/40";
                  const suffix =
                    item.category === "Document due" ? " · document" : item.category ? ` · ${item.category.toLowerCase()}` : "";
                  return (
                    <div key={item.id} className="flex items-start justify-between gap-2 border-b border-[#1e293b]/70 pb-2.5 last:border-none">
                      <div className="space-y-0.5 min-w-0">
                        <p className="text-xs font-medium text-slate-100 truncate">
                          {item.title}
                          <span className="text-slate-400 font-normal">{suffix}</span>
                        </p>
                        <div className="flex items-center gap-2 text-[11px] text-slate-400">
                          <span>{fmtShortDate(item.date)}</span>
                          {badge && <span className={`px-1.5 py-0.5 rounded border text-[10px] ${badgeClass}`}>{badge}</span>}
                        </div>
                      </div>
                      {canEditQa && (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => openEditDate(item)}
                            className="h-8 w-8 inline-flex items-center justify-center rounded text-slate-400 hover:text-cyan-300 hover:bg-[#1e293b]"
                            title="Edit date"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteDate(item.id)}
                            className="h-8 w-8 inline-flex items-center justify-center rounded text-slate-400 hover:text-rose-400 hover:bg-[#1e293b]"
                            title="Delete date"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
                {sortedDates.length === 0 && <p className="text-xs text-slate-500">No upcoming dates.</p>}
              </div>
            </div>
          </div>

          {/* Progress of HACCP documentation */}
          <div className="rounded-xl bg-[#111827] border border-[#1e293b] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#1e293b] space-y-2">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <h3 className="text-sm font-semibold text-white">HACCP Documentation</h3>
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-xs text-slate-400">{doneDocsCount}/{docs.length} done · {pctDone}%</span>
                  {canEditQa && (
                    <Button
                      size="sm"
                      onClick={openAddDoc}
                      className="min-h-[38px] sm:min-h-[34px] px-3 text-xs bg-cyan-500/20 border border-cyan-400/50 text-cyan-300 hover:bg-cyan-500/30"
                    >
                      <Plus className="w-3.5 h-3.5 mr-1" /> Add doc
                    </Button>
                  )}
                </div>
              </div>
              <div className="w-full h-1.5 rounded-full bg-[#1e293b] overflow-hidden">
                <div className="h-full bg-emerald-500 transition-all duration-300" style={{ width: `${pctDone}%` }} />
              </div>
            </div>
            <TableScrollBox>
              <table className="w-full min-w-[680px] text-xs">
                <thead className="bg-[#0b1120]/60 text-slate-400 border-b border-[#1e293b] whitespace-nowrap">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-medium">Document name</th>
                    <th className="text-left px-4 py-2.5 font-medium">PIC</th>
                    <th className="text-left px-4 py-2.5 font-medium">Remarks</th>
                    <th className="text-left px-4 py-2.5 font-medium">Due date</th>
                    <th className="text-left px-4 py-2.5 font-medium">Status</th>
                    {canEditQa && <th className="text-right px-4 py-2.5 font-medium">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1e293b]">
                  {docs.length === 0 && (
                    <tr>
                      <td colSpan={canEditQa ? 6 : 5} className="px-4 py-6 text-center text-slate-500">
                        No HACCP documents yet.
                      </td>
                    </tr>
                  )}
                  {docs.map((doc) => {
                    const currentStatus = DOC_STATUSES.includes(doc.status) ? doc.status : "In progress";
                    return (
                      <tr key={doc.id} className="hover:bg-[#1e293b]/30">
                        <td className="px-4 py-2.5 text-slate-100 font-medium">{doc.document_name}</td>
                        <td className="px-4 py-2.5 text-slate-200 font-medium whitespace-nowrap">{doc.pic || "—"}</td>
                        <td className="px-4 py-2.5 text-slate-400">{doc.remarks || "—"}</td>
                        <td className="px-4 py-2.5 text-slate-200 font-medium whitespace-nowrap">{fmtShortDate(doc.due_date)}</td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          {canEditQa ? (
                            <Select
                              value={currentStatus}
                              onValueChange={async (nextStatus) => {
                                const ok = await persistDocs(docs.map((d) => (d.id === doc.id ? { ...d, status: nextStatus } : d)));
                                if (ok) toast.success(`Status updated to "${nextStatus}".`);
                              }}
                            >
                              <SelectTrigger
                                className={`h-8 w-[130px] text-[11px] font-medium px-2.5 ${STATUS_PILL[currentStatus] || STATUS_PILL["In progress"]}`}
                              >
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {DOC_STATUSES.map((st) => (
                                  <SelectItem key={st} value={st}>{st}</SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          ) : (
                            <span className={`px-2 py-0.5 rounded text-[11px] font-medium ${STATUS_PILL[currentStatus] || STATUS_PILL["In progress"]}`}>
                              {currentStatus}
                            </span>
                          )}
                        </td>
                        {canEditQa && (
                          <td className="px-4 py-2.5 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => openEditDoc(doc)}
                              className="h-8 w-8 inline-flex items-center justify-center rounded text-slate-400 hover:text-cyan-300 hover:bg-[#1e293b] mr-1"
                              title="Edit document"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => deleteDoc(doc.id)}
                              className="h-8 w-8 inline-flex items-center justify-center rounded text-slate-400 hover:text-rose-400 hover:bg-[#1e293b]"
                              title="Delete document"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </TableScrollBox>
          </div>

          {/* Documents verified weekly (custom weekly checks) */}
          <div className="rounded-xl bg-[#111827] border border-[#1e293b] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#1e293b] space-y-2.5">
              <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5">
                <div>
                  <h3 className="text-sm font-semibold text-white">Weekly Document Verification</h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Custom Weekly Checks
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex items-center gap-1 rounded-lg bg-[#0b1120] border border-[#1e293b] px-1.5 py-1 text-xs">
                    <button
                      type="button"
                      onClick={() =>
                        setWeekMonday((prev) => new Date(prev.getFullYear(), prev.getMonth(), prev.getDate() - 7))
                      }
                      className="h-8 w-8 inline-flex items-center justify-center rounded hover:bg-[#1e293b] text-slate-400 hover:text-white"
                      title="Previous week"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <span className="px-1.5 text-[11px] font-medium text-slate-200 whitespace-nowrap">
                      {formatWeekRange(weekMonday)}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setWeekMonday((prev) => new Date(prev.getFullYear(), prev.getMonth(), prev.getDate() + 7))
                      }
                      className="h-8 w-8 inline-flex items-center justify-center rounded hover:bg-[#1e293b] text-slate-400 hover:text-white"
                      title="Next week"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setWeekMonday(getWeekStartMonday(new Date()))}
                      className="ml-0.5 px-2 py-1 min-h-[32px] rounded text-[11px] text-cyan-300 hover:bg-[#1e293b]"
                    >
                      This week
                    </button>
                  </div>
                  <span className="text-xs text-slate-400">
                    {verifiedWeeklyCount}/{allWeeklyDocs.length} verified · {weeklyPct}%
                  </span>
                  {canEditQa && (
                    <Button
                      size="sm"
                      onClick={openAddWeeklyDoc}
                      className="min-h-[38px] sm:min-h-[34px] px-3 text-xs bg-cyan-500/20 border border-cyan-400/50 text-cyan-300 hover:bg-cyan-500/30"
                    >
                      <Plus className="w-3.5 h-3.5 mr-1" /> Add weekly doc
                    </Button>
                  )}
                </div>
              </div>
              <div className="w-full h-1.5 rounded-full bg-[#1e293b] overflow-hidden">
                <div className="h-full bg-emerald-500 transition-all duration-300" style={{ width: `${weeklyPct}%` }} />
              </div>
            </div>
            <TableScrollBox>
              <table className="w-full min-w-[740px] text-xs">
                <thead className="bg-[#0b1120]/60 text-slate-400 border-b border-[#1e293b] whitespace-nowrap">
                  <tr>
                    <th className="w-10 px-4 py-2.5 text-center font-medium">Done</th>
                    <th className="text-left px-4 py-2.5 font-medium">Document name</th>
                    <th className="text-left px-4 py-2.5 font-medium">PIC</th>
                    <th className="text-left px-4 py-2.5 font-medium">Status</th>
                    <th className="text-left px-4 py-2.5 font-medium">Verified</th>
                    <th className="text-left px-4 py-2.5 font-medium">Weekly remarks</th>
                    {canEditQa && <th className="text-right px-4 py-2.5 font-medium">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1e293b]">
                  {allWeeklyDocs.length === 0 && (
                    <tr>
                      <td colSpan={canEditQa ? 7 : 6} className="px-4 py-6 text-center text-slate-500">
                        No weekly documents yet.
                      </td>
                    </tr>
                  )}
                  {allWeeklyDocs.map((row) => {
                    const entry = weekChecks[row.id] || {};
                    const isVerified = Boolean(entry.verified);
                    const remarkVal = entry.remarks !== undefined ? entry.remarks : row.defaultRemarks;
                    return (
                      <tr key={row.id} className="hover:bg-[#1e293b]/30">
                        <td className="px-4 py-2.5 text-center">
                          <Checkbox
                            checked={isVerified}
                            disabled={!canEditQa}
                            onCheckedChange={() => toggleWeeklyVerify(row)}
                            className="border-slate-600 data-[state=checked]:bg-emerald-500 data-[state=checked]:border-emerald-500"
                          />
                        </td>
                        <td className={`px-4 py-2.5 font-medium ${isVerified ? "text-slate-300" : "text-slate-100"}`}>
                          {row.document_name}
                        </td>
                        <td className="px-4 py-2.5 text-slate-200 whitespace-nowrap">{row.pic || "—"}</td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                              isVerified
                                ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                                : "bg-amber-500/15 text-amber-300 border border-amber-500/30"
                            }`}
                          >
                            {isVerified ? "Verified" : "Pending"}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-slate-400 whitespace-nowrap">
                          {isVerified ? (
                            <span>
                              {entry.verified_by || "QA/QC"} · {fmtShortDate(entry.verified_at)}
                            </span>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="px-4 py-2.5 min-w-[180px]">
                          {canEditQa ? (
                            <Input
                              defaultValue={remarkVal}
                              key={`${weekKey}-${row.id}-${remarkVal || ""}`}
                              onBlur={async (e) => {
                                const inputEl = e.target;
                                const val = inputEl.value.trim();
                                if (val !== (remarkVal || "").trim()) {
                                  const ok = await updateWeeklyRemark(row, val);
                                  if (!ok && inputEl) inputEl.value = remarkVal || "";
                                }
                              }}
                              placeholder="Add remark..."
                              className="h-8 text-xs bg-[#0b1120] border-[#293548] text-slate-200"
                            />
                          ) : (
                            <span className="text-slate-400">{remarkVal || "—"}</span>
                          )}
                        </td>
                        {canEditQa && (
                          <td className="px-4 py-2.5 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => openEditWeeklyDoc(row)}
                              className="h-8 w-8 inline-flex items-center justify-center rounded text-slate-400 hover:text-cyan-300 hover:bg-[#1e293b] mr-1"
                              title="Edit weekly document"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => deleteWeeklyDoc(row.rawId)}
                              className="h-8 w-8 inline-flex items-center justify-center rounded text-slate-400 hover:text-rose-400 hover:bg-[#1e293b]"
                              title="Delete weekly document"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </TableScrollBox>
          </div>
        </div>
      )}

      {/* TAB 2: Quality Control */}
      {tab === "control" && (
        <div className="space-y-4">
          {/* Cooked yesterday */}
          <div className="rounded-xl bg-[#0d1c2e] border border-cyan-500/40 p-3.5 sm:p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold text-cyan-300">
                Cooked yesterday · {fmtWeekdayDate(cookedDisplayDate)}
              </p>
              <span className="text-xs text-slate-400">
                {cookedGroups.reduce((s, g) => s + g.batchesCount, 0)} batches · {cookedGroups.length} products
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {cookedGroups.length === 0 && (
                <p className="text-xs text-slate-400 sm:col-span-2 lg:col-span-3">No batches recorded for yesterday.</p>
              )}
              {cookedGroups.map((g) => (
                <div key={`${g.code}-${g.product}`} className="rounded-lg bg-[#111827] border border-[#1e293b] p-3">
                  <p className="text-xs font-semibold text-white">{g.product}</p>
                  <p className="text-[11px] text-slate-400 mt-0.5">{g.code} · {g.batchesCount} batch{g.batchesCount === 1 ? "" : "es"}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Retention sample storage */}
          <div className="rounded-xl bg-[#111827] border border-[#1e293b] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#1e293b] flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-white">Retention Samples</h3>
              <span className="text-xs text-slate-400">
                {samples.length} sample{samples.length === 1 ? "" : "s"}
              </span>
            </div>
            <TableScrollBox>
              <table className="w-full min-w-[700px] text-xs">
                <thead className="bg-[#0b1120]/60 text-slate-400 border-b border-[#1e293b] whitespace-nowrap">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-medium">Product</th>
                    <th className="text-left px-4 py-2.5 font-medium">Batch no.</th>
                    <th className="text-left px-4 py-2.5 font-medium">Samples</th>
                    <th className="text-left px-4 py-2.5 font-medium">pH</th>
                    <th className="text-left px-4 py-2.5 font-medium">Brix</th>
                    <th className="text-left px-4 py-2.5 font-medium">Keep until</th>
                    <th className="text-left px-4 py-2.5 font-medium">Remarks</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1e293b]">
                  {samples.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-4 py-6 text-center text-slate-500">
                        No retention samples yet.
                      </td>
                    </tr>
                  )}
                  {samples.map((s) => {
                    const batchDisplay = s.batch_number || String(s.sample_id || "").replace(/-\d+$/, "");
                    return (
                      <tr key={s.id} className="hover:bg-[#1e293b]/30">
                        <td className="px-4 py-2.5 text-slate-100 font-medium">{resolveRetentionProductName(s.product) || "—"}</td>
                        <td className="px-4 py-2.5 font-mono text-slate-300 whitespace-nowrap">{batchDisplay || "—"}</td>
                        <td className="px-4 py-2.5 text-slate-200 whitespace-nowrap">
                          {s.number_of_sample !== undefined && s.number_of_sample !== "" ? s.number_of_sample : "—"}
                        </td>
                        <td className="px-4 py-2.5 text-slate-200 whitespace-nowrap">
                          {s.ph !== undefined && s.ph !== "" ? s.ph : "—"}
                        </td>
                        <td className="px-4 py-2.5 text-slate-200 whitespace-nowrap">
                          {s.brix !== undefined && s.brix !== "" ? s.brix : "—"}
                        </td>
                        <td className="px-4 py-2.5 text-slate-300 whitespace-nowrap">{fmtLongDate(s.keep_until)}</td>
                        <td className="px-4 py-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-300">{s.remarks || "—"}</span>
                            {canEditQa && (
                              <div className="inline-flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => openEditSample(s)}
                                  className="h-8 w-8 inline-flex items-center justify-center rounded text-slate-400 hover:text-cyan-300 hover:bg-[#1e293b]"
                                  title="Edit item"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => deleteSample(s.id)}
                                  className="h-8 w-8 inline-flex items-center justify-center rounded text-slate-400 hover:text-rose-400 hover:bg-[#1e293b]"
                                  title="Delete item"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </TableScrollBox>
          </div>
        </div>
      )}

      {/* TAB 3: Product Holds */}
      {tab === "holds" && (
        <div className="rounded-xl bg-[#F6F8FC] text-[#0F294A] p-3 sm:p-4">
          <RecordsTable
            entity="ProductHold"
            title="Product Holds & Quarantine"
            subtitle="Quarantined batches and QA release approvals."
            addLabel="Place Hold"
            columns={HOLD_COLUMNS}
            fields={holdFields}
            statuses={HOLD_STATUSES}
            guard={holdGuard}
            onAfterChange={async (record) => {
              if (record && !["Released", "Completed", "Verified"].includes(record.status)) {
                const capa = await createCapaDraft(user, {
                  title: `Product Hold: ${record.product_name || record.product_code || "Batch"} (${record.batch_number || "N/A"})`,
                  source_module: "Product Hold",
                  production_line: record.production_line || "",
                  shift_date: record.shift_date,
                  description: record.hold_reason || "",
                  source_record_id: record.id,
                });
                if (!capa) {
                  toast.warning("Product Hold saved, but automatic CAPA draft creation failed.");
                }
              }
            }}
            canAdd={canEditQa}
            canEdit={canEditQa}
            canDelete={canEditQa}
          />
        </div>
      )}

      {/* TAB 4: Rework Items */}
      {tab === "rework" && (
        <div className="rounded-xl bg-[#F6F8FC] text-[#0F294A] p-3 sm:p-4">
          <Suspense fallback={<div className="p-8 text-center text-sm text-slate-400">Loading rework items...</div>}>
            <ReworkTab settings={reworkSettings} />
          </Suspense>
        </div>
      )}

      {/* TAB 5: Task */}
      {tab === "tasks" && (
        <Suspense fallback={<div className="p-8 text-center text-sm text-slate-400">Loading tasks...</div>}>
          <TaskMatrix embedded />
        </Suspense>
      )}

      <YieldLossSettingsDialog
        open={reworkSettingsOpen}
        onClose={() => setReworkSettingsOpen(false)}
        settings={reworkSettings}
        onSaved={reloadReworkSettings}
      />

      {/* Modal: Add / Edit Important Date */}
      <Dialog open={dateModalOpen} onOpenChange={setDateModalOpen}>
        <DialogContent className="bg-[#111827] border-[#1e293b] text-slate-100 sm:max-w-md max-h-[90dvh] overflow-y-auto p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle className="text-white">{editingDateId ? "Edit important date" : "Add important date"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3.5">
            <div className="space-y-1.5">
              <label className="text-xs text-slate-400">Title *</label>
              <Input
                value={newDate.title}
                onChange={(e) => setNewDate({ ...newDate, title: e.target.value })}
                placeholder="e.g. Internal GMP audit"
                className="min-h-[44px] sm:min-h-[40px] bg-[#0b1120] border-[#293548] text-white"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs text-slate-400">Category</label>
              <Select value={newDate.category} onValueChange={(v) => setNewDate({ ...newDate, category: v })}>
                <SelectTrigger className="min-h-[44px] sm:min-h-[40px] bg-[#0b1120] border-[#293548] text-white">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {DATE_CATEGORIES.map((c) => <SelectItem key={c.key} value={c.key}>{c.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs text-slate-400">Date *</label>
              <Input
                type="date"
                value={newDate.date}
                onChange={(e) => setNewDate({ ...newDate, date: e.target.value })}
                className="min-h-[44px] sm:min-h-[40px] bg-[#0b1120] border-[#293548] text-white"
              />
            </div>
          </div>
          <DialogFooter className="pt-2">
            <Button type="button" variant="outline" onClick={() => setDateModalOpen(false)} className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] border-[#293548] bg-transparent text-slate-300 hover:bg-[#1e293b] hover:text-white">Cancel</Button>
            <Button
              type="button"
              disabled={modalSaving}
              onClick={async () => {
                if (modalSaving) return;
                if (!newDate.title.trim() || !newDate.date) return toast.error("Title and date are required.");
                setModalSaving(true);
                try {
                  const ok = editingDateId
                    ? await persistDates(dates.map((d) => (d.id === editingDateId ? { ...d, ...newDate } : d)))
                    : await persistDates([...dates, { ...newDate, id: `dt-${Date.now()}` }]);
                  if (!ok) return;
                  toast.success(editingDateId ? "Important date updated." : "Important date added.");
                  setNewDate({ title: "", category: "Document due", date: "" });
                  setEditingDateId(null);
                  setDateModalOpen(false);
                } finally {
                  setModalSaving(false);
                }
              }}
              className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] bg-cyan-500/20 border border-cyan-400/50 text-cyan-300 hover:bg-cyan-500/30 font-semibold"
            >
              {modalSaving ? "Saving..." : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal: Add / Edit HACCP Document */}
      <Dialog open={docModalOpen} onOpenChange={setDocModalOpen}>
        <DialogContent className="bg-[#111827] border-[#1e293b] text-slate-100 sm:max-w-md max-h-[90dvh] overflow-y-auto p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle className="text-white">{editingDocId ? "Edit HACCP document" : "Add HACCP document"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3.5">
            <div className="space-y-1.5">
              <label className="text-xs text-slate-400">Document name *</label>
              <Input value={newDoc.document_name} onChange={(e) => setNewDoc({ ...newDoc, document_name: e.target.value })} className="min-h-[44px] sm:min-h-[40px] bg-[#0b1120] border-[#293548] text-white" />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs text-slate-400">PIC</label>
              <Input value={newDoc.pic} onChange={(e) => setNewDoc({ ...newDoc, pic: e.target.value })} placeholder="Person in charge" className="min-h-[44px] sm:min-h-[40px] bg-[#0b1120] border-[#293548] text-white" />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs text-slate-400">Remarks</label>
              <Input value={newDoc.remarks} onChange={(e) => setNewDoc({ ...newDoc, remarks: e.target.value })} className="min-h-[44px] sm:min-h-[40px] bg-[#0b1120] border-[#293548] text-white" />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs text-slate-400">Due date</label>
                <Input type="date" value={newDoc.due_date} onChange={(e) => setNewDoc({ ...newDoc, due_date: e.target.value })} className="min-h-[44px] sm:min-h-[40px] bg-[#0b1120] border-[#293548] text-white" />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs text-slate-400">Status</label>
                <Select value={newDoc.status} onValueChange={(v) => setNewDoc({ ...newDoc, status: v })}>
                  <SelectTrigger className="min-h-[44px] sm:min-h-[40px] bg-[#0b1120] border-[#293548] text-white"><SelectValue /></SelectTrigger>
                  <SelectContent>{DOC_STATUSES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>
          </div>
          <DialogFooter className="pt-2">
            <Button type="button" variant="outline" onClick={() => setDocModalOpen(false)} className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] border-[#293548] bg-transparent text-slate-300 hover:bg-[#1e293b] hover:text-white">Cancel</Button>
            <Button
              type="button"
              disabled={modalSaving}
              onClick={async () => {
                if (modalSaving) return;
                if (!newDoc.document_name.trim()) return toast.error("Document name is required.");
                setModalSaving(true);
                try {
                  const ok = editingDocId
                    ? await persistDocs(docs.map((d) => (d.id === editingDocId ? { ...d, ...newDoc } : d)))
                    : await persistDocs([{ ...newDoc, id: `doc-${Date.now()}` }, ...docs]);
                  if (!ok) return;
                  toast.success(editingDocId ? "Document updated." : "Document added.");
                  setNewDoc({ document_name: "", pic: "", remarks: "", due_date: "", status: "In progress" });
                  setEditingDocId(null);
                  setDocModalOpen(false);
                } finally {
                  setModalSaving(false);
                }
              }}
              className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] bg-cyan-500/20 border border-cyan-400/50 text-cyan-300 hover:bg-cyan-500/30 font-semibold"
            >
              {modalSaving ? "Saving..." : editingDocId ? "Save changes" : "Add document"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal: Add / Edit Weekly Verified Document */}
      <Dialog open={weeklyDocModalOpen} onOpenChange={setWeeklyDocModalOpen}>
        <DialogContent className="bg-[#111827] border-[#1e293b] text-slate-100 sm:max-w-md max-h-[90dvh] overflow-y-auto p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle className="text-white">
              {editingWeeklyDocId ? "Edit weekly document" : "Add weekly document"}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3.5">
            <div className="space-y-1.5">
              <label className="text-xs text-slate-400">Document name *</label>
              <Input
                value={newWeeklyDoc.document_name}
                onChange={(e) => setNewWeeklyDoc({ ...newWeeklyDoc, document_name: e.target.value })}
                placeholder="e.g. CCP Monitoring Log"
                className="min-h-[44px] sm:min-h-[40px] bg-[#0b1120] border-[#293548] text-white"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs text-slate-400">PIC</label>
              <Input
                value={newWeeklyDoc.pic}
                onChange={(e) => setNewWeeklyDoc({ ...newWeeklyDoc, pic: e.target.value })}
                placeholder="Person in charge"
                className="min-h-[44px] sm:min-h-[40px] bg-[#0b1120] border-[#293548] text-white"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs text-slate-400">Default remarks</label>
              <Input
                value={newWeeklyDoc.remarks}
                onChange={(e) => setNewWeeklyDoc({ ...newWeeklyDoc, remarks: e.target.value })}
                placeholder="Optional notes"
                className="min-h-[44px] sm:min-h-[40px] bg-[#0b1120] border-[#293548] text-white"
              />
            </div>
          </div>
          <DialogFooter className="pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setWeeklyDocModalOpen(false)}
              className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] border-[#293548] bg-transparent text-slate-300 hover:bg-[#1e293b] hover:text-white"
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={modalSaving}
              onClick={async () => {
                if (modalSaving) return;
                if (!newWeeklyDoc.document_name.trim()) return toast.error("Document name is required.");
                setModalSaving(true);
                try {
                  const current = weeklyDataRef.current;
                  const currentCustom = current.customDocs || [];
                  const nextCustom = editingWeeklyDocId
                    ? currentCustom.map((d) => (d.id === editingWeeklyDocId ? { ...d, ...newWeeklyDoc } : d))
                    : [{ ...newWeeklyDoc, id: `wkdoc-${Date.now()}` }, ...currentCustom];
                  const ok = await persistWeeklyData({ ...current, customDocs: nextCustom });
                  if (!ok) return;
                  toast.success(editingWeeklyDocId ? "Weekly document updated." : "Weekly document added.");
                  setNewWeeklyDoc({ document_name: "", pic: "", remarks: "" });
                  setEditingWeeklyDocId(null);
                  setWeeklyDocModalOpen(false);
                } finally {
                  setModalSaving(false);
                }
              }}
              className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] bg-cyan-500/20 border border-cyan-400/50 text-cyan-300 hover:bg-cyan-500/30 font-semibold"
            >
              {modalSaving ? "Saving..." : editingWeeklyDocId ? "Save changes" : "Add document"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal: Add / Edit Retention Sample */}
      <Dialog open={sampleModalOpen} onOpenChange={setSampleModalOpen}>
        <DialogContent className="bg-[#111827] border-[#1e293b] text-slate-100 sm:max-w-md max-h-[90dvh] overflow-y-auto p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle className="text-white">{editingSampleId ? "Edit retention sample" : "Add retention sample"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3.5">
            <div className="space-y-1.5">
              <label className="text-xs text-slate-400">Product *</label>
              <SearchableSelect
                value={newSample.product}
                onValueChange={(v) => setNewSample({ ...newSample, product: v })}
                options={retentionProductOptions}
                placeholder="Select product..."
                searchPlaceholder="Search product name or code..."
                allowCustom={retentionProductOptions.length === 0}
                clearable
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs text-slate-400">Batch no.</label>
                <Input
                  value={newSample.batch_number}
                  onChange={(e) => setNewSample({ ...newSample, batch_number: e.target.value.toUpperCase() })}
                  placeholder="e.g. DSJ291026A"
                  className="min-h-[44px] sm:min-h-[40px] bg-[#0b1120] border-[#293548] text-white"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs text-slate-400">Samples</label>
                <Input
                  type="number"
                  min="1"
                  step="1"
                  value={newSample.number_of_sample}
                  onChange={(e) => setNewSample({ ...newSample, number_of_sample: e.target.value })}
                  placeholder="e.g. 2"
                  className="min-h-[44px] sm:min-h-[40px] bg-[#0b1120] border-[#293548] text-white"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs text-slate-400">pH</label>
                <Input
                  type="number"
                  step="any"
                  value={newSample.ph}
                  onChange={(e) => setNewSample({ ...newSample, ph: e.target.value })}
                  placeholder="e.g. 4.2"
                  className="min-h-[44px] sm:min-h-[40px] bg-[#0b1120] border-[#293548] text-white"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs text-slate-400">Brix</label>
                <Input
                  type="number"
                  step="any"
                  value={newSample.brix}
                  onChange={(e) => setNewSample({ ...newSample, brix: e.target.value })}
                  placeholder="e.g. 12.5"
                  className="min-h-[44px] sm:min-h-[40px] bg-[#0b1120] border-[#293548] text-white"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs text-slate-400">Keep until</label>
              <Input
                type="date"
                value={newSample.keep_until}
                onChange={(e) => setNewSample({ ...newSample, keep_until: e.target.value })}
                className="min-h-[44px] sm:min-h-[40px] bg-[#0b1120] border-[#293548] text-white"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs text-slate-400">Remarks</label>
              <Input
                value={newSample.remarks}
                onChange={(e) => setNewSample({ ...newSample, remarks: e.target.value })}
                placeholder="Optional remarks"
                className="min-h-[44px] sm:min-h-[40px] bg-[#0b1120] border-[#293548] text-white"
              />
            </div>
          </div>
          <DialogFooter className="pt-2">
            <Button type="button" variant="outline" onClick={() => setSampleModalOpen(false)} className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] border-[#293548] bg-transparent text-slate-300 hover:bg-[#1e293b] hover:text-white">Cancel</Button>
            <Button
              type="button"
              disabled={modalSaving}
              onClick={async () => {
                if (modalSaving) return;
                if (!newSample.product.trim()) return toast.error("Please choose a product.");
                setModalSaving(true);
                try {
                  const record = {
                    product: newSample.product.trim(),
                    batch_number: newSample.batch_number.trim().toUpperCase(),
                    number_of_sample: newSample.number_of_sample === "" ? "" : Number(newSample.number_of_sample),
                    ph: newSample.ph === "" ? "" : String(newSample.ph).trim(),
                    brix: newSample.brix === "" ? "" : String(newSample.brix).trim(),
                    keep_until: newSample.keep_until,
                    remarks: newSample.remarks.trim(),
                  };
                  const ok = editingSampleId
                    ? await persistSamples(samples.map((s) => (s.id === editingSampleId ? { ...s, ...record } : s)))
                    : await persistSamples([{ ...record, id: `smp-${Date.now()}` }, ...samples]);
                  if (!ok) return;
                  toast.success(editingSampleId ? "Retention sample updated." : "Retention sample added.");
                  setNewSample(EMPTY_SAMPLE);
                  setEditingSampleId(null);
                  setSampleModalOpen(false);
                } finally {
                  setModalSaving(false);
                }
              }}
              className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] bg-cyan-500/20 border border-cyan-400/50 text-cyan-300 hover:bg-cyan-500/30 font-semibold"
            >
              {modalSaving ? "Saving..." : editingSampleId ? "Save changes" : "Add item"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <RetentionSampleImportDialog
        open={sampleImportOpen}
        onOpenChange={setSampleImportOpen}
        resolveProductName={resolveRetentionProductName}
        onImport={handleRetentionSamplesImport}
      />
    </div>
  );
}
