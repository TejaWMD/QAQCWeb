// Product label QR parsing for E-commerce fulfillment.
//
// Layouts in circulation (fields are pipe-delimited after normalisation):
//   A. legacy 5:  product | batch | expiry | SKU | description   (ISO expiry)
//   B. GTIN | batch | product | SKU | description | manufactured | expiry
//   C. B plus an extra trailing field
//   D. batch | product | SKU | description | manufactured | expiry | extra field
//   E. batch | product | SKU | description | manufactured | expiry
//   F. batch | product | SKU | manufactured | expiry [| extra field]
//
// The label's own quantity is never parsed or returned: any field after the expiry
// date is ignored, and its presence, absence or value never affects the scan.
//
// Dates accept YYYY-MM-DD, DD/MM/YYYY and DD-MM-YYYY (slashes always mean
// DD/MM/YYYY), and are always stored as ISO YYYY-MM-DD.

const DATE_LOOKING = /^\d{1,4}[-/]\d{1,2}[-/]\d{1,4}$/;
const GTIN_LENGTHS = [8, 12, 13, 14];
const LEGACY_FIELD_COUNT = 5;

const LAYOUT_HINTS =
  'Supported layouts: A) product | batch | expiry | SKU | description (legacy); ' +
  'B) GTIN | batch | product | SKU | description | manufactured | expiry; ' +
  'C) B plus an extra trailing field; ' +
  'D) batch | product | SKU | description | manufactured | expiry | extra field; ' +
  'E) batch | product | SKU | description | manufactured | expiry; ' +
  'F) batch | product | SKU | manufactured | expiry [| extra field]; ' +
  'G) [GTIN |] product | description | SKU | batch | expiry (Label Generator).';

// Maps or strips ASCII control characters and BOM without triggering no-control-regex.
function mapControlChars(str, mapper, skipTabAndNewlines = false) {
  let out = '';
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    const isAsciiCtrl = code <= 0x1f || code === 0x7f;
    const isSkipped = skipTabAndNewlines && (code === 0x09 || code === 0x0a || code === 0x0d);
    if ((isAsciiCtrl && !isSkipped) || code === 0xfeff) {
      out += mapper(code);
    } else {
      out += str[i];
    }
  }
  return out;
}

// Shows CR, LF, STX/ETX and friends so a raw scanner payload can be read and copied.
export function toVisibleEscapes(value) {
  const escaped = String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    .replace(/\t/g, '\\t');
  return mapControlChars(escaped, (code) => `\\x${code.toString(16).padStart(2, '0')}`);
}

export function normalizeQrText(raw) {
  const cleaned = String(raw ?? '')
    .replace(/^(\]Q3|\]d2|\]C1)/i, '')
    .replace(/[\r\n]+/g, ' ');
  return mapControlChars(cleaned, () => '', true).trim();
}

export function splitQrFields(raw) {
  const text = normalizeQrText(raw);
  if (!text) return [];
  const fields = text.split('|').map((field) => field.trim());
  while (fields.length && fields[fields.length - 1] === '') fields.pop();
  return fields;
}

function pad(value) {
  return String(value).padStart(2, '0');
}

export function isIsoDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value ?? '')) && !!parseDateValue(value);
}

/**
 * Normalises any accepted date to ISO (YYYY-MM-DD), or null when impossible.
 * Slashes/dashes are always read as DD/MM/YYYY.
 */
export function parseDateValue(value) {
  const text = String(value ?? '').trim();
  if (!text) return null;

  let year;
  let month;
  let day;

  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
  if (iso) {
    year = Number(iso[1]);
    month = Number(iso[2]);
    day = Number(iso[3]);
  } else {
    const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(text);
    if (!dmy) return null;
    day = Number(dmy[1]);
    month = Number(dmy[2]);
    year = Number(dmy[3]);
  }

  if (year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return `${year}-${pad(month)}-${pad(day)}`;
}

/** ISO (or any accepted format) -> DD/MM/YYYY for display, like the printed labels. */
export function formatDisplayDate(value) {
  const iso = parseDateValue(value);
  if (!iso) return String(value ?? '');
  const [year, month, day] = iso.split('-');
  return `${day}/${month}/${year}`;
}

/** Batch <PREFIX><DDMMYY[YY]><LETTERS> -> ISO manufactured date, else ''. */
export function deriveManufacturedFromBatch(batchNumber) {
  const clean = String(batchNumber ?? '').trim();
  const match = /^([A-Za-z]{2,})(\d{8}|\d{6})([A-Za-z]{1,3})$/.exec(clean);
  if (match) {
    const digits = match[2];
    const year = digits.length === 8 ? digits.slice(4, 8) : `20${digits.slice(4, 6)}`;
    return parseDateValue(`${digits.slice(0, 2)}/${digits.slice(2, 4)}/${year}`) || '';
  }
  const prefixed = /^[A-Za-z0-9]{4,20}((?:0[1-9]|[12]\d|3[01])(?:0[1-9]|1[0-2])(?:20\d{2}|\d{2}))[A-Za-z]{1,3}$/.exec(clean);
  if (prefixed) {
    const digits = prefixed[1];
    const year = digits.length === 8 ? digits.slice(4, 8) : `20${digits.slice(4, 6)}`;
    return parseDateValue(`${digits.slice(0, 2)}/${digits.slice(2, 4)}/${year}`) || '';
  }
  return '';
}

function isBatchLikeToken(value) {
  const tok = String(value ?? '').trim();
  if (!tok || /\s/.test(tok)) return false;
  return (
    !!deriveManufacturedFromBatch(tok) ||
    /^[A-Za-z]{2,6}\d{6,8}[A-Za-z]{1,3}$/.test(tok) ||
    /^[A-Za-z0-9_-]{4,24}$/.test(tok) && /\d/.test(tok) && /[A-Za-z]/.test(tok)
  );
}

function hasValidCheckDigit(gtin) {
  const digits = String(gtin).split('').map(Number);
  const check = digits.pop();
  let sum = 0;
  let weight = 3;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    sum += digits[i] * weight;
    weight = weight === 3 ? 1 : 3;
  }
  return (10 - (sum % 10)) % 10 === check;
}

function truncate(value, max) {
  const text = String(value ?? '');
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

function malformed(message) {
  return { ok: false, format: null, error: message, warnings: [] };
}

function unrecognised(fields, reason = '') {
  const shown = fields.length
    ? fields.map((field, i) => `${i + 1}:"${truncate(field, 40)}"`).join(', ')
    : '(none)';
  const count = `${fields.length} field${fields.length === 1 ? '' : 's'} received`;
  return malformed(
    `Unrecognised product QR code — ${count}: ${shown}.${reason ? ` ${reason}` : ''} ${LAYOUT_HINTS}`
  );
}

/** Shared checks, defaults and warnings for every pipe layout. */
function finalize(candidate, fields) {
  const warnings = [...(candidate.warnings || [])];
  const batchNumber = String(candidate.batch_number || '').trim();
  const itemName = String(candidate.item_name || '').trim();
  const sku = String(candidate.sku || '').trim();
  const description = String(candidate.description || '').trim();
  const gtin = String(candidate.gtin || '').trim();
  const manufacturingDate = candidate.manufacturing_date || '';
  const expiryDate = candidate.expiry_date || '';
  const suggestion = manufacturingDate ? '' : deriveManufacturedFromBatch(batchNumber);

  const missing = [];
  if (!batchNumber) missing.push('batch number');
  if (!itemName) missing.push('product name');
  if (!sku && !candidate.allowEmptySku) missing.push('SKU');
  if (!manufacturingDate && !suggestion && !candidate.allowMissingManufactured) {
    missing.push('manufactured date');
  }
  if (!expiryDate) missing.push('expiry date');
  if (missing.length) return unrecognised(fields, `Missing ${missing.join(', ')}.`);

  if (manufacturingDate && expiryDate && expiryDate <= manufacturingDate) {
    return malformed(
      `Expiry date ${formatDisplayDate(expiryDate)} must be after manufactured date ${formatDisplayDate(manufacturingDate)}.`
    );
  }

  if (suggestion) {
    warnings.push(
      `Manufactured date is not on the label — ${formatDisplayDate(suggestion)} derived from batch ${batchNumber}, please confirm.`
    );
  } else if (!manufacturingDate && candidate.allowMissingManufactured) {
    warnings.push('Manufactured date is not included on this label — verify against batch records if needed.');
  }
  if (gtin && !hasValidCheckDigit(gtin)) {
    warnings.push(`GTIN ${gtin} failed the GS1 check digit — please verify the label.`);
  }

  return {
    ok: true,
    format: candidate.format,
    warnings,
    data: {
      gtin,
      item_name: itemName,
      batch_number: batchNumber,
      expiry_date: expiryDate,
      sku,
      description: description || itemName,
      manufacturing_date: manufacturingDate,
      suggested_manufacturing_date: suggestion,
    },
  };
}

// Layout A — product | batch | expiry | SKU | description.
function parseLegacy(fields) {
  const [itemName, batchNumber, expiryDate, sku, description] = fields;
  if (!itemName) {
    return malformed('The product name is missing from this QR code.');
  }
  if (!isIsoDate(expiryDate)) {
    return malformed(
      `Invalid expiry date "${expiryDate || 'empty'}" in this QR code. Expected a date like 2027-10-03.`
    );
  }
  return {
    ok: true,
    format: 'A',
    warnings: [],
    data: {
      gtin: '',
      item_name: itemName,
      batch_number: batchNumber || '',
      expiry_date: expiryDate,
      sku: sku || '',
      description: description || '',
      manufacturing_date: '',
      suggested_manufacturing_date: '',
    },
  };
}

const LABELLED_KEYS = [
  ['gtin', /^(?:gtin|barcode)\b/i],
  ['batch_number', /^(?:batch|lot)\b/i],
  ['sku', /^(?:sku|item code)\b/i],
  ['item_name', /^(?:product|item|name)\b/i],
  ['description', /^(?:description|desc)\b/i],
  ['manufacturing_date', /^(?:manufactured|manufacturing|mfg|mfd|production)\b/i],
  ['expiry_date', /^(?:expiry|exp|best before)\b/i],
  ['__ignored', /^(?:quantity|qty)\b/i],
];

function splitLabel(field) {
  for (const [key, pattern] of LABELLED_KEYS) {
    const match = pattern.exec(field);
    if (match) {
      const value = field.slice(match[0].length).replace(/^[\s:=.#-]+/, '').trim();
      if (value) return { key, value };
    }
  }
  return null;
}

function parseLabelled(fields) {
  const tagged = fields.map(splitLabel);
  if (tagged.filter(Boolean).length < 2) return null;

  const warnings = [];
  const values = {};
  const loose = [];
  fields.forEach((field, i) => {
    const tag = tagged[i];
    if (tag) {
      if (tag.key === '__ignored') return;
      if (!values[tag.key]) values[tag.key] = tag.value;
    } else if (field) {
      loose.push(field);
    }
  });

  const looseDates = loose.map(parseDateValue).filter(Boolean);
  const missingDateSlots = ['manufacturing_date', 'expiry_date'].filter((key) => !values[key]);
  looseDates.forEach((iso, i) => {
    if (missingDateSlots[i]) values[missingDateSlots[i]] = iso;
  });
  loose
    .filter((value) => !parseDateValue(value))
    .forEach((value) => {
      if (!values.item_name) values.item_name = value;
      else if (!values.description) values.description = value;
    });

  if (!values.gtin) {
    const found = fields
      .map((field) => /(?:gtin|barcode)\D{0,12}(\d{8,14})/i.exec(field))
      .find(Boolean);
    if (found) values.gtin = found[1];
  }

  let gtin = '';
  if (values.gtin) {
    if (/^\d+$/.test(values.gtin) && GTIN_LENGTHS.includes(values.gtin.length)) gtin = values.gtin;
    else warnings.push(`Ignored GTIN "${values.gtin}" — expected 8, 12, 13 or 14 digits.`);
  }

  const manufacturingDate = parseDateValue(values.manufacturing_date) || '';
  const expiryDate = parseDateValue(values.expiry_date) || '';
  if (values.manufacturing_date && !manufacturingDate) {
    warnings.push(`Ignored invalid manufactured date "${values.manufacturing_date}".`);
  }
  if (values.expiry_date && !expiryDate) {
    warnings.push(`Ignored invalid expiry date "${values.expiry_date}".`);
  }

  return finalize(
    {
      format: 'labelled',
      gtin,
      batch_number: values.batch_number || '',
      item_name: values.item_name || '',
      sku: values.sku || '',
      description: values.description || '',
      manufacturing_date: manufacturingDate,
      expiry_date: expiryDate,
      warnings,
    },
    fields
  );
}

function parsePositional(fields) {
  const warnings = [];

  fields
    .filter((field) => DATE_LOOKING.test(field) && !parseDateValue(field))
    .forEach((field) => warnings.push(`Ignored invalid date "${field}".`));

  let pairIndex = -1;
  let manufacturingDate = '';
  let expiryDate = '';

  for (let i = 0; i < fields.length - 1; i += 1) {
    const first = parseDateValue(fields[i]);
    const second = parseDateValue(fields[i + 1]);
    if (first && second) {
      pairIndex = i;
      manufacturingDate = first;
      expiryDate = second;
      break;
    }
  }

  let anchorIndex = pairIndex;
  if (anchorIndex === -1) {
    anchorIndex = fields.findIndex((field) => parseDateValue(field));
    if (anchorIndex === -1) return null;
    expiryDate = parseDateValue(fields[anchorIndex]);
  }

  const before = fields.slice(0, anchorIndex);

  let gtin = '';
  let parts = before;
  if (before.length && /^\d+$/.test(before[0]) && GTIN_LENGTHS.includes(before[0].length)) {
    gtin = before[0];
    parts = before.slice(1);
  }

  // Label Generator (`batchQrPayload`) emits `[barcode, name, desc, code, batch, exp]`
  // with only a single expiry date at the end and the batch number immediately before it.
  const isLabelGeneratorOrder =
    !manufacturingDate &&
    anchorIndex === fields.length - 1 &&
    parts.length >= 2 &&
    (isBatchLikeToken(parts[parts.length - 1]) || (!isBatchLikeToken(parts[0]) && parts.length >= 4));

  if (isLabelGeneratorOrder) {
    const batchNumber = parts[parts.length - 1] || '';
    const itemName = parts[0] || '';
    let description = '';
    let sku = '';
    if (parts.length >= 4) {
      description = parts[1] || '';
      sku = parts[2] || '';
      if (parts.length > 4) {
        warnings.push(`Ignored extra fields: ${parts.slice(4).join(', ')}.`);
      }
    } else if (parts.length === 3) {
      const mid = parts[1] || '';
      if (mid && !/\s/.test(mid) && mid !== itemName) {
        sku = mid;
        description = itemName;
      } else {
        description = mid || itemName;
      }
    }
    return finalize(
      {
        format: 'label',
        gtin,
        batch_number: batchNumber,
        item_name: itemName,
        sku,
        description,
        manufacturing_date: '',
        expiry_date: expiryDate,
        allowEmptySku: true,
        allowMissingManufactured: true,
        warnings,
      },
      fields
    );
  }

  const [batchNumber = '', itemName = '', sku = '', description = '', ...extraBefore] = parts;
  if (extraBefore.length) warnings.push(`Ignored extra fields: ${extraBefore.join(', ')}.`);

  const format = gtin ? 'B' : parts.length >= 4 ? 'E' : 'F';

  return finalize(
    {
      format,
      gtin,
      batch_number: batchNumber,
      item_name: itemName,
      sku,
      description,
      manufacturing_date: manufacturingDate,
      expiry_date: expiryDate,
      warnings,
    },
    fields
  );
}

function parseTraceUrlPayload(text) {
  if (!/^https?:\/\//i.test(text) && !/[?&#]batch=/i.test(text)) return null;
  const m = /[?&#]batch=([^&#\s]+)/i.exec(text);
  if (!m?.[1]) return null;
  let batch = '';
  try {
    batch = decodeURIComponent(m[1]).trim().toUpperCase();
  } catch {
    batch = String(m[1]).trim().toUpperCase();
  }
  if (!batch) return null;
  return {
    ok: true,
    format: 'trace-url',
    lookupBatchOnly: true,
    warnings: [],
    data: {
      gtin: '',
      item_name: '',
      batch_number: batch,
      expiry_date: '',
      sku: '',
      description: '',
      manufacturing_date: deriveManufacturedFromBatch(batch) || '',
      suggested_manufacturing_date: '',
    },
  };
}

function parseJsonPayload(text) {
  try {
    const data = JSON.parse(text);
    const itemName = data?.item_name || data?.product_name || data?.product || '';
    if (data && typeof data === 'object' && itemName) {
      return {
        ok: true,
        format: 'json',
        warnings: [],
        data: {
          gtin: String(data.gtin || data.carton_barcode || data.barcode || ''),
          item_name: String(itemName).trim(),
          batch_number: String(data.batch_number || data.batch || '').trim(),
          expiry_date: parseDateValue(data.expiry_date || data.exp) || String(data.expiry_date || data.exp || ''),
          sku: String(data.sku || data.product_code || data.item_code || '').trim(),
          description: String(data.description || data.carton_description || '').trim(),
          manufacturing_date:
            parseDateValue(data.manufacturing_date || data.production_date) ||
            String(data.manufacturing_date || data.production_date || ''),
          suggested_manufacturing_date: '',
        },
      };
    }
  } catch {
    // not JSON — fall through to the pipe layouts
  }
  return null;
}

/**
 * Parses a scanned product QR code.
 * Returns { ok: true, format, warnings, data } or { ok: false, format: null, error, warnings }.
 */
export function parseProductQR(raw) {
  const text = normalizeQrText(raw);
  if (!text) return malformed('No QR code data was read. Please scan again.');

  const traceUrl = parseTraceUrlPayload(text);
  if (traceUrl) return traceUrl;

  const json = parseJsonPayload(text);
  if (json) return json;

  const fields = splitQrFields(text);

  if (fields.length === LEGACY_FIELD_COUNT) {
    const legacy = parseLegacy(fields);
    if (legacy.ok) return legacy;
  }

  return parseLabelled(fields) || parsePositional(fields) || unrecognised(fields);
}
