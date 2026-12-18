import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { DragDropContext, Droppable, Draggable } from '@hello-pangea/dnd';
import { toast } from 'sonner';
import {
  Loader2,
  Package,
  Save,
  Plus,
  Trash2,
  AlertCircle,
  X,
  GripVertical,
  Pencil,
} from 'lucide-react';
import { ecommerceService } from '@/services/ecommerceService';
import { useAuth } from '@/lib/AuthContext';
import { logHistory } from '@/lib/historyLog';
import EcomPriceTable from './EcomPriceTable';

const arrayMove = (arr, from, to) => {
  const copy = arr.slice();
  const [moved] = copy.splice(from, 1);
  copy.splice(to, 0, moved);
  return copy;
};

const fmt = (v) => `RM ${(Number(v) || 0).toFixed(2)}`;

export default function EcomPriceEntryTab({ canViewCost }) {
  const { user } = useAuth();
  const [products, setProducts] = useState([]);
  const [scannedItemNames, setScannedItemNames] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [edits, setEdits] = useState({});
  const [saving, setSaving] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [newProduct, setNewProduct] = useState({
    item_name: '',
    shopee_price: '',
    tiktok_price: '',
    cost: '',
  });
  const [adding, setAdding] = useState(false);
  const [deletingId, setDeletingId] = useState(null);

  const loadProducts = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [list, names] = await Promise.all([
        ecommerceService.listProducts(),
        ecommerceService.listRecentItemNames(1000),
      ]);
      const sorted = list.slice().sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
      setProducts(sorted);
      setScannedItemNames(names);
    } catch (err) {
      setError(err?.message || 'Failed to load products.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  const normName = (v) => String(v || '').trim().toLowerCase();
  const allProductKeys = useMemo(
    () => new Set(products.map((p) => normName(p.item_name))),
    [products]
  );
  const unmatchedNames = useMemo(() => {
    const seenUnmatched = new Set();
    return scannedItemNames.filter((name) => {
      const key = normName(name);
      if (!key || allProductKeys.has(key) || seenUnmatched.has(key)) return false;
      seenUnmatched.add(key);
      return true;
    });
  }, [scannedItemNames, allProductKeys]);

  const getFieldValue = (product, field) => {
    const edit = edits[product.id];
    if (edit && edit[field] !== undefined) return edit[field];
    return (product[field] ?? '').toString();
  };

  const handleFieldChange = (productId, field, value) => {
    setEdits((prev) => ({
      ...prev,
      [productId]: { ...(prev[productId] || {}), [field]: value },
    }));
  };

  const nextSortOrder = () => (products.length ? (products[0].sort_order ?? 0) - 1 : 0);

  const addProduct = async () => {
    const cleanName = newProduct.item_name.trim();
    if (!cleanName) return;
    if (allProductKeys.has(normName(cleanName))) {
      toast.error(`"${cleanName}" is already in the price list.`);
      return;
    }
    setAdding(true);
    try {
      const created = await ecommerceService.createProduct({
        item_name: cleanName,
        shopee_price: parseFloat(newProduct.shopee_price) || 0,
        tiktok_price: parseFloat(newProduct.tiktok_price) || 0,
        cost: canViewCost ? parseFloat(newProduct.cost) || 0 : 0,
        sort_order: nextSortOrder(),
      });
      setProducts((prev) => [created, ...prev]);
      setNewProduct({ item_name: '', shopee_price: '', tiktok_price: '', cost: '' });
      setShowAdd(false);
      toast.success(`Added "${created.item_name}".`);
      logHistory({
        user,
        module: 'E-commerce Fulfillment',
        action: 'Created',
        entity: 'EcomProduct',
        recordId: created.id,
        details: `Added E-commerce product "${created.item_name}" (Shopee: ${fmt(created.shopee_price)}, TikTok: ${fmt(created.tiktok_price)}${canViewCost ? `, Cost: ${fmt(created.cost)}` : ''})`,
        newValue: created.item_name,
      });
    } catch (err) {
      toast.error(err?.message || 'Failed to add product.');
    } finally {
      setAdding(false);
    }
  };

  const quickAddFromItem = async (itemName) => {
    if (adding) return;
    const cleanName = String(itemName || '').trim();
    if (!cleanName || allProductKeys.has(normName(cleanName))) return;
    setAdding(true);
    try {
      const created = await ecommerceService.createProduct({
        item_name: cleanName,
        shopee_price: 0,
        tiktok_price: 0,
        cost: 0,
        sort_order: nextSortOrder(),
      });
      setProducts((prev) => [created, ...prev]);
      toast.success(`Added "${cleanName}" to price list.`);
      logHistory({
        user,
        module: 'E-commerce Fulfillment',
        action: 'Created',
        entity: 'EcomProduct',
        recordId: created.id,
        details: `Quick-added E-commerce product "${created.item_name}" to price list`,
        newValue: created.item_name,
      });
    } catch (err) {
      toast.error(err?.message || 'Failed to add product.');
    } finally {
      setAdding(false);
    }
  };

  const deleteProduct = async (productId) => {
    if (deletingId) return;
    if (!window.confirm('Delete this product from the E-commerce price list?')) return;
    const target = products.find((p) => p.id === productId);
    setDeletingId(productId);
    try {
      await ecommerceService.deleteProduct(productId);
      setProducts((prev) => prev.filter((p) => p.id !== productId));
      toast.success('Product deleted.');
      logHistory({
        user,
        module: 'E-commerce Fulfillment',
        action: 'Deleted',
        entity: 'EcomProduct',
        recordId: productId,
        details: `Deleted E-commerce product "${target?.item_name || productId}" from price list`,
        oldValue: target?.item_name || '',
      });
    } catch (err) {
      toast.error(err?.message || 'Failed to delete product.');
    } finally {
      setDeletingId(null);
    }
  };

  const handleReorder = async (reordered) => {
    const prevProducts = products;
    const updates = [];
    const newProducts = reordered.map((p, i) => {
      if (p.sort_order !== i) updates.push({ id: p.id, sort_order: i });
      return { ...p, sort_order: i };
    });
    setProducts(newProducts);
    if (updates.length) {
      try {
        await ecommerceService.bulkUpdateProducts(updates);
        logHistory({
          user,
          module: 'E-commerce Fulfillment',
          action: 'Updated',
          entity: 'EcomProduct',
          recordId: 'reorder',
          details: `Reordered ${updates.length} E-commerce price list row(s)`,
        });
      } catch (err) {
        setProducts(prevProducts);
        toast.error(err?.message || 'Failed to save new row order.');
      }
    }
  };

  const onCardsDragEnd = (result) => {
    if (!result.destination || result.source.index === result.destination.index) return;
    handleReorder(arrayMove(products, result.source.index, result.destination.index));
  };

  const saveAll = async () => {
    if (saving) return;
    const changedIds = Object.keys(edits);
    if (!changedIds.length) {
      setEditMode(false);
      return;
    }
    setSaving(true);
    try {
      const updates = changedIds
        .map((id) => {
          const p = products.find((x) => x.id === id);
          if (!p) return null;
          const draft = edits[id];
          const item_name =
            (draft.item_name !== undefined ? draft.item_name : p.item_name).trim() || p.item_name;
          const shopee_price =
            parseFloat(draft.shopee_price !== undefined ? draft.shopee_price : p.shopee_price) || 0;
          const tiktok_price =
            parseFloat(draft.tiktok_price !== undefined ? draft.tiktok_price : p.tiktok_price) || 0;
          const u = { id, item_name, shopee_price, tiktok_price };
          if (canViewCost && draft.cost !== undefined) u.cost = parseFloat(draft.cost) || 0;
          return u;
        })
        .filter(Boolean);

      await ecommerceService.bulkUpdateProducts(updates);
      const changeSummary = updates
        .map((u) => {
          const prev = products.find((x) => x.id === u.id);
          if (!prev) return null;
          const parts = [];
          if (u.item_name !== prev.item_name) parts.push(`Name: ${prev.item_name} -> ${u.item_name}`);
          if (u.shopee_price !== prev.shopee_price) parts.push(`Shopee: ${fmt(prev.shopee_price)} -> ${fmt(u.shopee_price)}`);
          if (u.tiktok_price !== prev.tiktok_price) parts.push(`TikTok: ${fmt(prev.tiktok_price)} -> ${fmt(u.tiktok_price)}`);
          if (u.cost !== undefined && u.cost !== prev.cost) parts.push(`Cost: ${fmt(prev.cost)} -> ${fmt(u.cost)}`);
          return parts.length ? `${u.item_name} (${parts.join(', ')})` : null;
        })
        .filter(Boolean);
      setProducts((prev) =>
        prev.map((p) => {
          const u = updates.find((x) => x.id === p.id);
          return u ? { ...p, ...u } : p;
        })
      );
      setEdits({});
      setEditMode(false);
      toast.success('Prices saved.');
      if (changeSummary.length) {
        logHistory({
          user,
          module: 'E-commerce Fulfillment',
          action: 'Updated',
          entity: 'EcomProduct',
          recordId: updates.length === 1 ? updates[0].id : 'bulk',
          details: `Updated E-commerce price list: ${changeSummary.join(' | ')}`,
          newValue: `${changeSummary.length} product(s) updated`,
        });
      }
    } catch (err) {
      toast.error(err?.message || 'Failed to save prices.');
    } finally {
      setSaving(false);
    }
  };

  const cancelEdit = () => {
    setEdits({});
    setEditMode(false);
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-[#111827] border border-[#1e293b] p-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-white">Price List</h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {editMode ? (
              <>
                <button
                  type="button"
                  onClick={cancelEdit}
                  className="flex-1 sm:flex-none min-h-[44px] sm:min-h-[36px] px-3.5 rounded-lg bg-[#131926] border border-[#1e293b] text-slate-300 hover:text-white text-xs font-medium flex items-center justify-center gap-1.5 transition"
                >
                  <X className="w-4 h-4" />
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={saveAll}
                  disabled={saving}
                  className="flex-1 sm:flex-none min-h-[44px] sm:min-h-[36px] px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium flex items-center justify-center gap-1.5 disabled:opacity-50 transition"
                >
                  <Save className="w-4 h-4" />
                  {saving ? 'Saving...' : 'Save'}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setShowAdd((v) => !v)}
                  className="flex-1 sm:flex-none min-h-[44px] sm:min-h-[36px] px-3.5 rounded-lg bg-[#131926] border border-[#1e293b] text-slate-200 hover:bg-[#1e2740] text-xs font-medium flex items-center justify-center gap-1.5 transition"
                >
                  {showAdd ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                  {showAdd ? 'Close' : 'Add Product'}
                </button>
                <button
                  type="button"
                  onClick={() => setEditMode(true)}
                  disabled={products.length === 0}
                  className="flex-1 sm:flex-none min-h-[44px] sm:min-h-[36px] px-4 rounded-lg bg-[#2563eb] hover:bg-[#1d4ed8] text-white text-xs font-medium flex items-center justify-center gap-1.5 disabled:opacity-50 transition"
                >
                  <Pencil className="w-4 h-4" />
                  Edit
                </button>
              </>
            )}
          </div>
        </div>

        {showAdd && !editMode && (
          <div className="mt-4 pt-4 border-t border-[#1e293b] space-y-3">
            <input
              type="text"
              value={newProduct.item_name}
              onChange={(e) => setNewProduct({ ...newProduct, item_name: e.target.value })}
              placeholder="Product name (exact QR item name)"
              className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 rounded-lg bg-[#0a0e17] border border-[#1e293b] text-slate-100 placeholder:text-slate-500 text-sm"
            />
            <div className={`grid ${canViewCost ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-2'} gap-3`}>
              <div>
                <label className="text-xs font-medium text-orange-400">SHOPEE (RM)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={newProduct.shopee_price}
                  onChange={(e) => setNewProduct({ ...newProduct, shopee_price: e.target.value })}
                  placeholder="0.00"
                  className="w-full min-h-[44px] sm:min-h-[40px] mt-1 px-3 py-2 rounded-lg bg-[#0a0e17] border border-[#1e293b] text-slate-100 text-sm text-right"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-300">TIKTOK (RM)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={newProduct.tiktok_price}
                  onChange={(e) => setNewProduct({ ...newProduct, tiktok_price: e.target.value })}
                  placeholder="0.00"
                  className="w-full min-h-[44px] sm:min-h-[40px] mt-1 px-3 py-2 rounded-lg bg-[#0a0e17] border border-[#1e293b] text-slate-100 text-sm text-right"
                />
              </div>
              {canViewCost && (
                <div>
                  <label className="text-xs font-medium text-amber-400">COST (RM)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={newProduct.cost}
                    onChange={(e) => setNewProduct({ ...newProduct, cost: e.target.value })}
                    placeholder="0.00"
                    className="w-full min-h-[44px] sm:min-h-[40px] mt-1 px-3 py-2 rounded-lg bg-[#0a0e17] border border-[#1e293b] text-slate-100 text-sm text-right"
                  />
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={addProduct}
              disabled={adding || !newProduct.item_name.trim()}
              className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] px-5 py-2 rounded-lg bg-[#2563eb] hover:bg-[#1d4ed8] text-white text-sm font-medium disabled:opacity-50 transition"
            >
              {adding ? 'Adding...' : 'Save Product'}
            </button>
          </div>
        )}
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
      ) : (
        <>
          {unmatchedNames.length > 0 && (
            <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-4">
              <div className="flex items-center gap-2 mb-2.5">
                <AlertCircle className="w-4 h-4 text-amber-400" />
                <p className="text-sm font-semibold text-amber-300">
                  {unmatchedNames.length} scanned product{unmatchedNames.length !== 1 ? 's' : ''}{' '}
                  without price
                </p>
              </div>
              <div className="space-y-2">
                {unmatchedNames.map((name) => (
                  <div key={name} className="flex items-center justify-between gap-2.5">
                    <span className="text-sm text-amber-100 break-words leading-tight flex-1 min-w-0">
                      {name}
                    </span>
                    <button
                      type="button"
                      onClick={() => quickAddFromItem(name)}
                      disabled={adding}
                      className="min-h-[36px] px-3 py-1.5 rounded-lg bg-cyan-500/15 border border-cyan-500/30 text-xs text-cyan-300 hover:bg-cyan-500/25 font-semibold disabled:opacity-50 flex-shrink-0 transition"
                    >
                      + Add
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <EcomPriceTable
            products={products}
            canViewCost={canViewCost}
            editMode={editMode}
            getFieldValue={getFieldValue}
            onFieldChange={handleFieldChange}
            onDelete={deleteProduct}
            deletingId={deletingId}
            onReorder={handleReorder}
          />

          <div className="lg:hidden">
            {products.length === 0 && unmatchedNames.length === 0 ? (
              <div className="rounded-xl bg-[#111827] border border-[#1e293b] text-center py-14 text-slate-400">
                <Package className="w-12 h-12 mx-auto mb-3 opacity-30" />
                <p className="text-sm">No products yet.</p>
              </div>
            ) : (
              <DragDropContext onDragEnd={onCardsDragEnd}>
                <Droppable droppableId="ecom-price-cards">
                  {(provided) => (
                    <div ref={provided.innerRef} {...provided.droppableProps} className="space-y-3">
                      {products.map((product, index) => (
                        <Draggable key={product.id} draggableId={product.id} index={index}>
                          {(dragProvided, snapshot) => (
                            <div
                              ref={dragProvided.innerRef}
                              {...dragProvided.draggableProps}
                              style={dragProvided.draggableProps.style}
                              className={`bg-[#111827] border border-[#1e293b] rounded-xl p-3.5 ${
                                snapshot.isDragging ? 'ring-2 ring-cyan-400 shadow-lg' : ''
                              }`}
                            >
                              <div className="flex items-start gap-2">
                                <button
                                  type="button"
                                  {...dragProvided.dragHandleProps}
                                  className="min-w-[36px] min-h-[36px] -ml-1 rounded-md text-slate-400 hover:bg-[#1e2740] cursor-grab active:cursor-grabbing touch-none flex items-center justify-center shrink-0"
                                  title="Drag to reorder"
                                  aria-label="Drag to reorder"
                                >
                                  <GripVertical className="w-4 h-4" />
                                </button>
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-start justify-between gap-2 mb-3">
                                    {editMode ? (
                                      <input
                                        type="text"
                                        value={getFieldValue(product, 'item_name')}
                                        onChange={(e) =>
                                          handleFieldChange(product.id, 'item_name', e.target.value)
                                        }
                                        placeholder="Product name"
                                        className="text-sm font-medium text-white flex-1 min-w-0 min-h-[44px] px-3 py-2 rounded-lg bg-[#0a0e17] border border-[#1e293b]"
                                      />
                                    ) : (
                                      <p className="text-sm font-medium text-white break-words leading-snug flex-1 pt-1.5">
                                        {product.item_name}
                                      </p>
                                    )}
                                    {!editMode && (
                                      <button
                                        type="button"
                                        disabled={deletingId === product.id}
                                        onClick={() => deleteProduct(product.id)}
                                        aria-label="Delete product"
                                        className="min-w-[40px] min-h-[40px] -mr-1.5 rounded-lg text-rose-400 hover:bg-rose-500/15 flex items-center justify-center flex-shrink-0 disabled:opacity-50"
                                      >
                                        <Trash2 className="w-4 h-4" />
                                      </button>
                                    )}
                                  </div>
                                  <div
                                    className={`grid ${
                                      editMode
                                        ? canViewCost
                                          ? 'grid-cols-1 sm:grid-cols-3'
                                          : 'grid-cols-2'
                                        : canViewCost
                                          ? 'grid-cols-3'
                                          : 'grid-cols-2'
                                    } gap-2.5`}
                                  >
                                    {[
                                      'shopee_price',
                                      'tiktok_price',
                                      ...(canViewCost ? ['cost'] : []),
                                    ].map((field) => {
                                      const label =
                                        field === 'shopee_price'
                                          ? 'SHOPEE'
                                          : field === 'tiktok_price'
                                            ? 'TIKTOK'
                                            : 'COST';
                                      const labelColor =
                                        field === 'shopee_price'
                                          ? 'text-orange-400'
                                          : field === 'cost'
                                            ? 'text-amber-400'
                                            : 'text-slate-300';
                                      return (
                                        <div key={field} className="min-w-0">
                                          <label className={`text-xs font-medium ${labelColor}`}>
                                            {label}
                                          </label>
                                          {editMode ? (
                                            <input
                                              type="number"
                                              step="0.01"
                                              min="0"
                                              value={getFieldValue(product, field)}
                                              onChange={(e) =>
                                                handleFieldChange(product.id, field, e.target.value)
                                              }
                                              placeholder="0.00"
                                              className="w-full min-h-[44px] mt-1 px-2.5 py-2 rounded-lg bg-[#0a0e17] border border-[#1e293b] text-slate-100 text-sm text-right"
                                            />
                                          ) : (
                                            <p className="text-sm font-semibold text-slate-100 mt-0.5 tabular-nums whitespace-nowrap">
                                              {fmt(product[field])}
                                            </p>
                                          )}
                                        </div>
                                      );
                                    })}
                                  </div>
                                </div>
                              </div>
                            </div>
                          )}
                        </Draggable>
                      ))}
                      {provided.placeholder}
                    </div>
                  )}
                </Droppable>
              </DragDropContext>
            )}
          </div>
        </>
      )}
    </div>
  );
}
