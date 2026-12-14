import React from 'react';
import { ChevronDown, ChevronUp, Trash2 } from 'lucide-react';
import { formatDateTime } from '@/lib/ecomTimezone';
import EcomHighlightText from './EcomHighlightText';

export function PlatformBadge({ platform }) {
  if (!platform) return <span className="text-slate-500">—</span>;
  const upper = String(platform).toUpperCase();
  const cls =
    upper === 'SHOPEE'
      ? 'bg-orange-500/15 text-orange-300 border border-orange-500/30'
      : upper === 'TIKTOK'
        ? 'bg-fuchsia-500/15 text-fuchsia-300 border border-fuchsia-500/30'
        : 'bg-purple-500/15 text-purple-300 border border-purple-500/30';
  return (
    <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${cls}`}>
      {upper}
    </span>
  );
}

export function OrderStatusBadge({ status }) {
  const isPacked = status === 'packed';
  return (
    <span
      className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium capitalize ${
        isPacked
          ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
          : 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
      }`}
    >
      {status}
    </span>
  );
}

export default function EcomRecordsTable({
  orders,
  items,
  expandedOrder,
  onToggle,
  canDelete,
  deletingId,
  onDelete,
  orderCodeQuery,
  batchNumberQuery,
}) {
  if (orders.length === 0) return null;

  return (
    <div className="hidden lg:block overflow-x-auto rounded-xl border border-[#1e293b] bg-[#111827]">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-[#1e293b] bg-[#0e131d] text-slate-400 text-xs uppercase tracking-wider">
            <th className="text-left font-semibold px-4 py-3 whitespace-nowrap">Order Code</th>
            <th className="text-left font-semibold px-4 py-3 whitespace-nowrap">Status</th>
            <th className="text-left font-semibold px-4 py-3 whitespace-nowrap">Platform</th>
            <th className="text-left font-semibold px-4 py-3 whitespace-nowrap">Created Date</th>
            <th className="text-left font-semibold px-4 py-3 whitespace-nowrap">Runner</th>
            <th className="text-left font-semibold px-4 py-3 whitespace-nowrap">Packer</th>
            <th className="text-center font-semibold px-4 py-3 whitespace-nowrap">Items</th>
            <th className="text-center font-semibold px-4 py-3 whitespace-nowrap" />
          </tr>
        </thead>
        <tbody>
          {orders.map((order) => {
            const orderItems = items[order.id] || [];
            const isExpanded = expandedOrder === order.id;
            return (
              <React.Fragment key={order.id}>
                <tr
                  onClick={() => onToggle(isExpanded ? null : order.id)}
                  className={`border-b border-[#1e293b] cursor-pointer hover:bg-white/[0.03] transition ${
                    isExpanded ? 'bg-white/[0.04]' : ''
                  }`}
                >
                  <td className="px-4 py-3 font-medium text-white whitespace-nowrap font-mono text-xs">
                    <EcomHighlightText text={order.order_code} query={orderCodeQuery} />
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <OrderStatusBadge status={order.status} />
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <PlatformBadge platform={order.platform} />
                  </td>
                  <td className="px-4 py-3 text-slate-400 whitespace-nowrap text-xs">
                    {formatDateTime(order.created_at)}
                  </td>
                  <td className="px-4 py-3 text-slate-300 whitespace-nowrap">
                    {order.runner_name || '—'}
                  </td>
                  <td className="px-4 py-3 text-slate-300 whitespace-nowrap">
                    {order.packer_name || 'Unassigned'}
                  </td>
                  <td className="px-4 py-3 text-center text-slate-200 whitespace-nowrap tabular-nums">
                    {orderItems.length}
                  </td>
                  <td className="px-4 py-3 text-center whitespace-nowrap">
                    {isExpanded ? (
                      <ChevronUp className="w-4 h-4 text-slate-400 mx-auto" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-slate-400 mx-auto" />
                    )}
                  </td>
                </tr>
                {isExpanded && (
                  <tr className="bg-[#0b101b]">
                    <td colSpan={8} className="px-4 py-3 border-b border-[#1e293b]">
                      {orderItems.length === 0 ? (
                        <p className="text-xs text-slate-400 text-center py-2">No items</p>
                      ) : (
                        <table className="w-full text-xs">
                          <thead>
                            <tr className="border-b border-[#1e293b] text-slate-400">
                              <th className="text-left font-medium px-3 py-2 whitespace-nowrap">Item Name</th>
                              <th className="text-left font-medium px-3 py-2 whitespace-nowrap">Batch Number</th>
                              <th className="text-left font-medium px-3 py-2 whitespace-nowrap">Expiry Date</th>
                              <th className="text-right font-medium px-3 py-2 whitespace-nowrap">Qty</th>
                            </tr>
                          </thead>
                          <tbody>
                            {orderItems.map((item) => (
                              <tr key={item.id} className="border-b border-[#1e293b]/60">
                                <td className="px-3 py-2 font-medium text-slate-100">{item.item_name}</td>
                                <td className="px-3 py-2 text-slate-300 font-mono whitespace-nowrap">
                                  <EcomHighlightText
                                    text={item.batch_number || '—'}
                                    query={batchNumberQuery}
                                  />
                                </td>
                                <td className="px-3 py-2 text-slate-400 whitespace-nowrap">{item.expiry_date || '—'}</td>
                                <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">
                                  <span className="px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-300 font-semibold">
                                    ×{item.quantity}
                                  </span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDelete(order.id);
                          }}
                          disabled={deletingId === order.id}
                          className="mt-3 py-1.5 px-3.5 rounded-lg bg-rose-500/15 text-rose-300 border border-rose-500/30 text-xs font-medium hover:bg-rose-500/25 transition flex items-center gap-1.5 disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          {deletingId === order.id ? 'Deleting...' : 'Delete Order'}
                        </button>
                      )}
                    </td>
                  </tr>
                )}
              </React.Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
