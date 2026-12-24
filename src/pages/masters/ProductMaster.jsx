import React, { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useAuth } from "@/lib/AuthContext";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/components/ui/use-toast";
import { Plus, Settings, Trash2, Upload } from "lucide-react";
import ProductTable from "@/components/productmaster/ProductTable";
import CompletenessTab from "@/components/productmaster/CompletenessTab";
import ImportsTab from "@/components/productmaster/ImportsTab";
import ProductDatasheetDialog from "@/components/productmaster/ProductDatasheetDialog";
import ProductImportWizard from "@/components/productmaster/ProductImportWizard";
import MasterSettingsDialog from "@/components/productmaster/MasterSettingsDialog";
import RecentlyDeletedProducts from "@/components/productmaster/RecentlyDeletedProducts";
import {
  activeNames, auditFieldChanges, canManageProducts, isBarcodeOnlyProductEditor, loadProductSettings, productCompleteness, productPayload, productStatus, productToForm,
} from "@/lib/productMaster";
import { deleteProduct, setProductStatus, usageSummary } from "@/lib/productLifecycle";
import { loadMachines, loadPackagingItems } from "@/lib/planning";
import { primaryButton, subtleButton } from "@/components/planning/styles";

import { productService } from "@/services/productService";

const VALID_TABS = ["products", "completeness", "imports", "deleted"];

export default function ProductMaster() {
  const { user } = useAuth();
  const { toast } = useToast();
  const admin = canManageProducts(user);
  const barcodeOnly = isBarcodeOnlyProductEditor(user);
  const [searchParams, setSearchParams] = useSearchParams();
  const paramTab = searchParams.get("tab");
  const tab = VALID_TABS.includes(paramTab) ? paramTab : "products";
  const setTab = (nextTab) => {
    const resolved = VALID_TABS.includes(nextTab) ? nextTab : "products";
    setSearchParams(resolved === "products" ? {} : { tab: resolved }, { replace: true });
  };
  const [products, setProducts] = useState([]); // deleted ones included
  const [machines, setMachines] = useState([]);
  const [packagingItems, setPackagingItems] = useState([]);
  const [settings, setSettings] = useState({ id: "", brands: [], channels: [], mapping: null, mapping_signature: "" });
  const [imports, setImports] = useState([]);
  const [loading, setLoading] = useState(true);
  const [dialog, setDialog] = useState({ open: false, product: null });
  const [importOpen, setImportOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [busyId, setBusyId] = useState("");

  const load = async () => {
    try {
      const [productRows, machineRows, itemRows, settingsDoc, importRows] = await Promise.all([
        productService.getAllProducts(),
        loadMachines(),
        loadPackagingItems(),
        loadProductSettings(),
        base44.entities.ProductImport.list({ sort: "-imported_at", limit: 100, throwOnError: true }),
      ]);
      setProducts(Array.isArray(productRows) ? productRows : []);
      setMachines(machineRows);
      setPackagingItems(itemRows);
      setSettings(settingsDoc);
      setImports(Array.isArray(importRows) ? importRows : []);
    } catch (e) {
      toast({
        title: "Could not load Product Master",
        description: e?.message || "Please refresh and try again.",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    let timer = null;
    const debouncedLoad = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        if (active) load();
      }, 300);
    };
    load();
    const unsub = base44.entities.Product.subscribe(debouncedLoad);
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
      if (typeof unsub === "function") unsub();
    };
  }, []);

  const live = products.filter((p) => !p.deleted);
  const deleted = products.filter((p) => p.deleted);
  const brands = activeNames(settings.brands);
  const customers = activeNames(settings.channels);
  const incomplete = live.filter((p) => productCompleteness(p).incomplete).length;

  const closeDialog = () => setDialog({ open: false, product: null });

  const quickUpdateField = async (product, field, value) => {
    if (!admin) return;
    setBusyId(product.id);
    try {
      const form = { ...productToForm(product), [field]: value };
      const payload = productPayload(form);
      await productService.updateProduct(product.id, payload);
      await auditFieldChanges({ user, recordId: product.product_code, before: product, after: payload });
      toast({
        title: "Saved",
        description: `${product.product_code} updated (${field.replace(/_/g, " ")}: ${payload[field] ?? value ?? "—"}; Cartons/Batch: ${payload.cartons_per_batch || "—"})`,
      });
      await load();
    } catch (e) {
      toast({
        title: "Save failed",
        description: e?.message || `Could not update ${product?.product_code || "product"}`,
        variant: "destructive",
      });
    } finally {
      setBusyId("");
    }
  };

  const toggleStatus = async (product) => {
    if (!admin) return;
    const next = productStatus(product) === "Active" ? "Inactive" : "Active";
    setBusyId(product.id);
    try {
      await setProductStatus({ product, status: next, user });
      toast({ title: `${product.product_code} ${next.toLowerCase()}`, description: next === "Active" ? "Available in dropdowns and scans." : "Hidden from new records." });
      await load();
    } catch (e) {
      toast({ title: "Could not update product status", description: e?.message || "Please try again.", variant: "destructive" });
    } finally {
      setBusyId("");
    }
  };

  const remove = async (product) => {
    if (!admin) return;
    setBusyId(product.id);
    try {
      const result = await deleteProduct({ product, user });
      if (result.blocked) {
        toast({
          title: "Product is in use",
          description: `Used in ${usageSummary(result.usage)} — set it to Inactive instead.`,
          variant: "destructive",
        });
      } else {
        toast({ title: "Moved to Deleted", description: `${product.product_code} can be restored anytime.` });
        await load();
      }
    } catch (e) {
      toast({ title: "Could not delete product", description: e?.message || "Please try again.", variant: "destructive" });
    } finally {
      setBusyId("");
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F8FC] p-4 sm:p-6 space-y-4 sm:space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <h2 className="text-[#0F294A] text-xl sm:text-2xl font-bold tracking-tight">Product Master</h2>
        {admin && (
          <div className="flex flex-wrap gap-2 w-full sm:w-auto">
            <Button variant="outline" onClick={() => setSettingsOpen(true)} className={`${subtleButton} min-h-[44px] sm:min-h-[40px] flex-1 sm:flex-none`}>
              <Settings className="w-4 h-4 mr-1.5" /> Settings
            </Button>
            <Button variant="outline" onClick={() => setImportOpen(true)} className={`${subtleButton} min-h-[44px] sm:min-h-[40px] flex-1 sm:flex-none`}>
              <Upload className="w-4 h-4 mr-1.5" /> Import
            </Button>
            <Button onClick={() => setDialog({ open: true, product: null })} className={`${primaryButton} min-h-[44px] sm:min-h-[40px] flex-1 sm:flex-none`}>
              <Plus className="w-4 h-4 mr-1.5" /> Add Product
            </Button>
          </div>
        )}
      </div>

      {loading ? (
        <div className="flex justify-center py-12">
          <div className="w-8 h-8 border-4 border-[#E2E8F0] border-t-[#0F294A] rounded-full animate-spin" />
        </div>
      ) : (
        <Tabs value={tab} onValueChange={setTab} className="space-y-4">
          <TabsList className="bg-white border border-[#E2E8F0] flex w-full sm:inline-flex sm:w-auto overflow-x-auto h-auto p-1 gap-1">
            <TabsTrigger value="products" className="min-h-[40px] whitespace-nowrap px-3.5 text-xs sm:text-sm">Datasheet ({live.length})</TabsTrigger>
            <TabsTrigger value="completeness" className="min-h-[40px] whitespace-nowrap px-3.5 text-xs sm:text-sm">Completeness{incomplete ? ` (${incomplete})` : ""}</TabsTrigger>
            {admin && <TabsTrigger value="imports" className="min-h-[40px] whitespace-nowrap px-3.5 text-xs sm:text-sm">Imports</TabsTrigger>}
            {admin && <TabsTrigger value="deleted" className="min-h-[40px] whitespace-nowrap px-3.5 text-xs sm:text-sm"><Trash2 className="w-3.5 h-3.5 mr-1.5" /> Deleted ({deleted.length})</TabsTrigger>}
          </TabsList>

          <TabsContent value="products" className="mt-0">
            <ProductTable
              products={live}
              brands={brands}
              customers={customers}
              canEdit={admin && !busyId}
              canEditBarcodesOnly={barcodeOnly && !busyId}
              onEdit={(product) => setDialog({ open: true, product })}
              onQuickUpdate={quickUpdateField}
              onToggleStatus={toggleStatus}
              onDelete={remove}
            />
          </TabsContent>

          <TabsContent value="completeness" className="mt-0">
            <CompletenessTab products={live} brands={brands} user={user} onReload={load} />
          </TabsContent>

          {admin && (
            <TabsContent value="imports" className="mt-0">
              <ImportsTab imports={imports} />
            </TabsContent>
          )}

          {admin && (
            <TabsContent value="deleted" className="mt-0">
              <RecentlyDeletedProducts products={deleted} user={user} onReload={load} />
            </TabsContent>
          )}
        </Tabs>
      )}

      <ProductDatasheetDialog
        open={dialog.open}
        onClose={closeDialog}
        product={dialog.product}
        products={products}
        machines={machines}
        brands={brands}
        customers={customers}
        packagingItems={packagingItems}
        barcodeOnly={barcodeOnly}
        onSaved={async () => { closeDialog(); await load(); }}
      />

      <ProductImportWizard
        open={importOpen}
        onClose={() => setImportOpen(false)}
        products={products}
        settings={settings}
        onSaved={load}
      />

      <MasterSettingsDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        onSaved={load}
      />
    </div>
  );
}