import React from "react";

const STYLES = {
  Open: "bg-[#bfbcb4]/35 text-[#51426e] border border-[#bfbcb4]",
  Pending: "bg-[#efd5b6] text-[#51426e] border border-[#aa907a]/50",
  Submitted: "bg-[#f9ca76]/35 text-[#8a5514] border border-[#fab247]/50",
  "In Progress": "bg-[#fab247]/25 text-[#8a5514] border border-[#fab247]/55",
  "Under Review": "bg-[#cdb550]/25 text-[#6b5b15] border border-[#cdb550]/55",
  "Awaiting Approval": "bg-[#51426e]/15 text-[#51426e] border border-[#51426e]/35",
  "To Be Discussed": "bg-[#f5b26e]/35 text-[#9a4d19] border border-[#c48044]/50",
  "Pending Verification": "bg-[#f9ca76]/40 text-[#8a5514] border border-[#fab247]/55",
  "Returned for more info": "bg-[#f5b26e]/35 text-[#9a4d19] border border-[#c48044]/50",
  Completed: "bg-[#8eba4e]/20 text-[#4f7320] border border-[#8eba4e]/50",
  Released: "bg-[#8eba4e]/20 text-[#4f7320] border border-[#8eba4e]/50",
  Overdue: "bg-[#ec532f]/15 text-[#c93b1a] border border-[#ec532f]/40",
  Rejected: "bg-[#ec532f]/15 text-[#c93b1a] border border-[#ec532f]/40",
  Verified: "bg-[#8eba4e]/25 text-[#4a6b1e] border border-[#8eba4e]/55",
  Approved: "bg-[#8eba4e]/25 text-[#4a6b1e] border border-[#8eba4e]/55",
  Resolved: "bg-[#8eba4e]/25 text-[#4a6b1e] border border-[#8eba4e]/55",
  Active: "bg-[#8eba4e]/20 text-[#4f7320] border border-[#8eba4e]/50",
};

// Color-coded pill for the standard record statuses.
export default function StatusBadge({ status }) {
  if (!status) return <span className="text-sm text-[#756256]">—</span>;
  const cls = STYLES[status] || "bg-[#bfbcb4]/35 text-[#51426e]";
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap ${cls}`}>
      {status}
    </span>
  );
}
