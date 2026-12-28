import React, { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { base44 } from "@/api/base44Client";
import { actingUserName } from "@/lib/permissions";
import { eventStamp, todayStr } from "@/lib/warehouse";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SearchableSelect } from "@/components/ui/searchable-select";
import EvidenceUploader from "@/components/requests/EvidenceUploader";
import {
  loadBatchOptions,
  loadMaterialAndPackagingOptions,
  loadProductHoldOptions,
  loadProductionOrderOptions,
  loadProductOptions,
  loadUserOptions,
} from "@/lib/masterOptions";
import {
  REQUEST_TYPES,
  DOWNTIME_TYPE,
  ITEM_TYPE,
  APPROVAL_TYPE,
  APPROVAL_CONDITIONAL_FIELDS,
  DEFAULT_FORM_CONFIG,
  DEFAULT_REQUIRED,
  FIELD_LABELS,
  LABELLING_TYPE,
  PURCHASE_TYPE,
  TYPE_FIELDS,
  normalizeOwnerTeams,
} from "@/lib/requestConstants";

const keysOf = (type) => TYPE_FIELDS[type].map((f) => f.key);
const ALL_CONDITIONAL_KEYS = new Set(Object.values(APPROVAL_CONDITIONAL_FIELDS).flat());
const todayDateStr = () => todayStr();

// The fields shown for the selected type; hidden fields are neither required
// nor saved.
const visibleKeysFor = (type, values) => {
  if (type === DOWNTIME_TYPE) return [...keysOf(DOWNTIME_TYPE), "notes", "is_demo"];
  if (type === ITEM_TYPE) return keysOf(ITEM_TYPE);
  const baseApproval = keysOf(APPROVAL_TYPE).filter((k) => !ALL_CONDITIONAL_KEYS.has(k));
  return [...baseApproval, ...(APPROVAL_CONDITIONAL_FIELDS[values.approval_type] || [])];
};

// How each field renders; select options come from the admin-editable config and backend masters.
const fieldDefs = (config) => ({
  shift_date: { type: "date" },
  shift_type: { type: "select", options: ["Morning", "Night"], default: "Morning" },
  start_time: { type: "time" },
  end_time: { type: "time" },
  duration_min: { type: "number" },
  category: { type: "select", options: config.categories, default: "Mechanical" },
  reason: { type: "textarea" },
  immediate_action_taken: { type: "textarea" },
  product_affected: { type: "select", options: ["No", "Yes"], default: "No" },
  notes: { type: "textarea" },
  is_demo: { type: "checkbox" },
  item_name: { type: "material" },
  quantity: { type: "number" },
  unit: { type: "text" },
  urgency: { type: "select", options: config.urgencies, default: "Normal" },
  needed_by_date: { type: "date" },
  item_category: { type: "select", options: config.item_categories },
  estimated_cost: { type: "number" },
  approval_type: { type: "select", options: config.approval_types },
  description: { type: "textarea" },
  product_sku: { type: "product" },
  batch_number: { type: "batch" },
  order_number: { type: "order" },
  quantity_affected: { type: "number" },
  proposed_action: { type: "select", options: config.proposed_actions },
  impact_if_not_approved: { type: "textarea" },
  needed_by_datetime: { type: "datetime" },
  printed_value: { type: "text" },
  correct_value: { type: "text" },
  printed_item: { type: "select", options: config.printed_items },
  qty_produced: { type: "number" },
  already_packed: { type: "select", options: ["No", "Yes"], default: "No" },
  packed_qty: { type: "number" },
  line_stopped: { type: "select", options: ["No", "Yes"], default: "No" },
  ot_workers: { type: "number" },
  ot_hours: { type: "number" },
  ot_reason: { type: "text" },
  ot_date: { type: "date" },
  rework_reason: { type: "textarea" },
  rework_method: { type: "text" },
  qa_signoff: { type: "user" },
  hold_reference: { type: "hold" },
  qa_decision: { type: "text" },
  purchase_amount: { type: "number" },
  sop_reference: { type: "text" },
  sop_deviation: { type: "textarea" },
  sop_risk: { type: "text" },
  sop_duration: { type: "text" },
});

// New / Edit Request form: common fields for all three types, per-type fields that
// change with the Request Type, required-field validation with asterisks,
// and evidence upload. Hidden fields are never required and never saved.
export default function RequestFormDialog({ open, onOpenChange, user, config = DEFAULT_FORM_CONFIG, initialRecord = null, onSaved }) {
  const isEdit = !!initialRecord?.id;
  const [type, setType] = useState(DOWNTIME_TYPE);
  const [values, setValues] = useState({});
  const [evidenceFiles, setEvidenceFiles] = useState([]);
  const [existingEvidence, setExistingEvidence] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [opts, setOpts] = useState({
    products: [],
    batches: [],
    orders: [],
    materials: [],
    users: [],
    holds: [],
  });

  useEffect(() => {
    if (!open || opts.products.length) return;
    Promise.all([
      loadProductOptions(),
      loadBatchOptions(),
      loadProductionOrderOptions(),
      loadMaterialAndPackagingOptions(),
      loadUserOptions(),
      loadProductHoldOptions(),
    ]).then(([products, batches, orders, materials, users, holds]) => {
      setOpts({ products, batches, orders, materials, users, holds });
    }).catch((err) => {
      console.warn("[RequestFormDialog] Failed to load form options:", err?.message || err);
      toast.error(err?.message || "Could not load request form options.");
    });
  }, [open, opts.products.length]);

  const defs = useMemo(() => fieldDefs(config), [config]);

  const defaults = useMemo(() => {
    const d = { owners: [] };
    Object.entries(defs).forEach(([k, def]) => {
      d[k] = def.type === "checkbox" ? false : def.default !== undefined ? def.default : "";
    });
    return d;
  }, [defs]);

  useEffect(() => {
    if (!open) return;
    if (initialRecord?.id) {
      const recType = initialRecord._type || initialRecord.request_type || DOWNTIME_TYPE;
      setType(recType);
      const init = { ...defaults };
      Object.keys(defaults).forEach((k) => {
        if (initialRecord[k] !== undefined && initialRecord[k] !== null) {
          init[k] = initialRecord[k];
        }
      });
      const recOwners = normalizeOwnerTeams(
        Array.isArray(initialRecord.owners) && initialRecord.owners.length
          ? initialRecord.owners
          : initialRecord.owner || []
      );
      init.owners = recOwners;
      setValues(init);
      setExistingEvidence(Array.isArray(initialRecord.evidence_files) ? initialRecord.evidence_files : []);
      setEvidenceFiles([]);
      setError("");
    } else {
      setType(DOWNTIME_TYPE);
      const init = { ...defaults, shift_date: todayDateStr() };
      setValues(init);
      setExistingEvidence([]);
      setEvidenceFiles([]);
      setError("");
    }
  }, [open, initialRecord?.id]);

  const visibleKeys = visibleKeysFor(type, values);
  const requiredKeys = config.required?.[type] || DEFAULT_REQUIRED[type];
  const requesterName = user?.full_name || user?.email || "";

  // Labelling / Packaging Error requests are always routed to QAQC.
  const qaForced = type === APPROVAL_TYPE && values.approval_type === LABELLING_TYPE;

  // Changing the Request Type clears the hidden fields but keeps common ones (owners & shift_date).
  const switchType = (t) => {
    setType(t);
    setValues((v) => ({
      ...defaults,
      shift_date: v.shift_date || todayDateStr(),
      owners: v.owners,
    }));
    setError("");
  };

  const set = (key, value) => setValues((v) => ({ ...v, [key]: value }));

  const setApprovalType = (v) => {
    setValues((prev) => {
      const owners = [...(prev.owners || [])];
      if (v === LABELLING_TYPE && !owners.includes("QAQC")) owners.push("QAQC");
      return { ...prev, approval_type: v, owners };
    });
  };

  const toggleOwner = (team, checked) => {
    if (qaForced && team === "QAQC" && !checked) return;
    setValues((v) => ({
      ...v,
      owners: checked ? [...(v.owners || []), team] : (v.owners || []).filter((t) => t !== team),
    }));
  };

  // Auto-calculate the downtime duration from the start and end times (handles overnight).
  useEffect(() => {
    if (type !== DOWNTIME_TYPE) return;
    const m = /^(\d{1,2}):(\d{2})$/.exec(values.start_time || "");
    const n = /^(\d{1,2}):(\d{2})$/.exec(values.end_time || "");
    if (m && n) {
      let mins = +n[1] * 60 + +n[2] - (+m[1] * 60 + +m[2]);
      if (mins < 0) mins += 24 * 60;
      if (mins > 0) setValues((v) => (v.duration_min === mins ? v : { ...v, duration_min: mins }));
    }
  }, [type, values.start_time, values.end_time]);

  const evidenceRequired =
    type === DOWNTIME_TYPE
      ? config.evidence_required_downtime !== false
      : type === ITEM_TYPE
        ? false
        : (config.evidence_required_approval_types || []).includes(values.approval_type);

  const audit = async (action, recordId, details) => {
    try {
      await base44.entities.AuditLog.create({
        event_time: new Date().toISOString(),
        event_stamp: eventStamp(),
        user_name: actingUserName(user),
        module: "Requests & Stoppages",
        action,
        record_id: recordId || "",
        details,
        old_value: "",
        new_value: "Submitted",
      });
    } catch {
      // An audit write must never block the submission.
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    const missing = [];
    if (!(values.owners || []).length) missing.push("Owner");
    visibleKeys.forEach((k) => {
      if (requiredKeys.includes(k) && (values[k] === "" || values[k] === undefined || values[k] === null)) {
        missing.push(FIELD_LABELS[k] || k);
      }
    });
    if (missing.length) {
      setError(`Required: ${missing.join(", ")}.`);
      return;
    }
    if (evidenceRequired && evidenceFiles.length === 0 && existingEvidence.length === 0) {
      setError("Add at least one evidence photo before submitting.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      // Upload newly attached evidence privately; preserve existing files when editing.
      const evidence_files = [...existingEvidence];
      for (const f of evidenceFiles) {
        const { file_uri } = await base44.integrations.Core.UploadPrivateFile({ file: f.file });
        evidence_files.push({
          file_uri,
          file_name: f.file.name,
          caption: f.caption || "",
          uploaded_by: requesterName,
          uploaded_date: new Date().toISOString(),
        });
      }

      // Auto-routing rules.
      const owners = normalizeOwnerTeams(values.owners || []);
      if (qaForced && !owners.includes("QAQC")) owners.push("QAQC");
      if (
        type === APPROVAL_TYPE &&
        values.approval_type === PURCHASE_TYPE &&
        Number(values.purchase_amount || 0) > (config.purchase_md_limit ?? 500) &&
        !owners.includes("Admin")
      ) {
        owners.push("Admin");
      }

      // Only the visible fields of the selected type are saved.
      // Empty strings for number/date fields are converted to null so Postgres never rejects them.
      const payload = { owners, evidence_files };
      visibleKeys.forEach((k) => {
        const def = defs[k];
        const val = values[k];
        if (def?.type === "number") {
          payload[k] = val === "" || val === undefined || val === null ? null : Number(val);
        } else if ((def?.type === "date" || def?.type === "datetime") && val === "") {
          payload[k] = null;
        } else {
          payload[k] = val;
        }
      });

      let saved;
      if (type === DOWNTIME_TYPE) {
        const downtimePayload = {
          ...payload,
          owner: owners.join(", "),
          shift_date: payload.shift_date || todayDateStr(),
          ...(isEdit ? {} : { status: "Open" }),
        };
        const writeDowntime = (data) =>
          isEdit
            ? base44.entities.Downtime.update(initialRecord.id, data)
            : base44.entities.Downtime.create(data);
        try {
          saved = await writeDowntime(downtimePayload);
        } catch (firstErr) {
          // Fallback if downtimes.start_time/end_time is still TIMESTAMPTZ in Supabase
          const msg = String(firstErr?.message || "").toLowerCase();
          if (msg.includes("timestamp") || msg.includes("time")) {
            const baseDate = downtimePayload.shift_date || todayDateStr();
            const fallbackPayload = {
              ...downtimePayload,
              start_time: /^\d{1,2}:\d{2}$/.test(String(downtimePayload.start_time || ""))
                ? new Date(`${baseDate}T${String(downtimePayload.start_time).padStart(5, "0")}:00`).toISOString()
                : downtimePayload.start_time || null,
              end_time: /^\d{1,2}:\d{2}$/.test(String(downtimePayload.end_time || ""))
                ? new Date(`${baseDate}T${String(downtimePayload.end_time).padStart(5, "0")}:00`).toISOString()
                : downtimePayload.end_time || null,
            };
            saved = await writeDowntime(fallbackPayload);
          } else {
            throw firstErr;
          }
        }
      } else {
        const requestPayload = {
          ...payload,
          request_type: type,
          shift_date: initialRecord?.shift_date || todayDateStr(),
          ...(isEdit
            ? {}
            : {
                requester_name: requesterName,
                requester_id: user?.id || "",
                requester_email: user?.email || "",
                created_by: user?.email || "",
                status: "Submitted",
              }),
        };
        saved = isEdit
          ? await base44.entities.Request.update(initialRecord.id, requestPayload)
          : await base44.entities.Request.create(requestPayload);
      }

      if (!saved?.id) {
        throw new Error("Record was not saved to the database. Please try again.");
      }

      await audit(
        isEdit ? "Updated" : "Created",
        saved?.id,
        `${isEdit ? "Updated" : "New"} ${type} submitted${evidence_files.length ? ` with ${evidence_files.length} evidence file(s)` : ""}`
      );

      // Labelling / Packaging Error: hold the affected product until QA/QC decides.
      if (!isEdit && type === APPROVAL_TYPE && values.approval_type === LABELLING_TYPE) {
        try {
          const hold = await base44.entities.ProductHold.create({
            production_line: values.production_line || "",
            shift_date: todayDateStr(),
            product_name: values.product_sku || "",
            batch_number: values.batch_number || "",
            hold_qty: values.qty_produced || 0,
            hold_reason: `Labelling / Packaging Error — ${values.description || "under review"}`.slice(0, 200),
            held_by: requesterName,
            owner: "QAQC",
            status: "Open",
            notes: "Automatically held from the approval request until QAQC decides.",
          });
          await audit("Created", hold?.id, "Affected product automatically placed on Hold (Labelling / Packaging Error)");
        } catch {
          toast.warning("Request saved, but automatic Product Hold creation failed. Please add a Product Hold manually.");
        }
      }

      onSaved?.({ record: saved, isEdit, entityType: type });
      onOpenChange(false);
    } catch (err) {
      setError(err?.message || "Could not submit the request. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const renderField = (key) => {
    const def = defs[key];
    if (!def) return null;
    const label = FIELD_LABELS[key] || key;
    const required = requiredKeys.includes(key);
    if (def.type === "checkbox") {
      return (
        <div key={key} className="sm:col-span-2 flex items-center gap-2.5 min-h-[40px] pt-1">
          <Checkbox id={key} checked={!!values[key]} onCheckedChange={(c) => set(key, c === true)} />
          <Label htmlFor={key} className="text-sm text-[#64748B] font-normal cursor-pointer">{label}</Label>
        </div>
      );
    }
    const isFullWidth = def.type === "textarea";
    return (
      <div key={key} className={`space-y-1.5 ${isFullWidth ? "sm:col-span-2" : ""}`}>
        <Label htmlFor={key} className="text-xs text-[#64748B]">
          {label} {required && <span className="text-rose-600">*</span>}
        </Label>
        {def.type === "select" ? (
          <Select value={values[key] || undefined} onValueChange={(v) => (key === "approval_type" ? setApprovalType(v) : set(key, v))}>
            <SelectTrigger id={key} className="min-h-[44px] sm:min-h-[40px] bg-white border-[#E2E8F0] text-[#0F294A]">
              <SelectValue placeholder={`Select ${label}`} />
            </SelectTrigger>
            <SelectContent>
              {(def.options || []).map((opt) => (
                <SelectItem key={opt} value={opt}>{opt}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : def.type === "product" ? (
          <SearchableSelect
            id={key}
            value={values[key] ?? ""}
            onValueChange={(v) => set(key, v)}
            options={opts.products}
            placeholder="Select product..."
            searchPlaceholder="Search product..."
            allowCustom={opts.products.length === 0}
            clearable={!required}
          />
        ) : def.type === "batch" ? (
          <SearchableSelect
            id={key}
            value={values[key] ?? ""}
            onValueChange={(v) => set(key, v)}
            options={opts.batches}
            placeholder="Select batch..."
            searchPlaceholder="Search batch number..."
            allowCustom
            clearable={!required}
          />
        ) : def.type === "order" ? (
          <SearchableSelect
            id={key}
            value={values[key] ?? ""}
            onValueChange={(v) => set(key, v)}
            options={opts.orders}
            placeholder="Select production order..."
            searchPlaceholder="Search order..."
            allowCustom
            clearable={!required}
          />
        ) : def.type === "material" ? (
          <SearchableSelect
            id={key}
            value={values[key] ?? ""}
            onValueChange={(v) => {
              const match = opts.materials.find((m) => m.value === v || m.label === v);
              setValues((prev) => ({
                ...prev,
                [key]: v,
                ...(match?.unit && !prev.unit ? { unit: match.unit } : {}),
              }));
            }}
            options={opts.materials}
            placeholder="Select material / item..."
            searchPlaceholder="Search item..."
            allowCustom
            clearable={!required}
          />
        ) : def.type === "user" ? (
          <SearchableSelect
            id={key}
            value={values[key] ?? ""}
            onValueChange={(v) => set(key, v)}
            options={opts.users}
            placeholder={`Select ${label}`}
            searchPlaceholder="Search person..."
            allowCustom={opts.users.length === 0}
            clearable={!required}
          />
        ) : def.type === "hold" ? (
          <SearchableSelect
            id={key}
            value={values[key] ?? ""}
            onValueChange={(v) => set(key, v)}
            options={opts.holds}
            placeholder="Select hold reference..."
            searchPlaceholder="Search held batch..."
            allowCustom
            clearable={!required}
          />
        ) : def.type === "textarea" ? (
          <Textarea
            id={key}
            value={values[key] ?? ""}
            onChange={(e) => set(key, e.target.value)}
            className="bg-white border-[#E2E8F0] text-[#0F294A] min-h-[70px]"
          />
        ) : (
          <Input
            id={key}
            type={def.type === "number" ? "number" : def.type === "date" ? "date" : def.type === "time" ? "time" : def.type === "datetime" ? "datetime-local" : "text"}
            step={def.type === "number" ? "any" : undefined}
            value={values[key] ?? ""}
            onChange={(e) => set(key, e.target.value)}
            className="min-h-[44px] sm:min-h-[40px] bg-white border-[#E2E8F0] text-[#0F294A]"
          />
        )}
      </div>
    );
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!saving) onOpenChange(next); }}>
      <DialogContent className="bg-white border-[#E2E8F0] text-[#0F294A] max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="text-[#0F294A]">{isEdit ? "Edit Request" : "New Request"}</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="space-y-1.5">
              <Label className="text-xs text-[#64748B]">
                Request Type <span className="text-rose-600">*</span>
              </Label>
              <Select value={type} onValueChange={switchType} disabled={isEdit}>
                <SelectTrigger className="min-h-[44px] sm:min-h-[40px] bg-white border-[#E2E8F0] text-[#0F294A]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {REQUEST_TYPES.map((t) => (
                    <SelectItem key={t} value={t}>{t}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs text-[#64748B]">Requester</Label>
              <p className="min-h-[44px] sm:min-h-[40px] flex items-center text-sm text-[#334155] bg-[#F8FAFC] border border-[#E2E8F0] rounded-md px-3 py-2 truncate">
                {requesterName || "—"}
              </p>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs text-[#64748B]">
              Owner <span className="text-rose-600">*</span>
            </Label>
            <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2 sm:gap-4">
              {(config.owner_teams || []).map((t) => (
                <label key={t} className="flex items-center gap-2 min-h-[38px] sm:min-h-0 text-sm text-[#334155] cursor-pointer">
                  <Checkbox
                    checked={(values.owners || []).includes(t)}
                    onCheckedChange={(c) => toggleOwner(t, c === true)}
                    disabled={qaForced && t === "QAQC"}
                  />
                  <span>{t}</span>
                </label>
              ))}
            </div>
            {qaForced && (
              <p className="text-[11px] text-[#64748B]">Always routed to QAQC.</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs text-[#64748B]">
              Evidence {evidenceRequired && <span className="text-rose-600">*</span>}
            </Label>
            {existingEvidence.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {existingEvidence.map((ef, i) => (
                  <span
                    key={i}
                    className="inline-flex items-center gap-1.5 text-xs bg-[#F8FAFC] border border-[#E2E8F0] rounded px-2.5 py-1 text-[#334155]"
                  >
                    <span className="truncate max-w-[180px]">{ef?.file_name || `Attachment ${i + 1}`}</span>
                    <button
                      type="button"
                      onClick={() => setExistingEvidence((prev) => prev.filter((_, idx) => idx !== i))}
                      className="text-rose-500 hover:text-rose-700 font-bold px-1"
                      title="Remove attachment"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}
            <EvidenceUploader files={evidenceFiles} onChange={setEvidenceFiles} />
            {evidenceRequired && <p className="text-[11px] text-[#64748B]">Photo required.</p>}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {visibleKeys.map(renderField)}
          </div>

          {error && <p className="text-xs text-rose-600">{error}</p>}
          <DialogFooter className="pt-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] border-[#E2E8F0] text-[#0F294A] hover:bg-[#F1F5F9]">
              Cancel
            </Button>
            <Button type="submit" disabled={saving} className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] bg-[#0F294A] hover:bg-[#193B68] text-white font-semibold">
              {saving ? (isEdit ? "Saving..." : "Submitting...") : (isEdit ? "Save Changes" : "Submit Request")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}