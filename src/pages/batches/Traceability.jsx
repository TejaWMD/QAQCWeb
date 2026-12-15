import React, { useEffect } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { AlertTriangle, ArrowLeft, CheckCircle2, FlaskConical, ShieldAlert, Warehouse } from "lucide-react";
import LabelPreview from "@/components/labels/LabelPreview";
import BatchDowntimeList from "@/components/labels/BatchDowntimeList";
import BatchLotLinks from "@/components/labels/BatchLotLinks";
import LotForwardTrace from "@/components/labels/LotForwardTrace";
import ReworkTraceList from "@/components/yieldloss/ReworkTraceList";
import useBatchTrace from "@/hooks/useBatchTrace";
import { fmtDay, layoutOfRecord } from "@/lib/labels";
import { fmtDateTime, fmtQty } from "@/lib/production";
import { panelClass, labelClass, subtleButton } from "@/components/planning/styles";
import { Button } from "@/components/ui/button";

// Opened by scanning a label QR code (batch) or from a lot chip (supplier lot).
export default function Traceability() {
  const [params] = useSearchParams();
  const batch = (params.get("batch") || "").trim();
  const lot = (params.get("lot") || "").trim();
  const { loading, error, record, order, downtimes, lots, packaging, holds = [], defects = [], positiveReleases = [], wmsStock = [], plDispatches = [], lotMatches, lotInfo } = useBatchTrace(batch, lot);

  const lotMissing = !!lot && !batch && lotMatches.length === 0 && lotInfo.receipts.length === 0 && lotInfo.movements.length === 0;
  const hasAnyBatchEvidence = !!record || holds.length > 0 || defects.length > 0 || positiveReleases.length > 0 || wmsStock.length > 0 || plDispatches.length > 0;
  const missing = lot ? lotMissing : !hasAnyBatchEvidence;

  useEffect(() => {
    if (loading || !missing) return undefined;
    const meta = document.createElement("meta");
    meta.name = "prerender-status-code";
    meta.content = "404";
    document.head.appendChild(meta);
    return () => { document.head.removeChild(meta); };
  }, [loading, missing]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F6F8FC] flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-[#E2E8F0] border-t-[#0F294A] rounded-full animate-spin" />
      </div>
    );
  }

  const facts = record ? [
    ["Product code", record.product_code || "—"],
    ["Production date", fmtDay(record.production_date)],
    ["Expiry date", fmtDay(record.expiry_date)],
    ["Quantity", `${fmtQty(record.quantity_cartons)} cartons`],
    ["Machine", record.machine || "—"],
    ["Production order", record.order_number || order?.order_number || "—"],
    ["Created by", `${record.created_by_name || "—"} · ${fmtDateTime(record.created_date)}`],
  ] : [];

  return (
    <div className="min-h-screen bg-[#F6F8FC] p-4 sm:p-6 space-y-4 sm:space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[#0F294A] text-lg sm:text-xl font-semibold">{lot && !batch ? "Lot Traceability" : "Batch Traceability"}</h2>
          <p className="text-[#64748B] text-xs sm:text-sm mt-0.5 break-all">
            {lot && !batch ? "Lot:" : "Batch:"} <span className="text-[#1D4ED8] font-semibold">{batch || lot || "—"}</span>
          </p>
        </div>
        <Button asChild variant="outline" className={`${subtleButton} w-full sm:w-auto min-h-[40px]`}>
          <Link to="/create-batch?tab=records"><ArrowLeft className="w-4 h-4 mr-1.5" /> Batch Records</Link>
        </Button>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
          <span>Partial trace error: {error}. Results may be incomplete.</span>
        </div>
      )}

      {missing ? (
        <div className={`${panelClass} p-5 max-w-xl`}>
          <div className="flex items-center gap-2 mb-1.5">
            <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0" />
            <h3 className="text-[#0F294A] font-semibold">{lot ? "Lot not found" : "Batch not found"}</h3>
          </div>
          <p className="text-sm text-[#64748B] break-words">
            {batch || lot
              ? `No records match "${batch || lot}".`
              : "No batch or lot specified."}
          </p>
        </div>
      ) : lot && !batch ? (
        <LotForwardTrace lot={lot} matches={lotMatches} lotInfo={lotInfo} />
      ) : (
        <>
          {record ? (
          <div className="grid grid-cols-1 xl:grid-cols-[1.3fr_0.7fr] gap-4 items-start">
            <div className="space-y-4 min-w-0">
              <div className={`${panelClass} p-4 sm:p-5 space-y-4`}>
                <div className="min-w-0">
                  <h3 className="text-[#0F294A] text-base font-semibold break-words">{record.product_name}</h3>
                  <p className="text-xs text-[#64748B] font-mono break-all">Batch {record.batch_number}</p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {facts.map(([label, value]) => (
                    <div key={label} className="min-w-0">
                      <p className={labelClass}>{label}</p>
                      <p className="text-sm text-[#0F294A] mt-0.5 break-words">{value}</p>
                    </div>
                  ))}
                </div>

                {record.expiry_overridden && (
                  <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5">
                    <p className="text-xs text-amber-700 font-semibold flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> Expiry overridden by {record.expiry_override_by || "Admin"}
                    </p>
                    <p className="text-xs text-[#64748B] mt-0.5 break-words">{record.expiry_override_reason || "No reason recorded."}</p>
                  </div>
                )}

                {order && (
                  <div className="border-t border-[#E2E8F0] pt-3">
                    <p className={`${labelClass} mb-1`}>Production Order</p>
                    <p className="text-sm text-[#0F294A] font-medium">{order.order_number} · {order.status}</p>
                    <p className="text-xs text-[#64748B] mt-0.5">
                      {order.machine || "—"} · planned {fmtDateTime(order.planned_start)}
                      {order.actual_start ? ` · actual ${fmtDateTime(order.actual_start)}` : ""}
                    </p>
                    <p className="text-xs text-[#64748B] mt-1">
                      Produced <span className="text-emerald-700 font-semibold">{fmtQty(order.produced_cartons)}</span> / {fmtQty(order.quantity_cartons)} cartons
                      {" · "}{(order.recorded_batches || []).length} batch{(order.recorded_batches || []).length === 1 ? "" : "es"}
                    </p>
                  </div>
                )}

                <div className="border-t border-[#E2E8F0] pt-3">
                  <p className={`${labelClass} mb-1 flex items-center gap-1`}><FlaskConical className="w-3 h-3" /> Reprint history</p>
                  {(record.reprints || []).length === 0 ? (
                    <p className="text-xs text-[#64748B]">Printed once ({record.print_count || 0} label(s)).</p>
                  ) : (
                    <ul className="space-y-1">
                      {record.reprints.map((entry, index) => (
                        <li key={index} className="text-xs text-[#64748B]">
                          {entry.user_name || "—"} · {fmtDateTime(entry.date)} · {entry.copies || 1} label(s)
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              <BatchDowntimeList events={downtimes} />
            </div>

            <div className={`${panelClass} p-4 sm:p-5 space-y-2.5 min-w-0`}>
              <p className="text-[10px] uppercase tracking-widest text-[#64748B] font-semibold">Printed Label</p>
              <div className="max-w-full overflow-x-auto pb-1">
                <div className="inline-block shadow-lg">
                  <LabelPreview
                    layout={layoutOfRecord(record)}
                    data={{
                      productName: record.product_name,
                      cartonDescription: record.carton_description || record.product_name,
                      productCode: record.product_code,
                      cartonBarcode: record.carton_barcode || "",
                      batchNumber: record.batch_number,
                      productionDate: record.production_date,
                      expiryDate: record.expiry_date,
                    }}
                  />
                </div>
              </div>
              <p className="text-[11px] text-[#64748B]">{record.label_layout_name || "Saved layout"}</p>
            </div>
          </div>
          ) : (
            <div className={`${panelClass} p-4 border-amber-200 bg-amber-50/40`}>
              <p className="text-sm font-semibold text-[#0F294A] break-all">Batch {batch} (no label record)</p>
              <p className="text-xs text-[#64748B] mt-0.5">Linked QA, warehouse, and dispatch records shown below.</p>
            </div>
          )}

          {positiveReleases.length > 0 && (
            <div className={`${panelClass} p-4 space-y-2.5`}>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <h3 className="text-sm font-semibold text-[#0F294A]">Positive Release ({positiveReleases.length})</h3>
              </div>
              {positiveReleases.map((pr, idx) => {
                const inControl = pr.parameter_control_status === "In Control" || pr.status === "Released";
                return (
                  <div key={pr.id || idx} className={`rounded-md border px-3 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2 ${inControl ? "border-emerald-200 bg-emerald-50/50" : "border-rose-200 bg-rose-50/50"}`}>
                    <div className="min-w-0 break-words">
                      <span className={`font-semibold ${inControl ? "text-emerald-700" : "text-rose-700"}`}>
                        {pr.parameter_control_status || pr.status || "Checked"}
                      </span>
                      {pr.datasheet_check_status && <span className="text-[#64748B]"> · Datasheet: {pr.datasheet_check_status}</span>}
                      {pr.remarks && <span className="text-[#0F294A]"> · {pr.remarks}</span>}
                    </div>
                    <span className="text-[#64748B] whitespace-nowrap">
                      {pr.released_by || pr.checked_by || "QA"}{(pr.released_at || pr.checked_at) ? ` · ${fmtDateTime(pr.released_at || pr.checked_at)}` : ""}
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          <BatchLotLinks lots={lots} packaging={packaging} />

          {/* QA Holds & Quality Defects */}
          {(holds.length > 0 || defects.length > 0) && (
            <div className={`${panelClass} p-4 space-y-3 border-rose-200 bg-rose-50/40`}>
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0" />
                <h3 className="text-sm font-semibold text-[#0F294A]">
                  QA Status ({holds.length} Hold{holds.length === 1 ? "" : "s"} · {defects.length} Defect{defects.length === 1 ? "" : "s"})
                </h3>
              </div>
              {holds.length > 0 && (
                <div className="space-y-1.5">
                  <p className={labelClass}>Product Holds</p>
                  {holds.map((h) => (
                    <div key={h.id} className="rounded-md border border-rose-200 bg-white px-3 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0 break-words">
                        <span className="font-semibold text-rose-700">{h.status || "Open"}</span>
                        {" · "}
                        <span className="text-[#0F294A]">{h.hold_reason || "No reason"}</span>
                        {h.hold_qty ? ` (${h.hold_qty} qty)` : ""}
                      </div>
                      <span className="text-[#64748B] whitespace-nowrap">By {h.held_by || h.owner || "QA"}</span>
                    </div>
                  ))}
                </div>
              )}
              {defects.length > 0 && (
                <div className="space-y-1.5">
                  <p className={labelClass}>Quality Defects</p>
                  {defects.map((d) => (
                    <div key={d.id} className="rounded-md border border-amber-200 bg-white px-3 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0 break-words">
                        <span className="font-semibold text-amber-700">{d.severity || "Minor"}</span>
                        {" · "}
                        <span className="text-[#0F294A]">{d.defect_type || "Defect"}</span>
                        {d.defect_qty ? ` (${d.defect_qty} pcs)` : ""}
                      </div>
                      <span className="text-[#64748B] whitespace-nowrap">{d.status || "Open"}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Finished Goods WMS Location & PL Dispatch */}
          {(wmsStock.length > 0 || plDispatches.length > 0) && (
            <div className={`${panelClass} p-4 space-y-3`}>
              <div className="flex items-center gap-2">
                <Warehouse className="w-4 h-4 text-[#1D4ED8] shrink-0" />
                <h3 className="text-sm font-semibold text-[#0F294A]">Warehouse &amp; Dispatch</h3>
              </div>
              {wmsStock.length > 0 && (
                <div className="space-y-1.5">
                  <p className={labelClass}>WMS Stock</p>
                  {wmsStock.map((w) => (
                    <div key={w.id} className="rounded-md border border-[#E2E8F0] bg-white px-3 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[#0F294A] font-medium min-w-0 break-words">
                        Rack {w.rack || "Waiting Area"} · {w.carton || 0} ctn + {w.loose_pcs || 0} loose ({w.quantity || 0} pcs)
                      </span>
                      <span className="text-[#64748B] uppercase whitespace-nowrap">{w.status || "received"}</span>
                    </div>
                  ))}
                </div>
              )}
              {plDispatches.length > 0 && (
                <div className="space-y-1.5">
                  <p className={labelClass}>Outbound Dispatches (PL)</p>
                  {plDispatches.map((p) => (
                    <div key={p.id} className="rounded-md border border-[#E2E8F0] bg-white px-3 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[#0F294A] font-medium min-w-0 break-words">
                        PL {p.pl_number || "—"} · {p.cartons || 0} ctn + {p.loose_pcs || 0} loose ({p.total_pcs || 0} pcs)
                      </span>
                      <span className="text-[#64748B] whitespace-nowrap">From {p.rack || "—"}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <ReworkTraceList batchNumber={record?.batch_number || batch} />
        </>
      )}
    </div>
  );
}