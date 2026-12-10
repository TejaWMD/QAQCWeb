import type { ParsedQR } from '@/lib/qrParser';
import { matchParsedQrToProduct } from '@/lib/qrParser';
import { cleanBarcode, barcodeKey, deriveDisplayName, isPapadamProduct, productDisplayName } from '@/lib/productMaster';

export interface DatasheetCheckItem {
  field: string;
  qrValue: string;
  datasheetValue: string;
  status: 'match' | 'mismatch' | 'info';
  note?: string;
}

export interface QrDatasheetVerification {
  status: 'Matched' | 'Mismatch';
  productFound: boolean;
  datasheetProduct: any | null;
  checks: DatasheetCheckItem[];
  mismatches: string[];
}

const normText = (v: any) => String(v ?? '').trim().replace(/\s+/g, ' ').toUpperCase();

function daysBetweenIso(a: string, b: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(a) || !/^\d{4}-\d{2}-\d{2}$/.test(b)) return null;
  const da = Date.parse(`${a}T00:00:00Z`);
  const db = Date.parse(`${b}T00:00:00Z`);
  if (Number.isNaN(da) || Number.isNaN(db)) return null;
  return Math.round((db - da) / 86_400_000);
}

function addMonthsIso(iso: string, months: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const targetFirst = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(targetFirst.getUTCFullYear(), targetFirst.getUTCMonth() + 1, 0)).getUTCDate();
  const dt = new Date(Date.UTC(targetFirst.getUTCFullYear(), targetFirst.getUTCMonth(), Math.min(d, lastDay)));
  return dt.toISOString().slice(0, 10);
}

function addDaysIso(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

/**
 * Verifies every piece of data parsed from a scanned carton QR against the Fixed Datasheet
 * (Product Master, including SKU barcode, Carton barcode, Item Code, Product Name/Carton Description,
 * Batch Code prefix, and Shelf Life).
 */
export function verifyQrAgainstDatasheet(
  parsed: ParsedQR,
  products: any[] = [],
  matchedBatch?: any | null
): QrDatasheetVerification {
  // Primary match from QR payload; pass batch product_code as tie-breaker for shared barcodes
  let prod = matchParsedQrToProduct(parsed, products, matchedBatch?.product_code);
  if (!prod && matchedBatch?.product_code) {
    const codeKey = normText(matchedBatch.product_code);
    prod = products.find((p) => normText(p.product_code) === codeKey) || null;
  }

  if (!prod) {
    return {
      status: 'Mismatch',
      productFound: false,
      datasheetProduct: null,
      checks: [
        {
          field: 'Product Master Match',
          qrValue: [parsed.item_code, parsed.item_name, parsed.gtin].filter(Boolean).join(' · ') || '—',
          datasheetValue: 'Not found in Fixed Datasheet',
          status: 'mismatch',
          note: 'No matching product found in Fixed Datasheet',
        },
      ],
      mismatches: ['Scanned QR product/barcode does not exist in the Fixed Datasheet.'],
    };
  }

  const checks: DatasheetCheckItem[] = [];
  const mismatches: string[] = [];

  const dsCode = normText(prod.product_code);
  const dsDisplayName = productDisplayName(prod);
  const dsCartonDesc = String(prod.product_name || '').trim();
  const dsSkuBarcode = cleanBarcode(prod.barcode);
  const dsCtnBarcode = cleanBarcode(prod.carton_barcode);
  const dsPrefix = normText(prod.batch_prefix);
  const dsShelfMonths = Number(prod.shelf_life_months) || 0;
  const dsShelfDays = Number(prod.shelf_life_days) || (dsShelfMonths ? dsShelfMonths * 30 : 0);

  const tokens = (parsed.textTokens || []).map((t) => String(t || '').trim()).filter(Boolean);
  const tokenNorms = tokens.map(normText);

  const allowedNames = [
    dsDisplayName,
    dsCartonDesc,
    deriveDisplayName(dsCartonDesc),
    prod.product_name_original,
    prod.recipe_name,
    ...(Array.isArray(prod.carton_skus) ? prod.carton_skus.map((s: any) => s?.description) : []),
  ]
    .map(normText)
    .filter(Boolean);

  // 1. Item Code check
  // For pipe QR, check if any text token looks like a product code (no spaces, not a pure number, not an allowed product name)
  const qrCodeCandidate =
    parsed.format === 'json'
      ? parsed.item_code
      : tokens.find((t) => normText(t) === dsCode) ||
        tokens.find((t) => !/\s/.test(t) && !/^\d+$/.test(t) && !allowedNames.includes(normText(t))) ||
        '';
  if (qrCodeCandidate && dsCode) {
    const ok = normText(qrCodeCandidate) === dsCode;
    checks.push({
      field: 'Item Code',
      qrValue: qrCodeCandidate,
      datasheetValue: prod.product_code || '—',
      status: ok ? 'match' : 'mismatch',
      note: ok ? 'Exact match' : `Expected ${prod.product_code}`,
    });
    if (!ok) mismatches.push(`Item Code mismatch: QR has "${qrCodeCandidate}", Datasheet has "${prod.product_code}".`);
  } else {
    checks.push({
      field: 'Item Code',
      qrValue: 'Not in QR',
      datasheetValue: prod.product_code || '—',
      status: 'info',
    });
  }

  // 2. Product Name / Carton Description check

  const qrNameTokens = tokens.filter((t) => normText(t) !== normText(qrCodeCandidate) && /\s/.test(t));
  const qrNameCandidate =
    parsed.format === 'json'
      ? parsed.item_name || parsed.description
      : qrNameTokens[0] || (parsed.item_name && normText(parsed.item_name) !== normText(qrCodeCandidate) ? parsed.item_name : '');

  if (qrNameCandidate) {
    const qrNorm = normText(qrNameCandidate);
    const ok =
      allowedNames.includes(qrNorm) ||
      tokenNorms.some((t) => allowedNames.includes(t));
    checks.push({
      field: 'Product / Carton Name',
      qrValue: qrNameCandidate,
      datasheetValue: dsDisplayName || dsCartonDesc || '—',
      status: ok ? 'match' : 'mismatch',
      note: ok ? 'Matches Fixed Datasheet' : `Expected "${dsDisplayName}" or "${dsCartonDesc}"`,
    });
    if (!ok) {
      mismatches.push(
        `Product name mismatch: QR has "${qrNameCandidate}", Datasheet has "${dsDisplayName || dsCartonDesc}".`
      );
    }
  } else {
    checks.push({
      field: 'Product / Carton Name',
      qrValue: 'Not in QR',
      datasheetValue: dsDisplayName || dsCartonDesc || '—',
      status: 'info',
    });
  }

  // 3. Barcode check (Carton Barcode / SKU Barcode)
  const qrBarcodeClean = cleanBarcode(parsed.gtin || '');
  const qrBarcodeNorm = barcodeKey(qrBarcodeClean);
  const dsSkuKey = barcodeKey(dsSkuBarcode);
  const dsCtnKey = barcodeKey(dsCtnBarcode);
  const dsBarcodeLabel = [
    dsCtnBarcode ? `CTN: ${dsCtnBarcode}` : '',
    dsSkuBarcode ? `SKU: ${dsSkuBarcode}` : '',
  ]
    .filter(Boolean)
    .join(' · ') || 'Not set';

  if (qrBarcodeNorm) {
    const matchesCtn = !!dsCtnKey && qrBarcodeNorm === dsCtnKey;
    const matchesSku = !!dsSkuKey && qrBarcodeNorm === dsSkuKey;
    const ok = matchesCtn || matchesSku;
    checks.push({
      field: 'SKU / Carton Barcode',
      qrValue: qrBarcodeClean,
      datasheetValue: dsBarcodeLabel,
      status: ok ? 'match' : 'mismatch',
      note: matchesCtn
        ? 'Matches Carton Barcode'
        : matchesSku
          ? 'Matches SKU Barcode'
          : 'Scanned barcode does not match Fixed Datasheet SKU or Carton Barcode',
    });
    if (!ok) {
      mismatches.push(
        `Barcode mismatch: QR has "${qrBarcodeClean}", Datasheet has ${dsBarcodeLabel}.`
      );
    }
  } else {
    checks.push({
      field: 'SKU / Carton Barcode',
      qrValue: 'Not in QR',
      datasheetValue: dsBarcodeLabel,
      status: 'info',
    });
  }

  // 4. Batch Code Prefix check
  const qrBatch = normText(parsed.batch_number);
  const skipPrefix = !dsPrefix || dsPrefix === 'NA' || dsPrefix === '-' || isPapadamProduct(prod);
  if (qrBatch && !skipPrefix) {
    const ok = qrBatch.startsWith(dsPrefix);
    checks.push({
      field: 'Batch Code Prefix',
      qrValue: qrBatch,
      datasheetValue: `${dsPrefix}...`,
      status: ok ? 'match' : 'mismatch',
      note: ok ? `Starts with ${dsPrefix}` : `Batch should start with "${dsPrefix}"`,
    });
    if (!ok) {
      mismatches.push(`Batch prefix mismatch: QR batch "${qrBatch}" does not start with "${dsPrefix}".`);
    }
  } else {
    checks.push({
      field: 'Batch Code Prefix',
      qrValue: qrBatch || '—',
      datasheetValue: dsPrefix || 'N/A',
      status: 'info',
    });
  }

  // 5. Expiry Date vs Production Date + Shelf Life check
  const prodDate = parsed.manufacturing_date || (matchedBatch?.production_date ? String(matchedBatch.production_date).slice(0, 10) : '');
  const expDate = parsed.expiry_date || (matchedBatch?.expiry_date ? String(matchedBatch.expiry_date).slice(0, 10) : '');
  if (prodDate && expDate && (dsShelfMonths > 0 || dsShelfDays > 0)) {
    const expectedByCalMonths = dsShelfMonths > 0 ? addMonthsIso(prodDate, dsShelfMonths) : '';
    const expectedBy30Days = dsShelfDays > 0 ? addDaysIso(prodDate, dsShelfDays) : '';
    const diffCal = expectedByCalMonths ? daysBetweenIso(expectedByCalMonths, expDate) : null;
    const diffDays = expectedBy30Days ? daysBetweenIso(expectedBy30Days, expDate) : null;
    const ok =
      (diffCal !== null && Math.abs(diffCal) <= 7) ||
      (diffDays !== null && Math.abs(diffDays) <= 7);
    const expectedLabel = expectedByCalMonths || expectedBy30Days;
    checks.push({
      field: 'Shelf Life / Expiry',
      qrValue: `${prodDate} → ${expDate}`,
      datasheetValue: dsShelfMonths ? `${dsShelfMonths} months (exp ~${expectedLabel})` : `${dsShelfDays} days`,
      status: ok ? 'match' : 'mismatch',
      note: ok ? 'Matches shelf life' : `Expected expiry around ${expectedLabel}`,
    });
    if (!ok) {
      mismatches.push(
        `Expiry date mismatch: QR has ${expDate} (from ${prodDate}), Datasheet shelf life is ${dsShelfMonths || Math.round(dsShelfDays / 30)} months (~${expectedLabel}).`
      );
    }
  } else if (expDate) {
    checks.push({
      field: 'Shelf Life / Expiry',
      qrValue: prodDate ? `${prodDate} → ${expDate}` : expDate,
      datasheetValue: dsShelfMonths ? `${dsShelfMonths} months` : 'Not set',
      status: 'info',
    });
  }

  return {
    status: mismatches.length === 0 ? 'Matched' : 'Mismatch',
    productFound: true,
    datasheetProduct: prod,
    checks,
    mismatches,
  };
}
