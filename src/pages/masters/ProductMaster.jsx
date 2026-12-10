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
  activeNames, canManageProducts, isBarcodeOnlyProductEditor, loadProductSettings, productCompleteness, productStatus,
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
        base44.entities.ProductImport.list("-imported_at", 100),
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

  const toggleStatus = async (product) => {
    if (!admin) return;
    const next = productStatus(product) === "Active" ? "Inactive" : "Active";
    setBusyId(product.id);
    try {
      await setProductStatus({ product, status: next, user });
      toast({ title: `${product.product_code} ${next.toLowerCase()}`, description: next === "Active" ? "Offered in dropdowns and scans again." : "Kept on old records, hidden from new ones." });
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
        toast({ title: "Moved to Recently Deleted", description: `${product.product_code} can be restored at any time.` });
        await load();
      }
    } catch (e) {
      toast({ title: "Could not delete product", description: e?.message || "Please try again.", variant: "destructive" });
    } finally {
      setBusyId("");
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F8FC] p-4 md:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[#0F294A] text-lg font-semibold">Product Master</h2>
        <div className="flex flex-wrap gap-2">
          {admin && (
            <>
              <Button variant="outline" onClick={() => setSettingsOpen(true)} className={subtleButton}>
                <Settings className="w-4 h-4 mr-1.5" /> Settings
              </Button>
              <Button variant="outline" onClick={() => setImportOpen(true)} className={subtleButton}>
                <Upload className="w-4 h-4 mr-1.5" /> Import file
              </Button>
              <Button onClick={() => setDialog({ open: true, product: null })} className={primaryButton}>
                <Plus className="w-4 h-4 mr-1.5" /> Add Product
              </Button>
            </>
          )}
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-12">
          <div className="w-8 h-8 border-4 border-[#E2E8F0] border-t-[#0F294A] rounded-full animate-spin" />
        </div>
      ) : (
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList className="bg-white border border-[#E2E8F0] flex-wrap h-auto">
            <TabsTrigger value="products">Datasheet ({live.length})</TabsTrigger>
            <TabsTrigger value="completeness">Data completeness{incomplete ? ` (${incomplete})` : ""}</TabsTrigger>
            {admin && <TabsTrigger value="imports">Import history</TabsTrigger>}
            {admin && <TabsTrigger value="deleted"><Trash2 className="w-3.5 h-3.5 mr-1.5" /> Recently deleted ({deleted.length})</TabsTrigger>}
          </TabsList>

          <TabsContent value="products" className="mt-3">
            <ProductTable
              products={live}
              brands={brands}
              customers={customers}
              canEdit={admin && !busyId}
              canEditBarcodesOnly={barcodeOnly && !busyId}
              onEdit={(product) => setDialog({ open: true, product })}
              onToggleStatus={toggleStatus}
              onDelete={remove}
            />
          </TabsContent>

          <TabsContent value="completeness" className="mt-3">
            <CompletenessTab products={live} brands={brands} user={user} onReload={load} />
          </TabsContent>

          {admin && (
            <TabsContent value="imports" className="mt-3">
              <ImportsTab imports={imports} user={user} onReload={load} />
            </TabsContent>
          )}

          {admin && (
            <TabsContent value="deleted" className="mt-3">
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