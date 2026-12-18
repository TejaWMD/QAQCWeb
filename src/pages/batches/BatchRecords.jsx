import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { useToast } from "@/components/ui/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from "@/components/ui/table";
import { Download, Eye, Pencil, Printer, Search, Trash2 } from "lucide-react";
import LabelPrintSheet from "@/components/labels/LabelPrintSheet";
import LockedLabelCard from "@/components/labels/LockedLabelCard";
import ReprintDialog from "@/components/labels/ReprintDialog";
import {
  LOCKED_PRINT_TEMPLATE,
  barcodeImageUrl,
  batchQrPayload,
  buildTemplatePageCanvas,
  fmtDay,
  layoutOfRecord,
  loadBatchRecords,
  logLabelAudit,
  qrImageUrl,
  sanitizeCartonBarcode,
} from "@/lib/labels";
import { loadProducts } from "@/lib/planning";
import { cleanBarcode } from "@/lib/productMaster";
import { removeBatchFromOrder, syncBatchOnOrder } from "@/lib/batchTrace";
import { fmtQty } from "@/lib/production";
import { actingUserName } from "@/lib/permissions";
import { downloadCsv, todayStr } from "@/lib/warehouse";
import { inputClass, subtleButton, panelClass } from "@/components/planning/styles";

function statusOfBatch(record) {
  const raw = String(record?.status || "").trim();
  if (raw && raw.toLowerCase() !== "active") {
    return raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase();
  }
  const exp = String(record?.expiry_date || "").slice(0, 10);
  if (exp && exp < todayStr()) return "Expired";
  return "Active";
}

export default function BatchRecords({ embedded = false, onChanged } = {}) {
  const { user } = useAuth();
  const { toast } = useToast();
  const [records, setRecords] = useState([]);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [term, setTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [reprintTarget, setReprintTarget] = useState(null);
  const [viewTarget, setViewTarget] = useState(null);
  const [editTarget, setEditTarget] = useState(null);
  const [editForm, setEditForm] = useState({ quantity_cartons: "", production_date: "", expiry_date: "", status: "Active" });
  const [busy, setBusy] = useState(false);
  const [job, setJob] = useState(null);
  const [printDraft, setPrintDraft] = useState(null);

  const reload = useCallback(async () => {
    try {
      const [rows, prods] = await Promise.all([loadBatchRecords(), loadProducts().catch(() => [])]);
      setRecords(rows);
      setProducts(Array.isArray(prods) ? prods : []);
    } catch (e) {
      toast({ title: "Could not load batch records", description: e?.message || "Please try again.", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  // Always resolve the real Carton Barcode (never fall back to batch_number).
  const cartonBarcodeForRecord = useCallback(
    (record) => {
      if (!record) return "";
      const direct = sanitizeCartonBarcode(record.carton_barcode, record.batch_number);
      if (direct) return direct;
      const prod =
        products.find((p) => p.id && p.id === record.product_id) ||
        products.find(
          (p) =>
            p.product_code &&
            record.product_code &&
            String(p.product_code).trim().toUpperCase() === String(record.product_code).trim().toUpperCase()
        );
      return cleanBarcode(prod?.carton_barcode || prod?.carton_skus?.[0]?.barcode || "");
    },
    [products]
  );

  useEffect(() => {
    reload();
  }, [reload]);

  const rows = useMemo(() => {
    const needle = term.trim().toLowerCase();
    return records.filter((r) => {
      const st = statusOfBatch(r);
      if (statusFilter !== "all" && st.toLowerCase() !== statusFilter.toLowerCase()) return false;
      if (!needle) return true;
      return [r.product_name, r.product_code, r.batch_number, r.machine, r.created_by_name, r.order_number].some((value) =>
        (value || "").toLowerCase().includes(needle)
      );
    });
  }, [records, term, statusFilter]);

  const exportCsv = () => {
    downloadCsv(
      `batch-records-${todayStr()}.csv`,
      [
        { label: "Product Name", value: (r) => r.product_name },
        { label: "Product Code", value: (r) => r.product_code },
        { label: "Batch Number", value: (r) => r.batch_number },
        { label: "Production Date", value: (r) => fmtDay(r.production_date) },
        { label: "Expiry Date", value: (r) => fmtDay(r.expiry_date) },
        { label: "Qty (Cartons)", value: (r) => r.quantity_cartons },
        { label: "Status", value: (r) => statusOfBatch(r) },
      ],
      rows
    );
  };

  const handleDelete = async (record) => {
    if (!window.confirm(`Delete batch record "${record.batch_number}" (${record.product_name})?`)) return;
    try {
      await base44.entities.BatchRecord.update(record.id, { deleted: true });
      await removeBatchFromOrder({ record }).catch((err) => {
        console.warn("Could not unlink batch from production order:", err);
        toast({
          title: "Order sync warning",
          description: err?.message || "Batch removed, but production order counts could not be updated.",
          variant: "destructive",
        });
      });
      await logLabelAudit({
        user,
        action: "Deleted",
        recordId: record.id,
        details: `Deleted batch ${record.batch_number} (${record.product_name})`,
      });
      setRecords((prev) => prev.filter((r) => r.id !== record.id));
      onChanged?.();
      toast({ title: "Batch deleted", description: `${record.batch_number} removed.` });
    } catch (e) {
      toast({ title: "Could not delete batch", description: e?.message || "Please try again.", variant: "destructive" });
    }
  };

  const openEdit = (record) => {
    setEditTarget(record);
    setEditForm({
      quantity_cartons: record.quantity_cartons ?? "",
      production_date: String(record.production_date || "").slice(0, 10),
      expiry_date: String(record.expiry_date || "").slice(0, 10),
      status: statusOfBatch(record),
    });
  };

  const handleSaveEdit = async () => {
    if (!editTarget) return;
    setBusy(true);
    try {
      const resolvedBarcode = cartonBarcodeForRecord(editTarget);
      const nextQr = batchQrPayload({
        cartonBarcode: resolvedBarcode,
        productName: editTarget.product_name || "",
        cartonDescription: editTarget.carton_description || editTarget.product_name || "",
        productCode: editTarget.product_code || "",
        batchNumber: editTarget.batch_number || "",
        expiryDate: editForm.expiry_date || "",
      });
      const patch = {
        quantity_cartons: Number(editForm.quantity_cartons) || 0,
        production_date: editForm.production_date,
        expiry_date: editForm.expiry_date,
        status: editForm.status,
        qr_payload: nextQr,
      };
      const updated = await base44.entities.BatchRecord.update(editTarget.id, patch);
      await syncBatchOnOrder({ record: editTarget, cartons: patch.quantity_cartons }).catch((err) => {
        console.warn("Could not sync updated batch quantity to production order:", err);
        toast({
          title: "Order sync warning",
          description: err?.message || "Batch saved, but production order progress could not be updated.",
          variant: "destructive",
        });
      });
      await logLabelAudit({
        user,
        action: "Updated",
        recordId: editTarget.id,
        details: `Updated batch ${editTarget.batch_number} (${editTarget.product_name})`,
      });
      setRecords((prev) => prev.map((r) => (r.id === editTarget.id ? { ...r, ...patch, ...(updated || {}) } : r)));
      onChanged?.();
      setEditTarget(null);
      toast({ title: "Batch updated", description: `${editTarget.batch_number} saved.` });
    } catch (e) {
      toast({ title: "Update failed", description: e?.message || "Please try again.", variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const reprint = async (copies) => {
    if (!reprintTarget) return;
    const resolvedBarcode = cartonBarcodeForRecord(reprintTarget);
    if (!resolvedBarcode) {
      toast({
        title: "Carton barcode required",
        description: "Set the Carton Barcode for this product in Product Master before printing labels.",
        variant: "destructive",
      });
      return;
    }
    setBusy(true);
    try {
      const entry = { user_name: actingUserName(user), user_id: user?.id || "", date: new Date().toISOString(), copies };
      const reprints = [...(reprintTarget.reprints || []), entry];
      const nextPrintCount = (Number(reprintTarget.print_count) || 0) + copies;
      const updatePatch = { reprints, print_count: nextPrintCount };
      if (sanitizeCartonBarcode(reprintTarget.carton_barcode, reprintTarget.batch_number) !== resolvedBarcode) {
        updatePatch.carton_barcode = resolvedBarcode;
      }
      await base44.entities.BatchRecord.update(reprintTarget.id, updatePatch);
      await logLabelAudit({
        user,
        action: "Reprinted",
        recordId: reprintTarget.id,
        details: `Batch ${reprintTarget.batch_number} reprinted for ${reprintTarget.product_name} · ${copies} label(s)`,
      });
      setRecords((list) =>
        list.map((r) => (r.id === reprintTarget.id ? { ...r, ...updatePatch } : r))
      );
      const layout = layoutOfRecord(reprintTarget);
      setPrintDraft({
        qrEcc: layout.qr_ecc || reprintTarget.qr_ecc || "M",
        copies,
        data: {
          productName: reprintTarget.product_name,
          cartonDescription: reprintTarget.carton_description || reprintTarget.product_name,
          productCode: reprintTarget.product_code,
          batchNumber: reprintTarget.batch_number,
          productionDate: reprintTarget.production_date,
          expiryDate: reprintTarget.expiry_date,
          cartonBarcode: resolvedBarcode,
          pcsPerCarton: reprintTarget.pcs_per_carton || 24,
        },
      });
      toast({ title: "Reprint logged", description: `${reprintTarget.batch_number} · ${copies} label(s)` });
      setReprintTarget(null);
    } catch (e) {
      toast({ title: "Could not reprint", description: e?.message || "Please try again.", variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!printDraft) return undefined;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const el = document.getElementById("reprint-label-card");
      if (!el || cancelled) return;
      const images = Array.from(el.querySelectorAll("img"));
      await Promise.race([
        Promise.all(
          images.map((img) =>
            img.complete && img.naturalWidth > 0
              ? Promise.resolve()
              : new Promise((resolve) => {
                  img.onload = resolve;
                  img.onerror = resolve;
                })
          )
        ),
        new Promise((resolve) => setTimeout(resolve, 3000)),
      ]);
      if (cancelled) return;
      try {
        const { default: html2canvas } = await import("html2canvas");
        const labelCanvas = await html2canvas(el, {
          scale: 4,
          backgroundColor: "#ffffff",
          useCORS: true,
          allowTaint: false,
        });
        if (cancelled) return;
        const pageCanvas = buildTemplatePageCanvas(labelCanvas, LOCKED_PRINT_TEMPLATE);
        const pageImageUrl = pageCanvas.toDataURL("image/png");
        const { pageW, pageH } = LOCKED_PRINT_TEMPLATE;
        setJob({
          pageImageUrl,
          pageWidthMm: pageW,
          pageHeightMm: pageH,
          copies: printDraft.copies,
        });
      } catch (err) {
        toast({
          title: "Could not prepare print sheet",
          description: err?.message || "Please try again.",
          variant: "destructive",
        });
      } finally {
        if (!cancelled) setPrintDraft(null);
      }
    }, 50);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [printDraft, toast]);

  return (
    <div className={embedded ? "space-y-4" : "min-h-screen bg-[#F6F8FC] p-4 sm:p-6 space-y-4 sm:space-y-5"}>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        {!embedded ? (
          <h2 className="text-[#0F294A] text-lg sm:text-xl font-bold">Batch Records</h2>
        ) : (
          <p className="text-xs text-[#64748B] font-medium">{rows.length} / {records.length} batches</p>
        )}
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setJob(null);
              const win = window.open("", "_blank", "width=1024,height=720");
              if (!win) {
                toast({ title: "Pop-up blocked", description: "Allow pop-ups to print Batch Records.", variant: "destructive" });
                return;
              }
              const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
              const trs = rows
                .map(
                  (r) =>
                    `<tr><td>${esc(r.batch_number)}</td><td>${esc(r.product_code)}</td><td>${esc(r.product_name)}</td><td>${esc(fmtDay(r.production_date))}</td><td>${esc(fmtDay(r.expiry_date))}</td><td>${esc(r.machine || "—")}</td><td>${esc(r.quantity_cartons || 0)}</td></tr>`
                )
                .join("");
              win.document.write(
                `<!doctype html><html><head><title>Batch Records</title><style>body{font-family:Arial,sans-serif;padding:20px;color:#0f294a}h2{margin:0 0 12px}table{width:100%;border-collapse:collapse;font-size:12px}th,td{border:1px solid #cbd5e1;padding:6px 8px;text-align:left}th{background:#f1f5f9}</style></head><body><h2>Batch Records (${rows.length})</h2><table><thead><tr><th>Batch</th><th>Code</th><th>Product</th><th>Production Date</th><th>Expiry Date</th><th>Machine</th><th>Cartons</th></tr></thead><tbody>${trs}</tbody></table></body></html>`
              );
              win.document.close();
              win.focus();
              win.print();
            }}
            className={`${subtleButton} flex-1 sm:flex-none min-h-[40px]`}
            disabled={rows.length === 0}
          >
            <Printer className="w-3.5 h-3.5 mr-1.5" /> Print
          </Button>
          <Button variant="outline" size="sm" onClick={exportCsv} className={`${subtleButton} flex-1 sm:flex-none min-h-[40px]`} disabled={rows.length === 0}>
            <Download className="w-3.5 h-3.5 mr-1.5" /> Export
          </Button>
        </div>
      </div>

      {/* Search & Status Filter Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            placeholder="Search product or batch..."
            className={`${inputClass} pl-9 h-10 bg-white w-full`}
          />
        </div>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-full sm:w-44 h-10 bg-white border-[#E2E8F0] text-[#0F294A]">
            <SelectValue placeholder="All Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Status</SelectItem>
            <SelectItem value="Active">Active</SelectItem>
            <SelectItem value="Expired">Expired</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {loading ? (
        <div className="flex justify-center py-12">
          <div className="w-8 h-8 border-4 border-[#E2E8F0] border-t-[#0F294A] rounded-full animate-spin" />
        </div>
      ) : (
        <div className={`${panelClass} overflow-hidden`}>
          <Table>
            <TableHeader>
              <TableRow className="text-xs text-[#64748B] border-b border-[#E2E8F0] bg-[#F8FAFC] hover:bg-transparent">
                <TableHead className="font-semibold text-[#64748B] min-w-[180px]">Product</TableHead>
                <TableHead className="font-semibold text-[#64748B]">Batch #</TableHead>
                <TableHead className="font-semibold text-[#64748B]">Prod Date</TableHead>
                <TableHead className="font-semibold text-[#64748B]">Expiry</TableHead>
                <TableHead className="font-semibold text-[#64748B] text-center">Cartons</TableHead>
                <TableHead className="font-semibold text-[#64748B] text-center">Status</TableHead>
                <TableHead className="font-semibold text-[#64748B] text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="divide-y divide-[#E2E8F0]">
              {rows.length === 0 ? (
                <TableRow className="border-[#E2E8F0]">
                  <TableCell colSpan={7} className="py-8 text-center text-[#64748B]">
                    {records.length === 0 ? "No batches recorded." : "No matching batches."}
                  </TableCell>
                </TableRow>
              ) : (
                rows.map((r) => {
                  const st = statusOfBatch(r);
                  const isActive = st === "Active";
                  return (
                    <TableRow key={r.id} className="border-[#E2E8F0] hover:bg-[#F8FAFC]">
                      <TableCell className="font-semibold text-[#0F294A] max-w-[240px]">
                        {r.product_name}
                      </TableCell>
                      <TableCell className="font-mono text-[#334155] whitespace-nowrap">
                        {r.batch_number}
                      </TableCell>
                      <TableCell className="text-[#475569] whitespace-nowrap">
                        {fmtDay(r.production_date)}
                      </TableCell>
                      <TableCell className="text-[#475569] whitespace-nowrap">
                        {fmtDay(r.expiry_date)}
                      </TableCell>
                      <TableCell className="text-center text-[#0F294A] font-medium whitespace-nowrap">
                        {fmtQty(r.quantity_cartons)}
                      </TableCell>
                      <TableCell className="text-center whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${
                            isActive
                              ? "bg-emerald-100 text-emerald-700"
                              : "bg-rose-100 text-rose-700"
                          }`}
                        >
                          {st}
                        </span>
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1 sm:gap-1.5">
                          <button
                            type="button"
                            onClick={() => setViewTarget(r)}
                            className="inline-flex items-center justify-center min-w-[38px] min-h-[38px] sm:min-w-[32px] sm:min-h-[32px] rounded-md text-[#334155] hover:text-[#1D4ED8] hover:bg-[#EBF3FF]"
                            title="View label"
                            aria-label="View label"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEdit(r)}
                            className="inline-flex items-center justify-center min-w-[38px] min-h-[38px] sm:min-w-[32px] sm:min-h-[32px] rounded-md text-[#334155] hover:text-[#1D4ED8] hover:bg-[#EBF3FF]"
                            title="Edit batch"
                            aria-label="Edit batch"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setReprintTarget(r)}
                            className="inline-flex items-center justify-center min-w-[38px] min-h-[38px] sm:min-w-[32px] sm:min-h-[32px] rounded-md text-[#334155] hover:text-[#1D4ED8] hover:bg-[#EBF3FF]"
                            title="Print label"
                            aria-label="Print label"
                          >
                            <Printer className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(r)}
                            className="inline-flex items-center justify-center min-w-[38px] min-h-[38px] sm:min-w-[32px] sm:min-h-[32px] rounded-md text-rose-500 hover:text-rose-700 hover:bg-rose-50"
                            title="Delete batch"
                            aria-label="Delete batch"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>
      )}

      {!embedded && (
        <p className="text-xs text-[#64748B]">
          {rows.length} of {records.length} batches
        </p>
      )}

      {/* View Batch Label Modal */}
      <Dialog open={!!viewTarget} onOpenChange={(o) => !o && setViewTarget(null)}>
        <DialogContent className="bg-white border-[#E2E8F0] text-[#0F294A] sm:max-w-md max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-[#0F294A]">Batch {viewTarget?.batch_number}</DialogTitle>
          </DialogHeader>
          {viewTarget && (() => {
            const viewCartonBarcode = cartonBarcodeForRecord(viewTarget);
            return (
            <div className="space-y-4">
              <div className="max-w-full overflow-x-auto">
                <div
                  data-logo-badge="true"
                  style={{ backgroundColor: "#ffffff", color: "#0f172a" }}
                  className="rounded-xl border border-slate-200 p-4 shadow-sm space-y-2"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-0.5 text-xs min-w-0">
                      <p className="font-bold text-sm break-words">{viewTarget.product_name}</p>
                      <p className="font-medium text-slate-600">{viewTarget.product_code}</p>
                      <p className="font-bold break-all">{viewTarget.batch_number}</p>
                      <p className="text-slate-600">Prod: {fmtDay(viewTarget.production_date)}</p>
                      <p className="text-slate-600">Exp: {fmtDay(viewTarget.expiry_date)}</p>
                      {viewTarget.quantity_cartons > 0 && (
                        <p className="text-slate-600">{fmtQty(viewTarget.quantity_cartons)} cartons</p>
                      )}
                    </div>
                    <img
                      src={qrImageUrl(
                        batchQrPayload({
                          productCode: viewTarget.product_code,
                          productName: viewTarget.product_name,
                          cartonDescription: viewTarget.carton_description || viewTarget.product_name,
                          batchNumber: viewTarget.batch_number,
                          expiryDate: viewTarget.expiry_date,
                          cartonBarcode: viewCartonBarcode,
                        }),
                        viewTarget.qr_ecc || "M"
                      )}
                      alt="QR"
                      className="w-20 h-20 shrink-0"
                    />
                  </div>
                  <div className="pt-1 text-center">
                    {viewCartonBarcode ? (
                      <>
                        <img
                          src={barcodeImageUrl(viewCartonBarcode)}
                          alt={`Carton Barcode ${viewCartonBarcode}`}
                          className="w-full h-10 object-contain"
                        />
                        <p className="text-[11px] font-mono break-all">{viewCartonBarcode}</p>
                      </>
                    ) : (
                      <p className="text-[11px] text-rose-600 font-medium">
                        Carton barcode not set in Product Master
                      </p>
                    )}
                  </div>
                </div>
              </div>
              <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3 text-xs pt-1">
                <Link
                  to={`/traceability?batch=${encodeURIComponent(viewTarget.batch_number)}`}
                  className="text-[#2563EB] hover:underline font-medium py-1.5 text-center sm:text-left"
                >
                  Open traceability →
                </Link>
                <Button
                  size="sm"
                  onClick={() => {
                    const target = viewTarget;
                    setViewTarget(null);
                    setReprintTarget(target);
                  }}
                  className="w-full sm:w-auto min-h-[42px] bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold"
                >
                  <Printer className="w-3.5 h-3.5 mr-1.5" /> Print Labels
                </Button>
              </div>
            </div>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* Edit Batch Modal */}
      <Dialog open={!!editTarget} onOpenChange={(o) => !o && setEditTarget(null)}>
        <DialogContent className="bg-white border-[#E2E8F0] text-[#0F294A] sm:max-w-md max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-[#0F294A]">Edit Batch {editTarget?.batch_number}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#64748B]">Qty (Cartons)</label>
              <Input
                type="number"
                min="0"
                value={editForm.quantity_cartons}
                onChange={(e) => setEditForm({ ...editForm, quantity_cartons: e.target.value })}
                className={`${inputClass} h-10`}
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-[#64748B]">Production Date</label>
                <Input
                  type="date"
                  value={editForm.production_date}
                  onChange={(e) => setEditForm({ ...editForm, production_date: e.target.value })}
                  className={`${inputClass} h-10`}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-[#64748B]">Expiry Date</label>
                <Input
                  type="date"
                  value={editForm.expiry_date}
                  onChange={(e) => setEditForm({ ...editForm, expiry_date: e.target.value })}
                  className={`${inputClass} h-10`}
                />
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#64748B]">Status</label>
              <Select value={editForm.status} onValueChange={(v) => setEditForm({ ...editForm, status: v })}>
                <SelectTrigger className="h-10 bg-white border-[#E2E8F0] text-[#0F294A]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Active">Active</SelectItem>
                  <SelectItem value="Expired">Expired</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter className="pt-2">
            <Button type="button" variant="outline" onClick={() => setEditTarget(null)} className="w-full sm:w-auto min-h-[42px] border-[#E2E8F0] text-[#0F294A] hover:bg-[#F1F5F9]">
              Cancel
            </Button>
            <Button type="button" onClick={handleSaveEdit} disabled={busy} className="w-full sm:w-auto min-h-[42px] bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold">
              {busy ? "Saving..." : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ReprintDialog
        open={!!reprintTarget}
        record={reprintTarget}
        busy={busy}
        onClose={() => setReprintTarget(null)}
        onConfirm={reprint}
      />

      {printDraft && (
        <div style={{ position: "fixed", left: "-10000px", top: 0 }} aria-hidden="true">
          <LockedLabelCard id="reprint-label-card" data={printDraft.data} qrEcc={printDraft.qrEcc} />
        </div>
      )}

      <LabelPrintSheet job={job} onDone={() => setJob(null)} />
    </div>
  );
}
