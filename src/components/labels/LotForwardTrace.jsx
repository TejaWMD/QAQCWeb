import React from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, PackageSearch } from "lucide-react";
import { fmtDay } from "@/lib/labels";
import { fmtQty } from "@/lib/production";
import { panelClass, labelClass } from "@/components/planning/styles";

// Forward trace from a supplier lot: what was received under it and which
// finished batches used it.
export default function LotForwardTrace({ lot, matches = [], lotInfo = { receipts: [], movements: [] } }) {
  return (
    <div className="grid grid-cols-1 xl:grid-cols-[1fr_1.2fr] gap-4 items-start">
      <div className={`${panelClass} p-4 space-y-3.5 min-w-0`}>
        <div>
          <p className={labelClass}>Supplier lot</p>
          <p className="text-[#0F294A] text-base font-semibold break-all mt-0.5">{lot}</p>
        </div>

        <div>
          <p className={`${labelClass} mb-1`}>Goods received</p>
          {lotInfo.receipts.length === 0 ? (
            <p className="text-xs text-[#64748B]">No goods receipts for this lot.</p>
          ) : (
            <ul className="space-y-1.5">
              {lotInfo.receipts.map((r) => (
                <li key={r.id} className="text-xs text-[#64748B] break-words">
                  <span className="text-[#0F294A] font-medium">{r.product_description || r.item_code}</span> · {fmtQty(r.quantity)} {r.unit || ""}
                  <span className="block text-[11px] text-[#64748B]">
                    {r.supplier || "—"} · received {fmtDay(r.date_received)}
                    {r.expiry_date ? ` · exp ${fmtDay(r.expiry_date)}` : ""}{r.rack_location ? ` · ${r.rack_location}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div>
          <p className={`${labelClass} mb-1`}>Packaging issued</p>
          {lotInfo.movements.length === 0 ? (
            <p className="text-xs text-[#64748B]">No stock movements for this lot.</p>
          ) : (
            <ul className="space-y-1.5">
              {lotInfo.movements.map((m) => (
                <li key={m.id} className="text-xs text-[#64748B] break-words">
                  <span className="text-[#0F294A] font-medium">{m.item_name || m.item_code}</span> · {fmtQty(m.quantity)} {m.unit || ""}
                  <span className="block text-[11px] text-[#64748B]">
                    {m.type} · {m.production_order || m.production_line || "—"} · {fmtDay(m.movement_date)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className={`${panelClass} p-4 min-w-0`}>
        <p className={`${labelClass} flex items-center gap-1.5 mb-2`}>
          <PackageSearch className="w-3.5 h-3.5 shrink-0" /> Finished batches ({matches.length})
        </p>
        {matches.length === 0 ? (
          <p className="text-xs text-[#64748B]">No finished batches traced to this lot.</p>
        ) : (
          <ul className="space-y-2">
            {matches.map(({ record, via }) => (
              <li key={record.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs border-b border-[#E2E8F0] last:border-0 pb-2 last:pb-0">
                <Link to={`/traceability?batch=${encodeURIComponent(record.batch_number)}`} className="text-[#1D4ED8] font-semibold hover:underline inline-flex items-center gap-1 py-0.5 whitespace-nowrap">
                  {record.batch_number} <ArrowUpRight className="w-3 h-3" />
                </Link>
                <span className="text-[#0F294A] break-words">{record.product_name}</span>
                <span className="text-[#64748B] whitespace-nowrap">{fmtDay(record.production_date)}</span>
                <span className="text-[#64748B] whitespace-nowrap">{fmtQty(record.quantity_cartons)} ctns</span>
                <span className="text-[11px] text-[#64748B] basis-full sm:basis-auto sm:flex-1 min-w-0 break-words">{via}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}