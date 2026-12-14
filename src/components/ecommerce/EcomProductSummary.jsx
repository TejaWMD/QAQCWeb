import React from 'react';
import { AlertTriangle, Package } from 'lucide-react';
import { formatDisplayDate } from '@/lib/ecomQrParser';

function Row({ label, value, mono }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-slate-400">{label}</p>
      <p className={`font-medium text-sm text-slate-100 mt-0.5 ${mono ? 'font-mono text-xs break-all' : 'break-words'}`}>
        {value || '—'}
      </p>
    </div>
  );
}

export default function EcomProductSummary({ product, warnings = [], suggestion, onUseSuggestion }) {
  if (!product) return null;
  const otherWarnings = warnings.filter((warning) => !/derived from batch/i.test(warning));

  return (
    <div className="bg-[#111827] border border-[#1e293b] rounded-2xl p-4 sm:p-5 space-y-4">
      <div className="flex items-center gap-3 pb-3 border-b border-[#1e293b]">
        <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center flex-shrink-0">
          <Package className="w-5 h-5 text-cyan-400" />
        </div>
        <div className="min-w-0">
          <p className="text-xs text-slate-400">Product</p>
          <p className="font-bold text-white leading-snug break-words">{product.item_name}</p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4">
        <Row label="Batch Number" value={product.batch_number} mono />
        <Row label="SKU" value={product.sku} mono />
        <Row
          label="Manufactured"
          value={product.manufacturing_date ? formatDisplayDate(product.manufacturing_date) : '—'}
        />
        <Row
          label="Expiry"
          value={product.expiry_date ? formatDisplayDate(product.expiry_date) : '—'}
        />
        <Row label="GTIN" value={product.gtin} mono />
      </div>

      <div>
        <p className="text-xs text-slate-400">Description</p>
        <p className="text-sm text-slate-200 break-words mt-0.5">{product.description || '—'}</p>
      </div>

      {suggestion && !product.manufacturing_date && (
        <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5">
          <p className="text-xs font-semibold text-amber-300">Manufactured date missing</p>
          <p className="text-xs text-amber-200/90 mt-0.5">
            Derived from batch: {formatDisplayDate(suggestion)}
          </p>
          <button
            type="button"
            onClick={onUseSuggestion}
            className="mt-2.5 min-h-[40px] px-3.5 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold active:scale-[0.98] transition"
          >
            Use {formatDisplayDate(suggestion)}
          </button>
        </div>
      )}

      {otherWarnings.length > 0 && (
        <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 space-y-1">
          {otherWarnings.map((warning) => (
            <p key={warning} className="text-xs text-amber-300 flex items-start gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
              <span>{warning}</span>
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
