import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export default function EcomPagination({ page, hasNext, hasPrev, onPageChange, loading }) {
  return (
    <div className="flex items-center justify-between gap-2 py-3 px-1">
      <span className="text-xs text-slate-400">Page {page}</span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => onPageChange(page - 1)}
          disabled={!hasPrev || loading}
          className="min-h-[44px] sm:min-h-[38px] px-3.5 py-2 rounded-lg bg-[#111827] border border-[#1e293b] text-slate-200 text-sm font-medium disabled:opacity-40 hover:bg-[#1e2740] transition flex items-center gap-1"
        >
          <ChevronLeft className="w-4 h-4" /> Prev
        </button>
        <span className="text-sm font-semibold text-white px-2 min-w-[2ch] text-center tabular-nums">{page}</span>
        <button
          type="button"
          onClick={() => onPageChange(page + 1)}
          disabled={!hasNext || loading}
          className="min-h-[44px] sm:min-h-[38px] px-3.5 py-2 rounded-lg bg-[#111827] border border-[#1e293b] text-slate-200 text-sm font-medium disabled:opacity-40 hover:bg-[#1e2740] transition flex items-center gap-1"
        >
          Next <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
