export interface ParsedQR {
  item_name: string;
  batch_number: string;
  expiry_date: string;
  item_code: string;
  description: string;
  gtin?: string;
  sku?: string;
  manufacturing_date?: string;
  qr_quantity?: number;
  textTokens?: string[];
  format: 'legacy_5' | 'gtin_7_8' | 'json' | 'csv' | 'smart';
}

function cleanScannerInput(raw: string): string {
  return raw
    .replace(/^(\]Q3|\]d2|\]C1)/i, '')
    .replace(/[\u200B-\u200D\uFEFF\r\n]/g, '')
    .trim();
}

function isValidIsoDate(str: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) return false;
  const [y, m, d] = str.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function normalizeDate(raw: string): string {
  const s = raw.trim();
  if (isValidIsoDate(s)) return s;
  // DD/MM/YYYY or DD-MM-YYYY
  const m = s.match(/^(\d{2})[/-](\d{2})[/-](\d{4})$/);
  if (m) {
    const iso = `${m[3]}-${m[2]}-${m[1]}`;
    if (isValidIsoDate(iso)) return iso;
  }
  // YYYYMMDD
  if (/^\d{8}$/.test(s)) {
    const iso = `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
    if (isValidIsoDate(iso)) return iso;
  }
  return '';
}

export function parseQRPayload(rawInput: string): { ok: true; data: ParsedQR } | { ok: false; error: string } {
  const cleaned = cleanScannerInput(rawInput);
  if (!cleaned) return { ok: false, error: 'Empty QR input' };

  // Traceability URL QR (e.g. https://.../traceability?batch=CCG131126R)
  if (/^https?:\/\//i.test(cleaned) || cleaned.includes('batch=')) {
    const m = cleaned.match(/[?&#]batch=([^&#\s]+)/i);
    if (m?.[1]) {
      const batch = decodeURIComponent(m[1]).trim().toUpperCase();
      if (batch) {
        return {
          ok: true,
          data: {
            item_name: '',
            batch_number: batch,
            expiry_date: '',
            item_code: '',
            description: '',
            textTokens: [],
            format: 'smart',
          },
        };
      }
    }
  }

  // JSON format
  if (cleaned.startsWith('{') && cleaned.endsWith('}')) {
    try {
      const obj = JSON.parse(cleaned);
      const exp = normalizeDate(String(obj.expiry_date || obj.exp || ''));
      if (!obj.batch_number && !obj.batch) return { ok: false, error: 'Missing batch_number in JSON QR' };
      const item_name = String(obj.item_name || obj.product_name || obj.product || '');
      const item_code = String(obj.item_code || obj.product_code || obj.sku || '');
      const description = String(obj.description || obj.carton_description || '');
      const mfgRaw = obj.manufacturing_date || obj.production_date || '';
      return {
        ok: true,
        data: {
          item_name,
          batch_number: String(obj.batch_number || obj.batch || '').toUpperCase(),
          expiry_date: exp,
          item_code,
          description,
          gtin: obj.gtin || obj.carton_barcode || obj.barcode ? String(obj.gtin || obj.carton_barcode || obj.barcode) : undefined,
          manufacturing_date: mfgRaw ? normalizeDate(String(mfgRaw)) || undefined : undefined,
          qr_quantity: obj.quantity ? Number(obj.quantity) : undefined,
          textTokens: [item_code, item_name, description].filter(Boolean),
          format: 'json',
        },
      };
    } catch {
      return { ok: false, error: 'Invalid JSON QR payload' };
    }
  }

  // Pipe-delimited: smart token recognition (handles Old QR, New QR, batchQrPayload, and any field order)
  if (cleaned.includes('|')) {
    const parts = cleaned.split('|').map((p) => p.trim()).filter(Boolean);
    const dates: string[] = [];
    let batchNumber = '';
    let barcode = '';
    const textTokens: string[] = [];

    // Standard batch number patterns:
    // - 2..6 letters + 6 or 8 digits + optional 1..3 letters (e.g. CCG131126R, RNC161026B, SLM25112026A)
    // - Product-code prefixed 8-digit date + letter (e.g. 99SKLW1000MLX1225112026A)
    const isBatchToken = (tok: string) =>
      /^[A-Za-z]{2,6}\d{6,8}[A-Za-z]{1,3}$/.test(tok) ||
      /^[A-Za-z0-9]{4,20}(?:0[1-9]|[12]\d|3[01])(?:0[1-9]|1[0-2])(?:20\d{2}|\d{2})[A-Za-z]{1,2}$/.test(tok);

    for (const part of parts) {
      const asDate = normalizeDate(part);
      if (asDate) {
        dates.push(asDate);
        continue;
      }
      if (!batchNumber && isBatchToken(part)) {
        batchNumber = part.toUpperCase();
        continue;
      }
      const digitsCandidate = /^01\d{14}$/.test(part) ? part.slice(2) : part;
      if (!barcode && /^\d{8,14}$/.test(digitsCandidate)) {
        barcode = digitsCandidate;
        continue;
      }
      if (/^\d{1,7}$/.test(part)) {
        // Short number such as 3 -> ignored
        continue;
      }
      textTokens.push(part);
    }

    // Fallback for batchQrPayload layout `[barcode, name, desc, code, batch, exp]` when batch is custom (e.g. Papadam)
    if (!batchNumber && parts.length >= 5 && normalizeDate(parts[parts.length - 1])) {
      const candidate = parts[parts.length - 2];
      if (candidate && !/\s/.test(candidate) && candidate !== barcode) {
        batchNumber = candidate.toUpperCase();
        const idx = textTokens.indexOf(candidate);
        if (idx >= 0) textTokens.splice(idx, 1);
      }
    }

    dates.sort(); // ISO dates sort chronologically
    const manufacturing_date = dates.length >= 2 ? dates[0] : undefined;
    const expiry_date = dates.length >= 1 ? dates[dates.length - 1] : '';

    if (batchNumber || barcode || expiry_date || textTokens.length > 0) {
      const codeToken = textTokens.find((t) => !/\s/.test(t)) || '';
      const nameTokens = textTokens.filter((t) => t !== codeToken);
      const item_name = nameTokens[0] || textTokens[0] || '';
      const item_code = codeToken || barcode || '';
      const description = nameTokens[1] || nameTokens[0] || item_name;
      return {
        ok: true,
        data: {
          gtin: barcode || undefined,
          batch_number: batchNumber,
          item_name,
          item_code,
          sku: item_code,
          description,
          manufacturing_date,
          expiry_date,
          textTokens,
          format: 'smart',
        },
      };
    }
  }

  return {
    ok: false,
    error: 'Unrecognized QR format. Expected pipe-delimited (5 or 7/8 fields) or JSON.',
  };
}

function normVal(v: any): string {
  return String(v ?? '')
    .trim()
    .replace(/^\*+/, '')
    .replace(/\s+/g, ' ')
    .toUpperCase();
}

function normBarcode(v: any): string {
  return normVal(v).replace(/^0+/, '');
}

/**
 * Matches parsed QR values against product records by scoring all available
 * identifiers (product_code/item_code, product_name/carton_description, barcode/carton_barcode,
 * batch_prefix, and optional preferredProductCode).
 * Scoring prevents shared barcodes (e.g. 99 Speedmart vs General variants) from shadowing
 * an exact product_code or product_name match.
 */
export function matchParsedQrToProduct(
  parsed: ParsedQR,
  products: any[] = [],
  preferredProductCode?: string
): any | null {
  if (!parsed || !Array.isArray(products) || products.length === 0) return null;

  const tokens = (parsed.textTokens || []).map((t) => String(t || '').trim()).filter(Boolean);
  const codeCandidates = new Set(
    [
      parsed.item_code,
      parsed.sku,
      ...tokens.filter((t) => !/\s/.test(t) && !/^\d{7,14}$/.test(normBarcode(t))),
    ]
      .map(normVal)
      .filter(Boolean)
  );

  const nameCandidates = new Set(
    [parsed.item_name, parsed.description, ...tokens].map(normVal).filter(Boolean)
  );

  const barcodeCandidates = new Set(
    [parsed.gtin, ...tokens]
      .map(normBarcode)
      .filter((b) => !!b && /^\d{7,14}$/.test(b))
  );

  const prefCode = normVal(preferredProductCode);
  const qrBatch = normVal(parsed.batch_number);

  let bestProduct: any | null = null;
  let bestScore = 0;

  for (const p of products) {
    const skuList = Array.isArray(p.carton_skus) ? p.carton_skus : [];
    const pCodes = [
      p.product_code,
      p.item_code,
      ...skuList.map((s: any) => s?.item_code),
    ]
      .map(normVal)
      .filter(Boolean);

    const pNames = [
      p.display_name,
      p.product_name,
      p.product_name_original,
      p.carton_description,
      p.recipe_name,
      p.description,
      p.value,
      p.label,
      ...skuList.map((s: any) => s?.description),
    ]
      .map(normVal)
      .filter(Boolean);

    const pBarcodes = [
      p.barcode,
      p.carton_barcode,
      ...skuList.map((s: any) => s?.barcode),
    ]
      .map(normBarcode)
      .filter(Boolean);

    let score = 0;
    if (pCodes.some((c) => codeCandidates.has(c))) score += 100;
    if (pNames.some((n) => nameCandidates.has(n))) score += 50;
    if (pBarcodes.some((b) => barcodeCandidates.has(b))) score += 20;

    if (score > 0) {
      if (prefCode && pCodes.includes(prefCode)) score += 15;
      const prefix = normVal(p.batch_prefix);
      if (qrBatch && prefix && prefix !== 'NA' && prefix !== '-' && qrBatch.startsWith(prefix)) {
        score += 5;
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestProduct = p;
    }
  }

  return bestProduct;
}
