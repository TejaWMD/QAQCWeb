import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  Trash2,
  RotateCcw,
  Loader2,
  Package,
  ChevronDown,
  ChevronUp,
  AlertCircle,
} from 'lucide-react';
import { ecommerceService } from '@/services/ecommerceService';
import { base44 } from '@/api/base44Client';
import { formatDateTime } from '@/lib/ecomTimezone';
import { useAuth } from '@/lib/AuthContext';
import { logHistory } from '@/lib/historyLog';
import EcomPagination from './EcomPagination';
import { OrderStatusBadge, PlatformBadge } from './EcomRecordsTable';

const PAGE_SIZE = 100;

export default function EcomDeletedTab() {
  const { user } = useAuth();
  const [orders, setOrders] = useState([]);
  const [items, setItems] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [hasNext, setHasNext] = useState(false);
  const [expandedOrder, setExpandedOrder] = useState(null);
  const [actionId, setActionId] = useState(null);

  const loadPage = useCallback(async (p) => {
    setLoading(true);
    setError('');
    try {
      const res = await ecommerceService.queryDeletedOrdersPage(p, PAGE_SIZE);
      setOrders(res.orders);
      setItems(res.itemsByOrderId);
      setHasNext(res.hasNext);
    } catch (err) {
      setError(err?.message || 'Failed to load deleted orders.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPage(page);
  }, [page, loadPage]);

  useEffect(() => {
    let timer = null;
    const schedule = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => loadPage(page), 400);
    };
    const unsub = base44.entities.EcomOrder.subscribe(schedule);
    return () => {
      if (timer) clearTimeout(timer);
      unsub?.();
    };
  }, [page, loadPage]);

  const restore = async (orderId) => {
    const targetOrder = orders.find((o) => o.id === orderId);
    setActionId(orderId);
    try {
      await ecommerceService.restoreOrder(orderId);
      toast.success('Order restored.');
      logHistory({
        user,
        module: 'E-commerce Fulfillment',
        action: 'Restored',
        entity: 'EcomOrder',
        recordId: orderId,
        details: `Restored order ${targetOrder?.order_code || orderId} (${targetOrder?.platform || '—'}) from Recently Deleted`,
        oldValue: 'deleted',
        newValue: targetOrder?.status || 'building',
      });
      if (orders.length <= 1 && page > 1) {
        setPage((p) => Math.max(1, p - 1));
      } else {
        await loadPage(page);
      }
    } catch (err) {
      toast.error(err?.message || 'Failed to restore order.');
    } finally {
      setActionId(null);
    }
  };

  const permanentDelete = async (orderId) => {
    if (
      !window.confirm(
        'Permanently delete this order and all its items? This cannot be undone.'
      )
    ) {
      return;
    }
    const targetOrder = orders.find((o) => o.id === orderId);
    setActionId(orderId);
    try {
      await ecommerceService.permanentlyDeleteOrder(orderId);
      toast.success('Order permanently deleted.');
      logHistory({
        user,
        module: 'E-commerce Fulfillment',
        action: 'Deleted',
        entity: 'EcomOrder',
        recordId: orderId,
        details: `Permanently deleted order ${targetOrder?.order_code || orderId} (${targetOrder?.platform || '—'})`,
        oldValue: targetOrder?.order_code || orderId,
        newValue: '',
      });
      if (orders.length <= 1 && page > 1) {
        setPage((p) => Math.max(1, p - 1));
      } else {
        await loadPage(page);
      }
    } catch (err) {
      toast.error(err?.message || 'Failed to permanently delete order.');
    } finally {
      setActionId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-[#111827] border border-[#1e293b] px-4 py-3 flex items-center justify-between">
        <h3 className="text-sm font-semibold text-white">Recently Deleted</h3>
        <span className="text-xs text-slate-400">{orders.length} order{orders.length !== 1 ? 's' : ''}</span>
      </div>

      {error && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-4 flex items-center gap-2 text-sm text-rose-300">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="w-8 h-8 text-cyan-400 animate-spin" />
        </div>
      ) : orders.length === 0 ? (
        <div className="rounded-xl bg-[#111827] border border-[#1e293b] text-center py-16 text-slate-400">
          <Package className="w-12 h-12 mx-auto mb-3 opacity-30" />
          <p className="text-sm">No deleted orders</p>
        </div>
      ) : (
        <>
          <div className="hidden lg:block overflow-x-auto rounded-xl border border-[#1e293b] bg-[#111827]">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#1e293b] bg-[#0e131d] text-slate-400 text-xs uppercase tracking-wider">
                  <th className="text-left font-semibold px-4 py-3 whitespace-nowrap">Order Code</th>
                  <th className="text-left font-semibold px-4 py-3 whitespace-nowrap">Status</th>
                  <th className="text-left font-semibold px-4 py-3 whitespace-nowrap">Platform</th>
                  <th className="text-left font-semibold px-4 py-3 whitespace-nowrap">Deleted At</th>
                  <th className="text-left font-semibold px-4 py-3 whitespace-nowrap">Deleted By</th>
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
                        onClick={() => setExpandedOrder(isExpanded ? null : order.id)}
                        className={`border-b border-[#1e293b] cursor-pointer hover:bg-white/[0.03] transition ${
                          isExpanded ? 'bg-white/[0.04]' : ''
                        }`}
                      >
                        <td className="px-4 py-3 font-medium font-mono text-xs text-white whitespace-nowrap">
                          {order.order_code}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <OrderStatusBadge status={order.status} />
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <PlatformBadge platform={order.platform} />
                        </td>
                        <td className="px-4 py-3 text-slate-400 text-xs whitespace-nowrap">
                          {formatDateTime(order.deleted_at)}
                        </td>
                        <td className="px-4 py-3 text-slate-300 whitespace-nowrap">
                          {order.deleted_by_name || '—'}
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
                          <td colSpan={7} className="px-4 py-3 border-b border-[#1e293b]">
                            {orderItems.length === 0 ? (
                              <p className="text-xs text-slate-400 text-center py-2">
                                No items
                              </p>
                            ) : (
                              <table className="w-full text-xs mb-3">
                                <thead>
                                  <tr className="border-b border-[#1e293b] text-slate-400">
                                    <th className="text-left font-medium px-3 py-2 whitespace-nowrap">Item Name</th>
                                    <th className="text-left font-medium px-3 py-2 whitespace-nowrap">Batch Number</th>
                                    <th className="text-left font-medium px-3 py-2 whitespace-nowrap">Expiry Date</th>
                                    <th className="text-right font-medium px-3 py-2 whitespace-nowrap">Qty</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {orderItems.map((it) => (
                                    <tr key={it.id} className="border-b border-[#1e293b]/60">
                                      <td className="px-3 py-2 font-medium text-slate-100">
                                        {it.item_name}
                                      </td>
                                      <td className="px-3 py-2 text-slate-300 font-mono whitespace-nowrap">
                                        {it.batch_number || '—'}
                                      </td>
                                      <td className="px-3 py-2 text-slate-400 whitespace-nowrap">
                                        {it.expiry_date || '—'}
                                      </td>
                                      <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">
                                        <span className="px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-300 font-semibold">
                                          ×{it.quantity}
                                        </span>
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            )}
                            <div className="flex gap-2">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  restore(order.id);
                                }}
                                disabled={actionId === order.id}
                                className="py-1.5 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium transition flex items-center gap-1.5 disabled:opacity-50"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                {actionId === order.id ? 'Working...' : 'Restore'}
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  permanentDelete(order.id);
                                }}
                                disabled={actionId === order.id}
                                className="py-1.5 px-3.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium transition flex items-center gap-1.5 disabled:opacity-50"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                Delete Forever
                              </button>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="lg:hidden space-y-3">
            {orders.map((order) => {
              const orderItems = items[order.id] || [];
              const isExpanded = expandedOrder === order.id;
              return (
                <div
                  key={order.id}
                  className="bg-[#111827] border border-[#1e293b] rounded-xl overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => setExpandedOrder(isExpanded ? null : order.id)}
                    className="w-full p-4 flex items-start justify-between gap-3 text-left"
                  >
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="font-semibold font-mono text-sm text-white break-all">
                          {order.order_code}
                        </p>
                        <OrderStatusBadge status={order.status} />
                        <PlatformBadge platform={order.platform} />
                      </div>
                      <p className="text-xs text-slate-400 mt-1.5">
                        Deleted: {formatDateTime(order.deleted_at)}
                      </p>
                      {order.deleted_by_name && (
                        <p className="text-xs text-slate-400 mt-0.5">By: {order.deleted_by_name}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
                      <span className="text-xs text-slate-400 whitespace-nowrap">{orderItems.length} items</span>
                      {isExpanded ? (
                        <ChevronUp className="w-4 h-4 text-slate-400" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-slate-400" />
                      )}
                    </div>
                  </button>
                  {isExpanded && (
                    <div className="border-t border-[#1e293b] p-3.5 space-y-2.5 bg-[#0b101b]">
                      {orderItems.length === 0 ? (
                        <p className="text-xs text-slate-400 text-center py-2">No items</p>
                      ) : (
                        orderItems.map((it) => (
                          <div
                            key={it.id}
                            className="flex items-center gap-3 p-3 bg-[#111827] border border-[#1e293b] rounded-lg"
                          >
                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-medium text-white break-words leading-snug">
                                {it.item_name}
                              </p>
                              {it.batch_number && (
                                <span className="text-xs text-slate-400 font-mono">
                                  Batch: {it.batch_number}
                                </span>
                              )}
                            </div>
                            <span className="px-2.5 py-1 rounded bg-cyan-500/15 text-cyan-300 font-semibold text-sm shrink-0 tabular-nums">
                              ×{it.quantity}
                            </span>
                          </div>
                        ))
                      )}
                      <div className="flex gap-2.5 pt-1">
                        <button
                          type="button"
                          onClick={() => restore(order.id)}
                          disabled={actionId === order.id}
                          className="flex-1 min-h-[44px] py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium flex items-center justify-center gap-1.5 disabled:opacity-50"
                        >
                          <RotateCcw className="w-4 h-4" />
                          {actionId === order.id ? '...' : 'Restore'}
                        </button>
                        <button
                          type="button"
                          onClick={() => permanentDelete(order.id)}
                          disabled={actionId === order.id}
                          className="flex-1 min-h-[44px] py-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-sm font-medium flex items-center justify-center gap-1.5 disabled:opacity-50"
                        >
                          <Trash2 className="w-4 h-4" />
                          Delete
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}

      {!loading && (orders.length > 0 || page > 1 || hasNext) && (
        <EcomPagination
          page={page}
          hasNext={hasNext}
          hasPrev={page > 1}
          loading={loading}
          onPageChange={setPage}
        />
      )}
    </div>
  );
}
