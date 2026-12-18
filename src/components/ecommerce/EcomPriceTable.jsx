import React from 'react';
import { DragDropContext, Droppable, Draggable } from '@hello-pangea/dnd';
import { Trash2, GripVertical } from 'lucide-react';

const arrayMove = (arr, from, to) => {
  const copy = arr.slice();
  const [moved] = copy.splice(from, 1);
  copy.splice(to, 0, moved);
  return copy;
};

const fmt = (v) => (Number(v) || 0).toFixed(2);

export default function EcomPriceTable({
  products,
  canViewCost,
  editMode,
  getFieldValue,
  onFieldChange,
  onDelete,
  deletingId = null,
  onReorder,
}) {
  const onDragEnd = (result) => {
    if (!result.destination || result.source.index === result.destination.index) return;
    onReorder(arrayMove(products, result.source.index, result.destination.index));
  };

  const fields = ['shopee_price', 'tiktok_price', ...(canViewCost ? ['cost'] : [])];
  const headerLabel = (f) =>
    f === 'shopee_price' ? 'Shopee (RM)' : f === 'tiktok_price' ? 'TikTok (RM)' : 'Cost (RM)';
  const headerColor = (f) =>
    f === 'shopee_price' ? 'text-orange-400' : f === 'cost' ? 'text-amber-400' : 'text-slate-300';

  return (
    <div className="hidden lg:block rounded-xl border border-[#1e293b] bg-[#111827] overflow-hidden">
      <div className="wmg-table-scroll max-h-[min(62vh,540px)] overflow-auto">
        <DragDropContext onDragEnd={onDragEnd}>
          <Droppable droppableId="ecom-price-table">
            {(provided) => (
              <table className="w-full text-sm border-collapse">
                <thead className="sticky top-0 z-10">
                  <tr className="bg-[#0e131d] text-xs font-semibold text-slate-400 uppercase">
                    <th className="text-center py-2.5 px-2 w-12 border-b border-r border-[#1e293b] whitespace-nowrap">#</th>
                    <th className="text-left py-2.5 px-3 border-b border-r border-[#1e293b] whitespace-nowrap">Product</th>
                    {fields.map((f) => (
                      <th
                        key={f}
                        className={`text-center py-2.5 px-3 border-b border-r border-[#1e293b] whitespace-nowrap ${headerColor(f)}`}
                      >
                        {headerLabel(f)}
                      </th>
                    ))}
                    <th className="w-10 px-1 border-b border-r border-[#1e293b]" />
                    <th className="w-14 px-2 border-b border-[#1e293b]" />
                  </tr>
                </thead>
                <tbody ref={provided.innerRef} {...provided.droppableProps}>
                  {products.map((product, index) => (
                    <Draggable key={product.id} draggableId={product.id} index={index}>
                      {(dragProvided, snapshot) => (
                        <tr
                          ref={dragProvided.innerRef}
                          {...dragProvided.draggableProps}
                          style={dragProvided.draggableProps.style}
                          className={`border-b border-[#1e293b]/70 ${
                            snapshot.isDragging ? 'bg-cyan-500/10 shadow-lg' : 'hover:bg-white/[0.03]'
                          }`}
                        >
                          <td className="text-center py-2 px-2 text-xs text-slate-400 border-r border-[#1e293b]/60 align-middle">
                            {index + 1}
                          </td>
                          <td className="py-2.5 px-3 align-middle border-r border-[#1e293b]/60">
                            {editMode ? (
                              <input
                                type="text"
                                value={getFieldValue(product, 'item_name')}
                                onChange={(e) => onFieldChange(product.id, 'item_name', e.target.value)}
                                placeholder="Product name"
                                className="w-full px-2.5 py-1.5 rounded-lg bg-[#0a0e17] border border-[#1e293b] text-slate-100 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-cyan-500/50"
                              />
                            ) : (
                              <span className="font-medium text-slate-100 break-words max-w-[280px] block">
                                {product.item_name}
                              </span>
                            )}
                          </td>
                          {fields.map((field) => (
                              <td
                                key={field}
                                className="py-2 px-3 align-middle text-center border-r border-[#1e293b]/60 whitespace-nowrap"
                              >
                                {editMode ? (
                                  <input
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    value={getFieldValue(product, field)}
                                    onChange={(e) => onFieldChange(product.id, field, e.target.value)}
                                    placeholder="0.00"
                                    className="w-28 px-2 py-1.5 rounded-lg bg-[#0a0e17] border border-[#1e293b] text-slate-100 text-sm text-center focus:outline-none focus:ring-2 focus:ring-cyan-500/50"
                                  />
                                ) : (
                                  <span className="text-sm text-slate-200 tabular-nums whitespace-nowrap">
                                    {fmt(product[field])}
                                  </span>
                                )}
                              </td>
                          ))}
                          <td className="px-1 align-middle border-r border-[#1e293b]/60 text-center">
                            <button
                              type="button"
                              {...dragProvided.dragHandleProps}
                              className="p-1.5 rounded-md text-slate-400 hover:bg-[#1e2740] hover:text-white cursor-grab active:cursor-grabbing touch-none"
                              title="Drag to reorder"
                            >
                              <GripVertical className="w-4 h-4" />
                            </button>
                          </td>
                          <td className="py-2.5 px-2 align-middle text-center">
                            {!editMode && (
                              <button
                                type="button"
                                disabled={deletingId === product.id}
                                onClick={() => onDelete(product.id)}
                                className="p-2 rounded-md text-rose-400 hover:bg-rose-500/15 disabled:opacity-50"
                                title="Delete"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </td>
                        </tr>
                      )}
                    </Draggable>
                  ))}
                  {provided.placeholder}
                </tbody>
              </table>
            )}
          </Droppable>
        </DragDropContext>
      </div>
      {products.length === 0 && (
        <p className="text-center text-sm text-slate-400 py-12">
          No products yet.
        </p>
      )}
    </div>
  );
}
