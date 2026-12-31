import React, { useState, useEffect, useMemo } from "react";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { useNavigate } from "react-router-dom";
import { useToast } from "@/components/ui/use-toast";
import { Calendar, Plus, Trash2, Timer, Save, ClipboardList, AlertTriangle, Recycle, CheckCircle2, Gauge, ChevronsUpDown, Search, Users, X, Download, Upload } from "lucide-react";
import DailyPackagingImportDialog from "@/components/shiftlog/DailyPackagingImportDialog";
import {
  ACTUAL_PACKAGING_LINES,
  normalizePackagingLineName,
  productionLines,
  wasteComponents,
  productNames,
} from "@/lib/shiftLogConstants";
import { BASELINE_PACKAGING_LINES } from "@/lib/baselineCapacityData";
import IncompleteDataAlert from "@/components/shiftlog/IncompleteDataAlert";
import WastageGroupTable from "@/components/shiftlog/WastageGroupTable";
import WastagePickerRow from "@/components/shiftlog/WastagePickerRow";
import EmployeeListManager from "@/components/shiftlog/EmployeeListManager";
import { pcsPerCarton } from "@/lib/packingConfig";
import { downloadCsv, todayStr } from "@/lib/warehouse";
import { loadGeneratedBatchOptions, loadProductOptions } from "@/lib/masterOptions";
import {
  DEFAULT_EMPLOYEES,
  calculateNationalityOt,
  canAddEmployees,
  canManageEmployees,
  loadEmployees,
} from "@/lib/employeeList";

const primaryContainers = ["bottle", "jar", "plastic", "pouch", "foil", "cup", "tub", "packet"];
const closures = ["cap", "lid"];
const remainingComponents = wasteComponents.filter((c) => ![...primaryContainers, ...closures].includes(c.key));

const taskChecklist = [
{ key: "task_filled_packed", label: "Filled & Packed" },
{ key: "task_capped", label: "Capped" },
{ key: "task_label_applied", label: "Label Applied" },
{ key: "task_carton_packed", label: "Carton Packed" }];


const downtimeReasons = [
{ label: "Jamming", hint: "Bottle, cap, or pouch stuck" },
{ label: "Printer Error", hint: "Ink fault, bad code, ribbon snap" },
{ label: "No Materials", hint: "Waiting for caps, labels, or boxes" },
{ label: "No Product", hint: "Waiting for sauce supply" },
{ label: "Changeover", hint: "CIP, cleaning, rail setup approval" },
{ label: "Breakdown", hint: "Machine fault, technician called" },
{ label: "Others", hint: "Any other reason — specify in Remarks" }];


const MAX_REASONABLE_SHIFT_HOURS = 12;

const toMinutes = (t) => {
  if (!t || !String(t).includes(":")) return null;
  const [h, m] = String(t).split(":").map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  return h * 60 + m;
};

const isInvalidTimeRange = (start, end) => {
  if (!start || !end) return false;
  const s = toMinutes(start);
  const e = toMinutes(end);
  if (s === null || e === null) return false;
  return e <= s;
};

const calcMinutes = (start, end) => {
  if (!start || !end) return 0;
  const s = toMinutes(start);
  const e = toMinutes(end);
  if (s === null || e === null || e <= s) return 0;
  return e - s;
};

const calcHours = (start, end) => calcMinutes(start, end) / 60;
const calcUpm = (start, end, actual) => {
  const h = calcHours(start, end);
  return h > 0 ? (Number(actual) || 0) / h / 60 : 0;
};

export default function ShiftLogDraft({ onSavedTab } = {}) {
  const { user } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const canEditEmployees = canManageEmployees(user);
  const canAddEmployee = canAddEmployees(user);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    shift_date: todayStr(),
    shift_type: "Morning",
    production_line: "",
    task: "Carton Packing",
    product_name: "",
    product_type: "",
    planned_cartons: "",
    pcs_per_carton: "",
    batch_number: "",
    staff_count: 0,
    break_duration: 1,
    hourly_ot_rate: 12,
    bottle_used: 0, bottle_waste: 0,
    jar_used: 0, jar_waste: 0,
    plastic_used: 0, plastic_waste: 0,
    pouch_used: 0, pouch_waste: 0,
    foil_used: 0, foil_waste: 0,
    cup_used: 0, cup_waste: 0,
    tub_used: 0, tub_waste: 0,
    cap_used: 0, cap_waste: 0,
    lid_used: 0, lid_waste: 0,
    packet_used: 0, packet_waste: 0,
    shrink_label_used: 0, shrink_label_waste: 0,
    label_used: 0, label_waste: 0,
    extra_sticker_used: 0, extra_sticker_waste: 0,
    carton_box_used: 0, carton_box_waste: 0,
    task_filled_packed: false,
    task_capped: false,
    task_label_applied: false,
    task_carton_packed: false
  });
  const [staffNames, setStaffNames] = useState([]);
  const [employees, setEmployees] = useState(DEFAULT_EMPLOYEES);
  const [staffPickerOpen, setStaffPickerOpen] = useState(false);
  const [staffSearch, setStaffSearch] = useState("");
  const [employeeDialogOpen, setEmployeeDialogOpen] = useState(false);
  const [timeRows, setTimeRows] = useState([{ start: "", end: "", actual_output: "" }]);
  const [downtimeRows, setDowntimeRows] = useState([{ reason: "", start: "", end: "", remarks: "" }]);
  const [logRecords, setLogRecords] = useState([]);
  const [primaryContainer, setPrimaryContainer] = useState("");
  const [closure, setClosure] = useState("");
  const [outputUnit, setOutputUnit] = useState("units");
  const [opts, setOpts] = useState({ products: [], batches: [] });
  const [longDurationConfirm, setLongDurationConfirm] = useState(null);
  const [importOpen, setImportOpen] = useState(false);

  useEffect(() => {
    base44.entities.ShiftLog.filter({}, { sort: "-created_date", limit: 100, throwOnError: true })
      .then(({ items }) => setLogRecords(items))
      .catch((err) => {
        toast({
          title: "Could not load recent shift logs",
          description: err?.message || "Please refresh and try again.",
          variant: "destructive",
        });
      });
    loadProductOptions()
      .then((products) => setOpts((prev) => ({ ...prev, products })))
      .catch((err) => {
        toast({
          title: "Could not load product options",
          description: err?.message || "Dropdown options may be incomplete.",
          variant: "destructive",
        });
      });
    loadGeneratedBatchOptions()
      .then((batches) => setOpts((prev) => ({ ...prev, batches })))
      .catch((err) => {
        console.warn("[ShiftLogDraft] Failed to load batch options:", err?.message || err);
        toast({
          title: "Could not load batch options",
          description: err?.message || "Batch dropdown options may be incomplete.",
          variant: "destructive",
        });
      });
    loadEmployees()
      .then((list) => setEmployees(list))
      .catch((err) => {
        console.warn("[ShiftLogDraft] Failed to load employees:", err?.message || err);
        toast({
          title: "Could not load employee list",
          description: err?.message || "Using default employee list.",
          variant: "destructive",
        });
      });
  }, [toast]);

  const handleDeleteLog = async (record) => {
    try {
      await base44.functions.invoke("deleteShiftLog", { shiftLogId: record.id });
      setLogRecords((prev) => prev.filter((r) => r.id !== record.id));
      toast({ title: "Record deleted", description: `${record.production_line} — ${record.shift_date} and its linked records` });
    } catch (e) {
      toast({ title: "Delete failed", description: e.message, variant: "destructive" });
    }
  };

  const set = (key, val) => setForm((f) => ({ ...f, [key]: val }));

  const dayName = form.shift_date ? new Date(form.shift_date + "T00:00:00").toLocaleDateString("en-US", { weekday: "long" }) : "";
  const checkedCount = taskChecklist.filter((t) => form[t.key]).length;
  const status = taskChecklist.every((t) => form[t.key]) ? "complete" : "incomplete";

  const matchedProduct = opts.products.find(
    (p) =>
      p.product_name === form.product_name ||
      p.product_code === form.product_name ||
      p.label === form.product_name
  );
  const pcsPerCartonValue =
    Number(form.pcs_per_carton) ||
    Number(matchedProduct?.carton_size) ||
    Number(matchedProduct?.pcs_per_carton) ||
    pcsPerCarton(matchedProduct?.product_name_original || form.product_name) ||
    0;
  const totalPlanned = (Number(form.planned_cartons) || 0) * pcsPerCartonValue;
  const rawActualSum = timeRows.reduce((s, r) => s + (Number(r.actual_output) || 0), 0);
  const totalActual =
    outputUnit === "carton"
      ? Math.round(rawActualSum * (pcsPerCartonValue > 0 ? pcsPerCartonValue : 1))
      : rawActualSum;
  const achieveRate = totalPlanned > 0 ? (totalActual / totalPlanned * 100).toFixed(1) : "0";
  // Cartons for the batch: typed directly, or derived from units ÷ pcs per carton
  const totalCartons = outputUnit === "carton" ? Math.round(rawActualSum) : pcsPerCartonValue > 0 ? Math.round(totalActual / pcsPerCartonValue) : 0;

  const grossHours = timeRows.reduce((s, r) => s + calcHours(r.start, r.end), 0);
  const totalUpm = grossHours > 0 ? totalActual / grossHours / 60 : 0;
  const breakHours = Number(form.break_duration) || 0;
  const netHours = Math.max(0, grossHours - breakHours);

  const validTimeRows = useMemo(
    () => timeRows.filter((r) => r.start && r.end && !isInvalidTimeRange(r.start, r.end)),
    [timeRows]
  );

  const invalidSegmentNumbers = useMemo(
    () =>
      timeRows
        .map((r, i) => (isInvalidTimeRange(r.start, r.end) ? i + 1 : null))
        .filter((n) => n !== null),
    [timeRows]
  );

  const invalidDowntimeNumbers = useMemo(
    () =>
      downtimeRows
        .map((r, i) => (isInvalidTimeRange(r.start, r.end) ? i + 1 : null))
        .filter((n) => n !== null),
    [downtimeRows]
  );

  const longDurationWarnings = useMemo(() => {
    const list = [];
    timeRows.forEach((r, i) => {
      if (isInvalidTimeRange(r.start, r.end)) return;
      const hrs = calcHours(r.start, r.end);
      if (hrs > MAX_REASONABLE_SHIFT_HOURS) {
        list.push(`Segment ${i + 1} (${r.start}–${r.end}): ${hrs.toFixed(2)} hrs`);
      }
    });
    if (grossHours > MAX_REASONABLE_SHIFT_HOURS && (timeRows.length > 1 || list.length === 0)) {
      list.push(`Total gross duration: ${grossHours.toFixed(2)} hrs`);
    }
    return list;
  }, [timeRows, grossHours]);

  const packagingLineOptions = useMemo(() => {
    const map = new Map();
    const add = (val) => {
      const cleaned = String(val || "").trim();
      if (!cleaned) return;
      const key = cleaned.toUpperCase();
      if (!map.has(key)) map.set(key, cleaned);
    };
    ACTUAL_PACKAGING_LINES.forEach(add);
    opts.products.forEach((p) => add(normalizePackagingLineName(p.line_type)));
    productionLines.forEach(add);
    BASELINE_PACKAGING_LINES.forEach(add);
    logRecords.forEach((r) => add(r.production_line));
    add(form.production_line);
    return Array.from(map.values());
  }, [opts.products, logRecords, form.production_line]);

  const batchOptions = useMemo(() => {
    const all = opts.batches || [];
    if (!form.product_name && !matchedProduct) return all;
    const prodId = matchedProduct?.id || "";
    const prodCode = String(matchedProduct?.product_code || "").trim().toUpperCase();
    const prodName = String(matchedProduct?.product_name || form.product_name || "").trim().toLowerCase();
    const isMatch = (b) => {
      if (prodId && b.product_id && b.product_id === prodId) return true;
      if (prodCode && b.product_code && String(b.product_code).trim().toUpperCase() === prodCode) return true;
      if (prodName && b.product_name && String(b.product_name).trim().toLowerCase() === prodName) return true;
      return false;
    };
    const matching = [];
    const others = [];
    for (const b of all) {
      if (isMatch(b)) matching.push(b);
      else others.push(b);
    }
    return [...matching, ...others];
  }, [opts.batches, matchedProduct, form.product_name]);

  const activeEmployees = useMemo(
    () => (employees || []).filter((e) => e.active !== false),
    [employees]
  );
  const filteredEmployees = useMemo(() => {
    const q = staffSearch.trim().toLowerCase();
    if (!q) return activeEmployees;
    return activeEmployees.filter((e) => String(e.name || "").toLowerCase().includes(q));
  }, [activeEmployees, staffSearch]);

  const otSummary = useMemo(
    () =>
      calculateNationalityOt({
        segments: validTimeRows,
        staffNames,
        staffCount: Number(form.staff_count) || 0,
        employees,
        hourlyRate: form.hourly_ot_rate,
      }),
    [validTimeRows, staffNames, form.staff_count, employees, form.hourly_ot_rate]
  );
  const otHours = otSummary.effectiveOtHoursPerStaff;
  const otManHours = otSummary.totalOtManHours;
  const otSpend = otSummary.otSpend;
  const latestEnd = timeRows.filter((r) => r.end).slice(-1)[0]?.end || "";

  const totalDowntime = downtimeRows.reduce((s, r) => s + calcMinutes(r.start, r.end), 0);
  const totalWaste = wasteComponents.reduce((s, c) => s + (Number(form[`${c.key}_waste`]) || 0), 0);
  const totalUsed = wasteComponents.reduce((s, c) => s + (Number(form[`${c.key}_used`]) || 0), 0);

  const handleProductChange = (nextProductName) => {
    const match = opts.products.find(
      (p) =>
        p.product_name === nextProductName ||
        p.product_code === nextProductName ||
        p.label === nextProductName
    );
    const resolvedLine = normalizePackagingLineName(match?.line_type);
    const pcs =
      Number(match?.carton_size) ||
      Number(match?.pcs_per_carton) ||
      pcsPerCarton(match?.product_name_original || nextProductName) ||
      "";
    const packType =
      match?.pack_size ||
      (match?.size_value ? `${match.size_value}${match.size_unit || ""}` : "") ||
      "";
    setForm((f) => ({
      ...f,
      product_name: nextProductName,
      production_line: resolvedLine || (match ? "" : f.production_line),
      pcs_per_carton: pcs || f.pcs_per_carton,
      product_type: packType || f.product_type,
    }));
  };

  // Sync pcs/carton, pack type & packaging line if Product Master finishes loading after product selection
  useEffect(() => {
    if (!form.product_name) return;
    const match = opts.products.find(
      (p) =>
        p.product_name === form.product_name ||
        p.product_code === form.product_name ||
        p.label === form.product_name
    );
    const resolvedLine = normalizePackagingLineName(match?.line_type);
    const pcs =
      Number(match?.carton_size) ||
      Number(match?.pcs_per_carton) ||
      pcsPerCarton(match?.product_name_original || form.product_name) ||
      "";
    const packType =
      match?.pack_size ||
      (match?.size_value ? `${match.size_value}${match.size_unit || ""}` : "") ||
      "";
    setForm((f) => ({
      ...f,
      production_line: f.production_line || resolvedLine,
      pcs_per_carton: pcs || f.pcs_per_carton,
      product_type: f.product_type || packType,
    }));
  }, [form.product_name, opts.products]);

  // Auto-calc Used in units (pieces) for primary container, closure, shrink label, label, and extra sticker;
  // Carton Box is excluded from unit conversion and follows the carton count.
  useEffect(() => {
    setForm((f) => ({
      ...f,
      ...(primaryContainer ? { [`${primaryContainer}_used`]: totalActual } : {}),
      ...(closure ? { [`${closure}_used`]: totalActual } : {}),
      shrink_label_used: totalActual,
      label_used: totalActual,
      extra_sticker_used: totalActual,
      carton_box_used: totalCartons,
    }));
  }, [primaryContainer, closure, totalActual, totalCartons]);

  const changePrimary = (newKey) => {
    setForm((f) => primaryContainer ? { ...f, [`${primaryContainer}_used`]: 0, [`${primaryContainer}_waste`]: 0 } : f);
    setPrimaryContainer(newKey);
  };
  const changeClosure = (newKey) => {
    setForm((f) => closure ? { ...f, [`${closure}_used`]: 0, [`${closure}_waste`]: 0 } : f);
    setClosure(newKey);
  };

  const toggleStaffName = (empName) => {
    setStaffNames((prev) => {
      const exists = prev.some((n) => n.toLowerCase() === empName.toLowerCase());
      const next = exists
        ? prev.filter((n) => n.toLowerCase() !== empName.toLowerCase())
        : [...prev, empName];
      setForm((f) => ({ ...f, staff_count: next.length }));
      return next;
    });
  };
  const removeStaffName = (empName) => {
    setStaffNames((prev) => {
      const next = prev.filter((n) => n.toLowerCase() !== empName.toLowerCase());
      setForm((f) => ({ ...f, staff_count: next.length }));
      return next;
    });
  };
  const employeeNationalityOf = (name) => {
    const hit = employees.find((e) => String(e.name || "").toLowerCase() === String(name || "").toLowerCase());
    return hit?.nationality === "I" ? "I" : "NI";
  };

  const addTimeRow = () => setTimeRows((a) => [...a, { start: "", end: "", actual_output: "" }]);
  const removeTimeRow = (i) => setTimeRows((a) => a.filter((_, idx) => idx !== i));
  const updateTimeRow = (i, k, v) => setTimeRows((a) => a.map((r, idx) => idx === i ? { ...r, [k]: v } : r));

  const addDowntime = () => setDowntimeRows((a) => [...a, { reason: "", start: "", end: "", remarks: "" }]);
  const removeDowntime = (i) => setDowntimeRows((a) => a.filter((_, idx) => idx !== i));
  const updateDowntime = (i, k, v) => setDowntimeRows((a) => a.map((r, idx) => idx === i ? { ...r, [k]: v } : r));

  const handleSave = async ({ skipLongDurationConfirm = false } = {}) => {
    const cleanedNames = staffNames.map((n) => n.trim()).filter(Boolean);
    const errors = [];
    if (!String(form.production_line || "").trim()) errors.push("Packaging Line");
    if (!form.product_name) errors.push("Product");
    if (!form.batch_number.trim()) errors.push("Lot # (Batch)");
    if (!form.staff_count || Number(form.staff_count) < 1) errors.push("Staff Count");
    if (cleanedNames.length === 0) errors.push("Staff Names");
    if (!form.planned_cartons.toString().trim()) errors.push("Planned Qty (Carton)");
    if (!pcsPerCartonValue) errors.push("Pcs per Carton");
    if (!timeRows.every((r) => r.start && r.end && r.actual_output !== "")) errors.push("Work Segments (Start, End & Actual per row)");
    if (!taskChecklist.some((t) => form[t.key])) errors.push("Task Checklist (at least 1 item)");
    const hasWaste = wasteComponents.some((c) => (Number(form[`${c.key}_used`]) || 0) > 0 || (Number(form[`${c.key}_waste`]) || 0) > 0);
    if (!hasWaste) errors.push("at least 1 Wastage component");
    if (errors.length) {
      toast({ title: "Incomplete log", description: `Please fill: ${errors.join(", ")}`, variant: "destructive" });
      return;
    }

    if (invalidSegmentNumbers.length > 0) {
      toast({
        title: "Invalid work segment time",
        description: `End time must be after Start time for Segment ${invalidSegmentNumbers.join(", ")}.`,
        variant: "destructive",
      });
      return;
    }

    const incompleteDowntime = downtimeRows
      .map((r, i) => ((Boolean(r.start) !== Boolean(r.end)) ? i + 1 : null))
      .filter((n) => n !== null);
    if (incompleteDowntime.length > 0) {
      toast({
        title: "Incomplete downtime time",
        description: `Please enter both Start and End times for Downtime row ${incompleteDowntime.join(", ")}.`,
        variant: "destructive",
      });
      return;
    }
    if (invalidDowntimeNumbers.length > 0) {
      toast({
        title: "Invalid downtime time",
        description: `End time must be after Start time for Downtime row ${invalidDowntimeNumbers.join(", ")}.`,
        variant: "destructive",
      });
      return;
    }

    if (!skipLongDurationConfirm && longDurationWarnings.length > 0) {
      setLongDurationConfirm({ reasons: longDurationWarnings });
      return;
    }

    // Duplicate-entry guard: prevent accidental double-submission of the same run
    const startVal = timeRows[0]?.start || "";
    const dupMatch = logRecords.find(
      (r) =>
        String(r.shift_date || "").slice(0, 10) === form.shift_date &&
        (r.production_line || "").trim().toLowerCase() === (form.production_line || "").trim().toLowerCase() &&
        (r.product_name || "").trim().toLowerCase() === (form.product_name || "").trim().toLowerCase() &&
        (r.batch_number || "").trim().toLowerCase() === (form.batch_number || "").trim().toLowerCase() &&
        String(r.start_time || "").slice(0, 5) === startVal.slice(0, 5)
    );
    if (dupMatch && !window.confirm(`A shift log already exists for ${form.product_name} (${form.batch_number}) on ${form.shift_date} at ${startVal}. Save another entry anyway?`)) {
      return;
    }

    setSaving(true);
    try {
      const downtimeRemarks = downtimeRows.
      filter((r) => r.reason || r.start).
      map((r) => `${r.reason || "—"} (${r.start || ""}-${r.end || ""}, ${calcMinutes(r.start, r.end)} min)${r.remarks ? `: ${r.remarks}` : ""}`).
      join("; ");
      const shiftLogPayload = {
        shift_date: form.shift_date,
        shift_type: form.shift_type,
        production_line: form.production_line,
        task: form.task,
        product_name: form.product_name,
        product_type: form.product_type,
        batch_number: form.batch_number,
        staff_count: Number(form.staff_count) || 0,
        staff_name: cleanedNames.join(", "),
        staff_names: cleanedNames,
        start_time: timeRows[0]?.start || "",
        end_time: latestEnd,
        _has_multi_segments: timeRows.length > 1,
        _has_nationality_ot: true,
        break_duration: Number(form.break_duration) || 0,
        ot_duration_hours: Number(otHours.toFixed(2)) || 0,
        hourly_ot_rate: Number(form.hourly_ot_rate) || 0,
        planned_cartons: Number(form.planned_cartons) || 0,
        pcs_per_carton: pcsPerCartonValue,
        planned_qty: totalPlanned,
        actual_output: totalActual,
        // Single wastage source: Section 3 component wastage flows into Operation Record & Yield %
        rejected_qty: totalWaste,
        downtime_min: totalDowntime,
        downtime_remarks: downtimeRemarks,
        status,
        ...Object.fromEntries(wasteComponents.map((c) => [`${c.key}_used`, Number(form[`${c.key}_used`]) || 0])),
        ...Object.fromEntries(wasteComponents.map((c) => [`${c.key}_waste`, Number(form[`${c.key}_waste`]) || 0])),
        ...Object.fromEntries(taskChecklist.map((t) => [t.key, form[t.key]]))
      };
      const res = await base44.functions.invoke("recordShiftLog", { shiftLog: shiftLogPayload });
      const synced = [res?.data?.operationLogId ? "Operation" : null, res?.data?.otLogId ? "Overtime" : null, res?.data?.wastageLogId ? "Wastage" : null].filter(Boolean);
      toast({
        title: "Log saved & synced",
        description: synced.length
          ? `${form.production_line} — ${form.shift_date} → ${synced.join(", ")} record${synced.length > 1 ? "s" : ""}`
          : `${form.production_line} — ${form.shift_date}`
      });
      if (typeof onSavedTab === "function") {
        onSavedTab("operation_record");
      } else {
        try {
          localStorage.setItem("production_line_logs_active_tab", "operation_record");
        } catch { /* ignore */ }
        navigate("/production-line-logs");
      }
    } catch (e) {
      toast({ title: "Save failed", description: e.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const reloadRecentShiftLogs = () => {
    base44.entities.ShiftLog.filter({}, { sort: "-created_date", limit: 100, throwOnError: true })
      .then(({ items }) => setLogRecords(items))
      .catch((err) => {
        console.warn("[ShiftLogDraft] Failed to reload recent shift logs:", err?.message || err);
        toast({
          title: "Could not refresh recent logs",
          description: err?.message || "Please reload the page.",
          variant: "destructive",
        });
      });
  };

  const exportCsv = () => {
    downloadCsv(
      `daily-packaging-log-entries-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        { label: "Date", value: (r) => String(r.shift_date || "").slice(0, 10) },
        { label: "Shift", key: "shift_type" },
        { label: "Packaging Line", key: "production_line" },
        { label: "Product Name", key: "product_name" },
        { label: "Product Type", key: "product_type" },
        { label: "Batch Number", key: "batch_number" },
        { label: "Task", key: "task" },
        { label: "Status", key: "status" },
        { label: "Staff Count", key: "staff_count" },
        {
          label: "Staff Names",
          value: (r) => (Array.isArray(r.staff_names) && r.staff_names.length ? r.staff_names.join(", ") : r.staff_name || ""),
        },
        { label: "Start Time", key: "start_time" },
        { label: "End Time", key: "end_time" },
        { label: "Break (hrs)", key: "break_duration" },
        { label: "OT Hrs", key: "ot_duration_hours" },
        { label: "OT Rate (RM)", key: "hourly_ot_rate" },
        { label: "Pcs / Carton", key: "pcs_per_carton" },
        { label: "Planned Cartons", key: "planned_cartons" },
        { label: "Planned Qty (pcs)", key: "planned_qty" },
        { label: "Actual Output (pcs)", key: "actual_output" },
        { label: "Total Waste", key: "rejected_qty" },
        { label: "Downtime (min)", key: "downtime_min" },
        { label: "Downtime Remarks", key: "downtime_remarks" },
        ...wasteComponents.map((c) => ({ label: `${c.label} Waste`, value: (r) => Number(r[`${c.key}_waste`]) || 0 })),
        { label: "Filled & Packed", value: (r) => (r.task_filled_packed ? "Yes" : "No") },
        { label: "Capped", value: (r) => (r.task_capped ? "Yes" : "No") },
        { label: "Label Applied", value: (r) => (r.task_label_applied ? "Yes" : "No") },
        { label: "Carton Packed", value: (r) => (r.task_carton_packed ? "Yes" : "No") },
      ],
      logRecords
    );
  };

  return (
    <div className="min-h-screen bg-[#F6F8FC] p-4 sm:p-6 w-full space-y-4 sm:space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <ClipboardList className="w-6 h-6 text-[#0F294A] shrink-0" />
          <h1 className="text-xl sm:text-2xl font-bold text-[#0F294A] tracking-tight truncate">Daily Packaging Line Record</h1>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 w-full sm:w-auto">
          <span className={`inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1.5 rounded-full whitespace-nowrap ${status === "complete" ? "text-green-700 bg-green-50 border border-green-200" : "text-amber-700 bg-amber-50 border border-amber-200"}`}>
            <CheckCircle2 className="w-3.5 h-3.5" />
            {status === "complete" ? "Complete" : `Incomplete (${checkedCount}/4)`}
          </span>
          <Button
            type="button"
            variant="outline"
            onClick={() => setImportOpen(true)}
            className="min-h-[44px] sm:min-h-[40px] bg-white border-slate-200 text-[#0F294A] hover:bg-slate-50 whitespace-nowrap"
          >
            <Upload className="w-4 h-4 mr-1.5" /> Import CSV
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={exportCsv}
            disabled={logRecords.length === 0}
            className="min-h-[44px] sm:min-h-[40px] bg-white border-slate-200 text-[#0F294A] hover:bg-slate-50 whitespace-nowrap"
          >
            <Download className="w-4 h-4 mr-1.5" /> Export CSV
          </Button>
          <Button onClick={() => handleSave()} disabled={saving} className="min-h-[44px] sm:min-h-[40px] bg-[#0F294A] hover:bg-[#193B68] text-white whitespace-nowrap">
            <Save className="w-4 h-4 mr-1.5" /> {saving ? "Saving..." : "Save Log"}
          </Button>
        </div>
      </div>

      <div className="space-y-4 sm:space-y-5">
        <IncompleteDataAlert
          records={logRecords}
          onDelete={handleDeleteLog}
          onSaved={(updated) => setLogRecords((prev) => prev.map((r) => r.id === updated.id ? updated : r))} />
        

        {/* SECTION 1 */}
        <section className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-4 sm:px-5 py-3 bg-[#0e131d] border-b border-[#1e2740] text-white flex items-center gap-2">
            <span className="bg-[#00e5ff] text-[#0a0e17] w-6 h-6 rounded-full flex items-center justify-center text-sm font-bold shrink-0">1</span>
            <h2 className="text-sm font-semibold tracking-wide">PACKAGING ACTIVITY</h2>
          </div>
          <div className="p-4 sm:p-5 space-y-4 sm:space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
              <Field label="Date">
                <div className="relative">
                  <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
                  <Input type="date" value={form.shift_date} onChange={(e) => set("shift_date", e.target.value)} className="pl-9" />
                </div>
                {dayName && <p className="text-xs text-sky-600 mt-1 font-medium">{dayName}</p>}
              </Field>
              <Field label="Shift">
                <Select value={form.shift_type} onValueChange={(v) => set("shift_type", v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Morning">Morning</SelectItem>
                    <SelectItem value="Night">Night</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Packaging Line" required>
                <SearchableSelect
                  value={form.production_line || ""}
                  onValueChange={(v) => set("production_line", v)}
                  options={packagingLineOptions}
                  placeholder="Select packaging line"
                  searchPlaceholder="Search packaging line..."
                  allowCustom
                  clearable
                />
              </Field>
              <Field label="Product" required>
                <SearchableSelect
                  value={form.product_name}
                  onValueChange={handleProductChange}
                  options={
                    opts.products.length
                      ? opts.products.map((p) => ({
                          value: p.product_name,
                          label: p.product_name,
                          sublabel: [p.brand, normalizePackagingLineName(p.line_type)].filter(Boolean).join(" · ") || undefined,
                        }))
                      : productNames
                  }
                  placeholder="Select product"
                  searchPlaceholder="Search product..."
                  allowCustom
                  showFullOptions
                />
              </Field>
              <Field label="Planned Qty (Carton)" required>
                <Input type="number" min="0" value={form.planned_cartons} onChange={(e) => set("planned_cartons", e.target.value)} placeholder="0" />
              </Field>
              <Field label="Pcs per Carton" required>
                <Input type="number" min="0" value={form.pcs_per_carton} onChange={(e) => set("pcs_per_carton", e.target.value)} placeholder="0" />
              </Field>
              <Field label="Planned Qty (pcs)">
                <Input value={totalPlanned.toLocaleString()} readOnly className="bg-slate-50 font-semibold text-slate-700" />
              </Field>
              <Field label="Lot # (Batch)" required>
                <SearchableSelect
                  value={form.batch_number || ""}
                  onValueChange={(v) => set("batch_number", String(v || "").trim().toUpperCase())}
                  options={batchOptions}
                  placeholder="Select or enter batch..."
                  searchPlaceholder="Search or type batch number..."
                  emptyText="No matching batch. Type to add a custom batch."
                  allowCustom
                  clearable
                  showFullOptions
                />
              </Field>
              <Field label="Staff Count" required>
                <Input
                  type="number"
                  min="0"
                  placeholder="0"
                  value={form.staff_count === 0 || form.staff_count === "" || form.staff_count == null ? "" : form.staff_count}
                  onChange={(e) => set("staff_count", e.target.value === "" ? "" : Number(e.target.value))}
                />
              </Field>
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label className="block text-xs font-medium text-slate-500">
                  Staff Name <span className="text-red-500 ml-0.5">*</span>
                  <span className="ml-1.5 font-normal text-[11px] text-slate-400">
                    (IDN: OT &gt; 8pm · NI: OT &gt; 5pm)
                  </span>
                </Label>
                {canAddEmployee && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setEmployeeDialogOpen(true)}
                    className="min-h-[36px] sm:min-h-[30px] text-xs text-[#0F294A] border-[#E2E8F0] hover:bg-slate-50"
                  >
                    <Users className="w-3.5 h-3.5 mr-1.5" /> {canEditEmployees ? "Manage Employees" : "Add Employee"}
                  </Button>
                )}
              </div>

              <Popover open={staffPickerOpen} onOpenChange={setStaffPickerOpen}>
                <PopoverTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    role="combobox"
                    aria-expanded={staffPickerOpen}
                    className="w-full justify-between bg-white border-slate-200 font-normal text-slate-700 hover:bg-slate-50 h-auto min-h-[44px] sm:min-h-[40px] py-2"
                  >
                    <span className="truncate text-left">
                      {staffNames.length > 0
                        ? `${staffNames.length} selected: ${staffNames.join(", ")}`
                        : "Select staff..."}
                    </span>
                    <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] max-w-[calc(100vw-32px)] p-0 bg-white border border-slate-200 shadow-lg">
                  <div className="p-2 border-b border-slate-100">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <Input
                        value={staffSearch}
                        onChange={(e) => setStaffSearch(e.target.value)}
                        placeholder="Search employee..."
                        className="pl-8 h-9 sm:h-8 text-xs bg-white border-slate-200"
                      />
                    </div>
                  </div>
                  <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 p-1">
                    {filteredEmployees.length === 0 ? (
                      <p className="py-4 text-center text-xs text-slate-400">No matching employee.</p>
                    ) : (
                      filteredEmployees.map((emp) => {
                        const checked = staffNames.some((n) => n.toLowerCase() === emp.name.toLowerCase());
                        const isIndo = emp.nationality === "I";
                        return (
                          <label
                            key={emp.id}
                            className={`flex items-center justify-between gap-2 px-2.5 py-2.5 sm:py-2 rounded-md cursor-pointer text-xs transition-colors ${
                              checked ? "bg-sky-50" : "hover:bg-slate-50"
                            }`}
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <Checkbox
                                checked={checked}
                                onCheckedChange={() => toggleStaffName(emp.name)}
                              />
                              <span className="font-medium text-slate-800 truncate">{emp.name}</span>
                            </span>
                            <span
                              className={`shrink-0 text-[10px] font-semibold px-1.5 py-0.5 rounded-full border ${
                                isIndo
                                  ? "bg-blue-50 text-[#1D4ED8] border-blue-200"
                                  : "bg-slate-100 text-slate-600 border-slate-200"
                              }`}
                            >
                              {isIndo ? "IDN · OT > 8pm" : "NI · OT > 5pm"}
                            </span>
                          </label>
                        );
                      })
                    )}
                  </div>
                  <div className="px-2.5 py-2 border-t border-slate-100 bg-slate-50 flex items-center justify-between text-xs text-slate-500">
                    <span>{staffNames.length} selected</span>
                    <button
                      type="button"
                      onClick={() => setStaffPickerOpen(false)}
                      className="text-sky-700 font-semibold hover:underline px-2 py-0.5"
                    >
                      Done
                    </button>
                  </div>
                </PopoverContent>
              </Popover>

              {staffNames.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {staffNames.map((name) => {
                    const isIndo = employeeNationalityOf(name) === "I";
                    return (
                      <Badge
                        key={name}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium border ${
                          isIndo
                            ? "bg-blue-50 text-[#1D4ED8] border-blue-200 hover:bg-blue-50"
                            : "bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-100"
                        }`}
                      >
                        <span>{name}</span>
                        <span className="text-[10px] opacity-75">({isIndo ? "IDN" : "NI"})</span>
                        <button
                          type="button"
                          onClick={() => removeStaffName(name)}
                          className="ml-0.5 rounded-full hover:bg-black/10 p-1 -mr-1"
                          title={`Remove ${name}`}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </Badge>
                    );
                  })}
                </div>
              )}
            </div>

            <div>
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">Task Checklist <span className="text-red-500 normal-case">*</span></p>
              <div className="grid grid-cols-1 min-[400px]:grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3 bg-slate-50 border border-slate-200 rounded-lg p-3.5 sm:p-4">
                {taskChecklist.map((t) =>
                <label key={t.key} className="flex items-center gap-2.5 min-h-[36px] sm:min-h-0 cursor-pointer">
                    <Checkbox checked={form[t.key]} onCheckedChange={(c) => set(t.key, c === true)} />
                    <span className="text-sm text-slate-700">{t.label}</span>
                  </label>
                )}
              </div>
            </div>

            <div>
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">Work Segments &amp; Yield <span className="text-red-500 normal-case">*</span></p>
              <div className="border border-slate-200 rounded-lg overflow-x-auto">
                <table className="w-full text-sm min-w-[740px]">
                  <thead className="bg-slate-50 border-b border-slate-200">
                    <tr>
                      <th className="px-3 py-2 text-left font-medium text-slate-600">Segment</th>
                      <th className="px-3 py-2 text-left font-medium text-slate-600 w-28">Start</th>
                      <th className="px-3 py-2 text-left font-medium text-slate-600 w-28">End</th>
                      <th className="px-3 py-2 text-right font-medium text-slate-600 w-20">Hours</th>
                      <th className="px-3 py-2 text-right font-medium text-slate-600 w-36">
                        <div className="flex flex-col items-end gap-1">
                          <span>Actual Output</span>
                          <div className="inline-flex rounded-md border border-slate-200 overflow-hidden">
                            <button
                              type="button"
                              onClick={() => setOutputUnit("units")}
                              className={`px-2 py-0.5 text-[10px] font-semibold transition-colors ${outputUnit === "units" ? "bg-sky-600 text-white" : "bg-white text-slate-500 hover:bg-slate-50"}`}
                            >
                              Units
                            </button>
                            <button
                              type="button"
                              onClick={() => setOutputUnit("carton")}
                              className={`px-2 py-0.5 text-[10px] font-semibold transition-colors ${outputUnit === "carton" ? "bg-sky-600 text-white" : "bg-white text-slate-500 hover:bg-slate-50"}`}
                            >
                              Carton
                            </button>
                          </div>
                        </div>
                      </th>
                      <th className="px-3 py-2 text-right font-medium text-slate-600 w-24">UPM</th>
                      <th className="px-3 py-2 w-10"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {timeRows.map((row, i) => {
                      const invalidRange = isInvalidTimeRange(row.start, row.end);
                      const segHours = calcHours(row.start, row.end);
                      const isLongSegment = !invalidRange && segHours > MAX_REASONABLE_SHIFT_HOURS;
                      return (
                        <tr key={i} className={invalidRange ? "bg-red-50/50" : isLongSegment ? "bg-amber-50/50" : ""}>
                          <td className="px-3 py-2 text-slate-700 whitespace-nowrap">Segment {i + 1}</td>
                          <td className="px-2 py-1.5">
                            <Input
                              type="time"
                              value={row.start}
                              onChange={(e) => updateTimeRow(i, "start", e.target.value)}
                              className={`h-10 sm:h-8 ${invalidRange ? "border-red-400 focus-visible:ring-red-400" : ""}`}
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <Input
                              type="time"
                              value={row.end}
                              onChange={(e) => updateTimeRow(i, "end", e.target.value)}
                              className={`h-10 sm:h-8 ${invalidRange ? "border-red-400 focus-visible:ring-red-400" : ""}`}
                            />
                          </td>
                          <td className={`px-3 py-2 text-right tabular-nums whitespace-nowrap ${invalidRange ? "text-red-600 font-semibold" : isLongSegment ? "text-amber-700 font-semibold" : "text-slate-700"}`}>
                            {invalidRange ? "Invalid" : segHours.toFixed(2)}
                          </td>
                          <td className="px-2 py-1.5"><Input type="number" value={row.actual_output} onChange={(e) => updateTimeRow(i, "actual_output", e.target.value)} className="h-10 sm:h-8 text-right" placeholder="0" /></td>
                          <td className="px-3 py-2 text-right text-slate-700 tabular-nums">
                            {calcUpm(
                              row.start,
                              row.end,
                              outputUnit === "carton"
                                ? (Number(row.actual_output) || 0) * (pcsPerCartonValue > 0 ? pcsPerCartonValue : 1)
                                : row.actual_output
                            ).toFixed(2)}
                          </td>
                          <td className="px-2 py-1.5">
                            {timeRows.length > 1 &&
                          <Button variant="ghost" size="icon" onClick={() => removeTimeRow(i)} className="text-red-400 hover:text-red-600 h-10 w-10 sm:h-8 sm:w-8">
                                <Trash2 className="w-4 h-4" />
                              </Button>
                          }
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot className="bg-slate-50 border-t-2 border-slate-200">
                    <tr>
                      <td className="px-3 py-2 font-semibold text-slate-700" colSpan={3}>Gross Duration</td>
                      <td className={`px-3 py-2 text-right font-semibold tabular-nums whitespace-nowrap ${grossHours > MAX_REASONABLE_SHIFT_HOURS ? "text-amber-700" : "text-slate-700"}`}>{grossHours.toFixed(2)} hrs</td>
                      <td className="px-3 py-2 text-right font-semibold text-slate-700 tabular-nums">
                        {outputUnit === "carton" && pcsPerCartonValue > 0
                          ? `${rawActualSum.toLocaleString()} ctn (${totalActual.toLocaleString()} pcs)`
                          : `${totalActual.toLocaleString()} pcs`}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold text-slate-700 tabular-nums">{(grossHours > 0 ? totalActual / grossHours / 60 : 0).toFixed(2)}</td>
                      <td></td>
                    </tr>
                  </tfoot>
                </table>
              </div>
              {invalidSegmentNumbers.length > 0 && (
                <div className="mt-2 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                  <span>
                    End time must be after Start time for Segment {invalidSegmentNumbers.join(", ")}. Please check AM/PM and update the times before saving.
                  </span>
                </div>
              )}
              {longDurationWarnings.length > 0 && (
                <div className="mt-2 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                  <span>
                    <strong>Long duration warning (&gt; {MAX_REASONABLE_SHIFT_HOURS} hrs):</strong> {longDurationWarnings.join("; ")}. Please double-check AM/PM and times — you will be asked to confirm before saving.
                  </span>
                </div>
              )}
              <Button variant="outline" size="sm" onClick={addTimeRow} className="min-h-[40px] sm:min-h-[34px] text-sky-600 border-sky-200 hover:bg-sky-50 mt-2">
                <Plus className="w-4 h-4 mr-1" /> Add Segment
              </Button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 sm:gap-4">
              <Field label="Break Duration">
                <Select value={String(form.break_duration)} onValueChange={(v) => set("break_duration", Number(v))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="0">None</SelectItem>
                    <SelectItem value="1">1 hour</SelectItem>
                    <SelectItem value="1.5">1.5 hours</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Net Duration (hrs)">
                <Input value={netHours.toFixed(1)} readOnly className="bg-slate-50 font-semibold text-slate-700" />
              </Field>
              <Field label="Overtime (auto)">
                <div className="relative">
                  <Timer className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-amber-500" />
                  <Input
                    value={otManHours > 0 ? `${otManHours.toFixed(2)} man-hrs (${otHours.toFixed(2)}h avg)` : "0 hrs"}
                    readOnly
                    className={`pl-9 font-semibold ${otManHours > 0 ? "text-amber-600 bg-amber-50" : "text-slate-500 bg-slate-50"}`}
                  />
                </div>
                {(otSummary.indoCount > 0 || otSummary.nonIndoCount > 0) && (
                  <p className="text-[11px] text-slate-500 mt-1">
                    {otSummary.indoCount > 0 && (
                      <span className="text-[#1D4ED8] font-medium">
                        {otSummary.indoCount} IDN (OT &gt; 8pm: {otSummary.indoHoursPerWorker.toFixed(2)}h)
                      </span>
                    )}
                    {otSummary.indoCount > 0 && otSummary.nonIndoCount > 0 && " · "}
                    {otSummary.nonIndoCount > 0 && (
                      <span>
                        {otSummary.nonIndoCount} NI (OT &gt; 5pm: {otSummary.nonIndoHoursPerWorker.toFixed(2)}h)
                      </span>
                    )}
                  </p>
                )}
              </Field>
            </div>
          </div>
        </section>

        {/* SECTION 2 */}
        <section className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-4 sm:px-5 py-3 bg-[#0e131d] border-b border-[#1e2740] text-white flex items-center gap-2">
            <span className="bg-[#ff9f43] text-[#0a0e17] w-6 h-6 rounded-full flex items-center justify-center text-sm font-bold shrink-0">2</span>
            <h2 className="text-sm font-semibold tracking-wide">DOWNTIME RECORD</h2>
          </div>
          <div className="p-4 sm:p-5">
            <div className="border border-slate-200 rounded-lg overflow-x-auto">
              <table className="w-full text-sm min-w-[600px]">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2 text-left font-medium text-slate-600 w-10">#</th>
                    <th className="px-3 py-2 text-left font-medium text-slate-600">Reason</th>
                    <th className="px-3 py-2 text-left font-medium text-slate-600 w-32">Start</th>
                    <th className="px-3 py-2 text-left font-medium text-slate-600 w-32">End</th>
                    <th className="px-3 py-2 text-right font-medium text-slate-600 w-24">Min</th>
                    <th className="px-3 py-2 text-left font-medium text-slate-600 w-48">Remarks</th>
                    <th className="px-3 py-2 w-10"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {downtimeRows.map((row, i) => {
                    const invalidDt = isInvalidTimeRange(row.start, row.end);
                    return (
                      <tr key={i} className={invalidDt ? "bg-red-50/50" : ""}>
                        <td className="px-3 py-2 text-slate-500">{i + 1}</td>
                        <td className="px-2 py-1.5">
                          <Select value={row.reason} onValueChange={(v) => updateDowntime(i, "reason", v)}>
                            <SelectTrigger className="h-10 sm:h-8"><SelectValue placeholder="Select reason" /></SelectTrigger>
                            <SelectContent>
                              {downtimeReasons.map((r) => <SelectItem key={r.label} value={r.label}>{r.label} — {r.hint}</SelectItem>)}
                            </SelectContent>
                          </Select>
                        </td>
                        <td className="px-2 py-1.5">
                          <Input
                            type="time"
                            value={row.start}
                            onChange={(e) => updateDowntime(i, "start", e.target.value)}
                            className={`h-10 sm:h-8 ${invalidDt ? "border-red-400 focus-visible:ring-red-400" : ""}`}
                          />
                        </td>
                        <td className="px-2 py-1.5">
                          <Input
                            type="time"
                            value={row.end}
                            onChange={(e) => updateDowntime(i, "end", e.target.value)}
                            className={`h-10 sm:h-8 ${invalidDt ? "border-red-400 focus-visible:ring-red-400" : ""}`}
                          />
                        </td>
                        <td className={`px-3 py-2 text-right tabular-nums ${invalidDt ? "text-red-600 font-semibold" : "text-slate-700"}`}>
                          {invalidDt ? "Invalid" : calcMinutes(row.start, row.end)}
                        </td>
                        <td className="px-2 py-1.5"><Input value={row.remarks} onChange={(e) => updateDowntime(i, "remarks", e.target.value)} className="h-10 sm:h-8" placeholder="Remarks" /></td>
                        <td className="px-2 py-1.5">
                          {downtimeRows.length > 1 &&
                        <Button variant="ghost" size="icon" onClick={() => removeDowntime(i)} className="text-red-400 hover:text-red-600 h-10 w-10 sm:h-8 sm:w-8">
                              <Trash2 className="w-4 h-4" />
                            </Button>
                        }
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="bg-slate-50 border-t-2 border-slate-200">
                  <tr>
                    <td className="px-3 py-2 font-semibold text-slate-700" colSpan={4}>Total Downtime</td>
                    <td className="px-3 py-2 text-right font-semibold text-amber-600 tabular-nums">{totalDowntime} min</td>
                    <td></td>
                    <td></td>
                  </tr>
                </tfoot>
              </table>
            </div>
            {invalidDowntimeNumbers.length > 0 && (
              <div className="mt-2 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                <span>
                  End time must be after Start time for Downtime row {invalidDowntimeNumbers.join(", ")}.
                </span>
              </div>
            )}
            <Button variant="outline" size="sm" onClick={addDowntime} className="min-h-[40px] sm:min-h-[34px] text-amber-600 border-amber-200 hover:bg-amber-50 mt-2">
              <Plus className="w-4 h-4 mr-1" /> Add Downtime
            </Button>
          </div>
        </section>

        {/* SECTION 3 */}
        <section className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-4 sm:px-5 py-3 bg-[#0e131d] border-b border-[#1e2740] text-white flex items-center gap-2">
            <span className="bg-[#ff4d4d] text-white w-6 h-6 rounded-full flex items-center justify-center text-sm font-bold shrink-0">3</span>
            <h2 className="text-sm font-semibold tracking-wide">PACKAGING MATERIAL WASTAGE</h2>
          </div>
          <div className="p-4 sm:p-5">
            <p className="text-xs text-slate-500 mb-3">
              <span className="text-red-500 font-medium">* Fill at least 1 component.</span> Inputs in <strong>pcs</strong> ({totalActual.toLocaleString()}), except Carton Box in <strong>cartons</strong> ({totalCartons.toLocaleString()}).
            </p>
            <div className="mb-3 w-full sm:max-w-xs">
              <Field label="Product Type / Size">
                <Input value={form.product_type} onChange={(e) => set("product_type", e.target.value)} placeholder="e.g. 1L, 200g" />
              </Field>
            </div>
            <div className="space-y-3">
              <WastagePickerRow
                title="Primary Container"
                options={wasteComponents.filter((c) => primaryContainers.includes(c.key))}
                value={primaryContainer}
                onValueChange={changePrimary}
                usedValue={primaryContainer ? form[`${primaryContainer}_used`] : 0}
                wasteValue={primaryContainer ? form[`${primaryContainer}_waste`] : 0}
                onWasteChange={(v) => set(`${primaryContainer}_waste`, v)}
                placeholder="Select container"
              />
              <WastagePickerRow
                title="Closure"
                options={wasteComponents.filter((c) => closures.includes(c.key))}
                value={closure}
                onValueChange={changeClosure}
                usedValue={closure ? form[`${closure}_used`] : 0}
                wasteValue={closure ? form[`${closure}_waste`] : 0}
                onWasteChange={(v) => set(`${closure}_waste`, v)}
                placeholder="Select closure"
              />
              <WastageGroupTable
                title="Labeling & Carton"
                components={remainingComponents}
                form={form}
                set={set}
              />
              <div className="flex flex-wrap items-center justify-between sm:justify-end gap-x-6 gap-y-1.5 text-sm bg-slate-50 border border-slate-200 rounded-lg px-4 py-2.5">
                <span className="text-slate-600">Total Used: <span className="font-semibold text-slate-700 tabular-nums">{totalUsed.toLocaleString()}</span></span>
                <span className="text-slate-600">Total Wasted: <span className="font-semibold text-red-500 tabular-nums">{totalWaste.toLocaleString()}</span></span>
              </div>
            </div>
          </div>
        </section>

        {/* SUMMARY */}
        <div className="bg-slate-900 rounded-xl p-4 sm:px-5 sm:py-4 grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-3 sm:gap-x-6 sm:gap-y-2 text-xs sm:text-sm text-white">
          <span className="flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4 text-sky-400 shrink-0" /> Achieve: <span className="font-bold text-sky-400 tabular-nums">{achieveRate}%</span></span>
          <span className="flex items-center gap-1.5"><Recycle className="w-4 h-4 text-rose-400 shrink-0" /> Waste: <span className="font-bold text-rose-400 tabular-nums">{totalWaste.toLocaleString()} pcs</span></span>
          <span className="flex items-center gap-1.5"><Timer className="w-4 h-4 text-amber-400 shrink-0" /> OT: <span className="font-bold text-amber-400 tabular-nums">{otManHours.toFixed(2)} hrs</span></span>
          <span className="flex items-center gap-1.5">OT Spend: <span className="font-bold text-orange-400 tabular-nums">RM {otSpend.toFixed(2)}</span></span>
          <span className="flex items-center gap-1.5"><AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" /> Downtime: <span className="font-bold text-amber-400 tabular-nums">{totalDowntime} min</span></span>
          <span className="flex items-center gap-1.5"><Gauge className="w-4 h-4 text-violet-400 shrink-0" /> UPM: <span className="font-bold text-violet-400 tabular-nums">{totalUpm.toFixed(2)}</span></span>
        </div>
      </div>

      {/* Confirmation dialog when work segment / shift duration exceeds 12 hours */}
      <AlertDialog
        open={Boolean(longDurationConfirm)}
        onOpenChange={(open) => {
          if (!open) setLongDurationConfirm(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-amber-700">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              Confirm Long Shift Duration
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm text-slate-600">
                <p>
                  The entered work duration exceeds {MAX_REASONABLE_SHIFT_HOURS} hours:
                </p>
                <ul className="list-disc pl-5 space-y-1 font-medium text-slate-800">
                  {(longDurationConfirm?.reasons || []).map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
                </ul>
                <p>
                  Please verify the Start and End times (including AM/PM) are correct. Do you want to save this log anyway?
                </p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Go Back &amp; Edit</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setLongDurationConfirm(null);
                handleSave({ skipLongDurationConfirm: true });
              }}
              className="bg-amber-600 hover:bg-amber-700 text-white"
            >
              Save Anyway
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Quick Employee List Manager Dialog (Packaging Supervisor / Manager / Admin) */}
      <Dialog open={employeeDialogOpen} onOpenChange={setEmployeeDialogOpen}>
        <DialogContent className="bg-white border-[#E2E8F0] text-[#0F294A] sm:max-w-4xl max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-[#0F294A]">
              {canEditEmployees ? "Manage Employees" : "Add Employee"}
            </DialogTitle>
          </DialogHeader>
          <EmployeeListManager
            embedded
            onChanged={(updatedList) => setEmployees(updatedList)}
          />
        </DialogContent>
      </Dialog>

      <DailyPackagingImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        defaultEntity="ShiftLog"
        onImported={reloadRecentShiftLogs}
      />
    </div>);

}

function Field({ label, children, required }) {
  return (
    <div>
      <Label className="block text-xs font-medium text-slate-500 mb-1">
        {label}{required && <span className="text-red-500 ml-0.5">*</span>}
      </Label>
      {children}
    </div>);

}