import React, { useEffect, useState, useRef } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '@/api/supabaseClient';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import { useHardwareScanner } from '@/hooks/useHardwareScanner';
import { playScanBeep } from '@/lib/scanFeedback';
import { matchParsedQrToProduct, parseQRPayload } from '@/lib/qrParser';
import { CameraQRScanner } from '@/components/warehouse/QRScanner';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from '@/components/ui/table';
import { toast } from 'sonner';
import { productService } from '@/services/productService';
import { Search, Package, History } from 'lucide-react';
import { fmtDay } from '@/lib/labels';

export default function BarcodeLookup() {
  const { user } = useAuth();
  const [barcode, setBarcode] = useState('');
  const [product, setProduct] = useState<any | null>(null);
  const [batches, setBatches] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const productsCacheRef = useRef<{ items: any[]; loadedAt: number }>({ items: [], loadedAt: 0 });

  const getProductsList = async (force = false) => {
    const now = Date.now();
    if (!force && productsCacheRef.current.items.length > 0 && now - productsCacheRef.current.loadedAt < 60_000) {
      return productsCacheRef.current.items;
    }
    const items = await productService.getActiveProducts(force || productsCacheRef.current.loadedAt === 0);
    productsCacheRef.current = { items, loadedAt: now };
    return items;
  };

  useEffect(() => {
    getProductsList().catch((err) => {
      console.warn('[BarcodeLookup] Initial product preload failed:', err?.message || err);
    });
    const unsubscribe = base44.entities.Product.subscribe(() => {
      productsCacheRef.current.loadedAt = 0;
      productService.invalidateActiveProductsCache();
    });
    return () => {
      if (typeof unsubscribe === 'function') unsubscribe();
    };
  }, []);

  const performLookup = async (code: string) => {
    const clean = code.trim();
    if (!clean) return;
    setBarcode(clean);
    setLoading(true);
    try {
      const prodList = await getProductsList();

      let prod: any = null;
      let scannedBatchNo = '';
      let directBatchHit: any = null;
      if (clean.includes('|') || clean.startsWith('{') || clean.includes('batch=')) {
        const parsed = parseQRPayload(clean);
        if (parsed.ok) {
          scannedBatchNo = String(parsed.data.batch_number || '').trim().toUpperCase();
          prod = matchParsedQrToProduct(parsed.data, prodList);
        }
      }

      if (!prod) {
        const norm = clean.replace(/^\*+/, '').toUpperCase();
        const noZero = norm.replace(/^0+/, '');
        prod = prodList.find((p) => {
          const b1 = String(p.carton_barcode || '').replace(/^\*+/, '').toUpperCase();
          const b2 = String(p.barcode || '').replace(/^\*+/, '').toUpperCase();
          const b3 = String(p.carton_skus?.[0]?.barcode || '').replace(/^\*+/, '').toUpperCase();
          const c = String(p.product_code || '').toUpperCase();
          const n = String(p.product_name || '').toUpperCase();
          const dn = String(p.display_name || '').toUpperCase();
          return (
            b1 === norm ||
            b2 === norm ||
            b3 === norm ||
            (noZero && (b1.replace(/^0+/, '') === noZero || b2.replace(/^0+/, '') === noZero || b3.replace(/^0+/, '') === noZero)) ||
            c === norm ||
            n === norm ||
            (dn && dn === norm)
          );
        });

        // Fallback: allow searching directly by batch number
        const batchNeedle = scannedBatchNo || norm;
        if (!prod && batchNeedle) {
          const { data: batchHit, error: batchHitErr } = await supabase
            .from('batch_records')
            .select('*')
            .ilike('batch_number', batchNeedle)
            .neq('deleted', true)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();
          if (batchHitErr) throw new Error(batchHitErr.message);
          if (batchHit) {
            directBatchHit = batchHit;
            scannedBatchNo = String(batchHit.batch_number || '').toUpperCase();
            prod =
              prodList.find((p) => p.id === batchHit.product_id || String(p.product_code || '').toUpperCase() === String(batchHit.product_code || '').toUpperCase()) ||
              {
                id: batchHit.product_id || null,
                product_code: batchHit.product_code,
                product_name: batchHit.product_name,
                carton_barcode: batchHit.carton_barcode,
                carton_size: batchHit.pcs_per_carton,
              };
          }
        }
      }

      if (!prod) {
        playScanBeep(false);
        setProduct(null);
        setBatches([]);
        toast.error(`No product found for "${clean}"`);
        return;
      }

      playScanBeep(true);
      setProduct(prod);

      let batchRows: any[] = [];
      if (prod.id) {
        const { data, error: batchErr } = await supabase
          .from('batch_records')
          .select('*')
          .eq('product_id', prod.id)
          .neq('deleted', true)
          .order('production_date', { ascending: false })
          .limit(50);
        if (batchErr) throw new Error(batchErr.message);
        batchRows = data || [];
      } else if (directBatchHit) {
        batchRows = [directBatchHit];
      }

      setBatches(batchRows);

      const targetBatch =
        (scannedBatchNo && batchRows.find((b) => String(b.batch_number || '').toUpperCase() === scannedBatchNo)) ||
        directBatchHit ||
        batchRows[0] ||
        null;
      if (targetBatch) {
        const { error: logErr } = await supabase.from('batch_logs').insert({
          batch_id: targetBatch.id,
          batch_number: targetBatch.batch_number,
          product_name: prod.product_name,
          action: 'viewed',
          user_email: user?.email || null,
          details: `Carton barcode lookup (${clean})`,
        });
        if (logErr) console.warn('[BarcodeLookup] Failed to record view log:', logErr.message);
      }
    } catch (err: any) {
      toast.error(err.message || 'Lookup failed');
    } finally {
      setLoading(false);
      inputRef.current?.focus();
    }
  };

  useHardwareScanner(performLookup, true);

  return (
    <div className="min-h-screen bg-[#F6F8FC] p-4 sm:p-6 w-full space-y-4 sm:space-y-5">
      <div>
        <h2 className="text-[#0F294A] text-lg sm:text-xl font-semibold">Barcode &amp; QR Lookup</h2>
        <p className="text-[#64748B] text-xs sm:text-sm mt-0.5">
          Scan or enter a barcode, QR code, batch, or SKU.
        </p>
      </div>

      <Card>
        <CardContent className="p-4 sm:p-6 space-y-3">
          <CameraQRScanner
            onDecode={(decoded) => {
              setBarcode(decoded);
              performLookup(decoded);
            }}
          />
          <form
            onSubmit={(e) => {
              e.preventDefault();
              performLookup(barcode);
            }}
            className="flex flex-col sm:flex-row gap-2.5"
          >
            <Input
              ref={inputRef}
              autoFocus
              placeholder="Barcode, QR payload, batch, or SKU..."
              value={barcode}
              onChange={(e) => setBarcode(e.target.value)}
              className="font-mono text-base h-11 flex-1"
            />
            <Button type="submit" disabled={loading} className="w-full sm:w-auto min-h-[44px]">
              <Search className="w-4 h-4 mr-1.5" /> Lookup
            </Button>
          </form>
        </CardContent>
      </Card>

      {product && (
        <Card>
          <CardHeader className="p-4 sm:p-6 pb-3">
            <CardTitle className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-base sm:text-lg">
              <span className="flex items-center gap-2 min-w-0">
                <Package className="w-5 h-5 text-indigo-600 shrink-0" />
                <span className="break-words">{product.product_name}</span>
              </span>
              <Badge variant="outline" className="font-mono w-fit shrink-0">{product.product_code}</Badge>
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 sm:p-6 pt-0 grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4 text-sm">
            <div className="min-w-0"><span className="text-xs text-slate-500 block">Carton Barcode</span><span className="font-mono font-medium break-all">{product.carton_barcode || '-'}</span></div>
            <div className="min-w-0"><span className="text-xs text-slate-500 block">Pcs / Carton</span><span className="font-medium">{product.carton_size || '-'}</span></div>
            <div className="min-w-0"><span className="text-xs text-slate-500 block">Shelf Life</span><span className="font-medium">{product.shelf_life_months ? `${product.shelf_life_months} months` : `${product.shelf_life_days || '-'} days`}</span></div>
            <div className="min-w-0"><span className="text-xs text-slate-500 block">Brand</span><span className="font-medium break-words">{product.brand || '-'}</span></div>
          </CardContent>
        </Card>
      )}

      {batches.length > 0 && (
        <Card className="overflow-hidden">
          <CardHeader className="p-4 sm:p-6 pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <History className="w-4 h-4 shrink-0" /> Batches ({batches.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader className="bg-slate-50">
                <TableRow className="hover:bg-transparent">
                  <TableHead>Batch #</TableHead>
                  <TableHead>Prod Date</TableHead>
                  <TableHead>Expiry</TableHead>
                  <TableHead className="text-right">Cartons</TableHead>
                  <TableHead className="text-center">Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {batches.map((b) => (
                  <TableRow key={b.id}>
                    <TableCell className="font-mono font-semibold whitespace-nowrap">
                      <Link to={`/traceability?batch=${encodeURIComponent(b.batch_number)}`} className="text-[#1D4ED8] hover:underline">
                        {b.batch_number}
                      </Link>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{b.production_date ? fmtDay(b.production_date) : '-'}</TableCell>
                    <TableCell className="whitespace-nowrap">{b.expiry_date ? fmtDay(b.expiry_date) : '-'}</TableCell>
                    <TableCell className="text-right whitespace-nowrap">{b.quantity_cartons ?? '-'}</TableCell>
                    <TableCell className="text-center whitespace-nowrap">
                      <Badge variant="outline" className="capitalize">{b.status || 'Active'}</Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
