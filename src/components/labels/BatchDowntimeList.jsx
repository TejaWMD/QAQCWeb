import React from "react";
import { Link } from "react-router-dom";
import { Clock } from "lucide-react";
import { fmtDay } from "@/lib/labels";
import { fmtDuration } from "@/lib/production";
import { panelClass, labelClass } from "@/components/planning/styles";

// Downtime events logged on this machine while the batch was running.
export default function BatchDowntimeList({ events = [] }) {
  return (
    <div className={`${panelClass} p-4`}>
      <p className={`${labelClass} flex items-center gap-1.5 mb-2`}>
        <Clock className="w-3.5 h-3.5 shrink-0" /> Machine downtime
      </p>
      {events.length === 0 ? (
        <p className="text-xs text-[#64748B]">No downtime logged during this batch.</p>
      ) : (
        <ul className="space-y-2">
          {events.map((event) => (
            <li key={event.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs border-b border-[#E2E8F0] last:border-0 pb-2 last:pb-0">
              <span className="text-[#0F294A] font-semibold whitespace-nowrap">
                {event.start_time || "—"}–{event.end_time || "open"}
              </span>
              <span className="text-[#64748B] whitespace-nowrap">{fmtDay(event.shift_date)}</span>
              <span className="text-amber-700 whitespace-nowrap">{event.category || "Downtime"}</span>
              {event.duration_min ? <span className="text-[#64748B] whitespace-nowrap">{fmtDuration(event.duration_min)}</span> : null}
              <span className="text-[#64748B] basis-full sm:basis-auto sm:flex-1 min-w-0 break-words sm:truncate">{event.reason || "—"}</span>
              <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap ${
                event.status === "Resolved"
                  ? "text-emerald-700 border-emerald-300 bg-emerald-50"
                  : "text-rose-600 border-rose-300 bg-rose-600/10"
              }`}>
                {event.status || "Open"}
              </span>
            </li>
          ))}
        </ul>
      )}
      {events.length > 0 && (
        <Link to="/downtime" className="inline-flex items-center mt-2 py-1 text-xs text-[#1D4ED8] hover:underline">
          Open Requests &amp; Stoppages
        </Link>
      )}
    </div>
  );
}