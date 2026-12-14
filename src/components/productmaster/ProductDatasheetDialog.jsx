import React, { useEffect, useState } from "react";
import { productService } from "@/services/productService";
import { useAuth } from "@/lib/AuthContext";
import { useToast } from "@/components/ui/use-toast";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import DatasheetFields from "@/components/productmaster/DatasheetFields";
import PackagingPerCartonEditor from "@/components/planning/PackagingPerCartonEditor";
import Field from "@/components/planning/Field";
import {
  auditFieldChanges, blankProduct, itemCodeKey, logProductAudit, productPayload, productToForm,
} from "@/lib/productMaster";
import { dialogClass, primaryButton, subtleButton, inputClass, labelClass } from "@/components/planning/styles";

// Add or edit one product on the master datasheet.
export default function ProductDatasheetDialog({
  open,
  onClose,
  product,
  products = [],
  machines = [],
  brands = [],
  customers = [],
  packagingItems = [],
  barcodeOnly = false,
  onSaved,
}) {
  const { user } = useAuth();
  const { toast } = useToast();
  const [form, setForm] = useState(blankProduct());
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError("");
    setForm(product ? productToForm(product) : blankProduct());
  }, [open, product]);

  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const save = async () => {
    if (barcodeOnly && !product) {
      setError("You can only edit SKU Barcode and Carton Barcode on existing products.");
      return;
    }
    const effectiveForm = barcodeOnly && product
      ? {
          ...productToForm(product),
          barcode: form.barcode,
          carton_barcode: form.carton_barcode,
        }
      : form;
    const payload = productPayload(effectiveForm);
    if (!payload.product_code) { setError("Item Code is required."); return; }
    if (!payload.product_name) { setError("Carton Description is required."); return; }
    const others = products.filter((row) => !row.deleted && row.id !== product?.id);
    if (others.some((row) => itemCodeKey(row.product_code) === itemCodeKey(payload.product_code))) {
      setError(`Item Code ${payload.product_code} is already used by another product.`);
      return;
    }

    setSaving(true);
    try {
      const uniqueCheck = await productService.validateProductUnique(
        payload.product_code,
        [payload.barcode, payload.carton_barcode].filter(Boolean),
        product?.id
      );
      if (!uniqueCheck.valid) {
        setError(uniqueCheck.message || "Duplicate item code or barcode.");
        return;
      }
      if (product) {
        await productService.updateProduct(product.id, payload);
      } else {
        await productService.createProduct(payload);
      }
      if (product) {
        await auditFieldChanges({ user, recordId: payload.product_code, before: product, after: payload });
      } else {
        await logProductAudit({
          user, action: "Created", recordId: payload.product_code,
          details: `${payload.product_code} added to the master`, newValue: payload.product_name,
        });
      }
      toast({ title: product ? "Product updated" : "Product added", description: `${payload.product_code} · ${payload.display_name || payload.product_name}` });
      onSaved?.();
    } catch (e) {
      setError(e?.message || "Could not save this product.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && !saving && onClose()}>
      <DialogContent className={cn(dialogClass, "sm:max-w-4xl max-h-[90dvh]")}>
        <DialogHeader>
          <DialogTitle className="text-[#0F294A]">
            {product
              ? barcodeOnly
                ? `Edit Barcodes · ${product.product_code}`
                : `Edit ${product.product_code}`
              : "Add Product"}
          </DialogTitle>
          {barcodeOnly && (
            <p className="text-xs text-[#1D4ED8] bg-[#EBF3FF] border border-[#BFDBFE] rounded-lg px-3 py-2 mt-1">
              Barcode-only access: edit <strong>SKU</strong> &amp; <strong>Carton Barcode</strong> only.
            </p>
          )}
        </DialogHeader>

        <DatasheetFields
          form={form}
          set={set}
          brands={brands}
          customers={customers}
          machines={machines}
          barcodeOnly={barcodeOnly}
        />

        {!barcodeOnly && (
          <>
            <div className="space-y-2">
              <p className={labelClass}>Packaging per carton</p>
              <PackagingPerCartonEditor value={form.packaging_per_carton || []} onChange={(v) => set("packaging_per_carton", v)} items={packagingItems} />
            </div>

            <Field label="Notes">
              <Input value={form.notes} onChange={(e) => set("notes", e.target.value)} className={`${inputClass} min-h-[44px] sm:min-h-[40px] w-full`} placeholder="Optional internal note" />
            </Field>
          </>
        )}

        {error && <p className="text-sm text-rose-600">{error}</p>}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} className={`${subtleButton} min-h-[44px] sm:min-h-[40px] w-full sm:w-auto`} disabled={saving}>Cancel</Button>
          <Button type="button" onClick={save} className={`${primaryButton} min-h-[44px] sm:min-h-[40px] w-full sm:w-auto`} disabled={saving}>{saving ? "Saving..." : product ? "Save" : "Add Product"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}