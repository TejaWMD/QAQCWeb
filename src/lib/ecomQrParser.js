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
  'F) batch | product | SKU | manufactured | expiry [| extra field].';

// Shows CR, LF, STX/ETX and friends so a raw scanner payload can be read and copied.
export function toVisibleEscapes(value) {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    .replace(/\t/g, '\\t')
    .replace(/[\u0000-\u001F\u007F\uFEFF]/g, (ch) => `\\x${ch.charCodeAt(0).toString(16).padStart(2, '0')}`);
}

export function normalizeQrText(raw) {
  return String(raw ?? '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\uFEFF]/g, '')
    .trim();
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

/** Batch <PREFIX><DDMMYY><LETTER> -> ISO manufactured date, else ''. */
export function deriveManufacturedFromBatch(batchNumber) {
  const match = /^([A-Za-z]{2,})(\d{6})([A-Za-z])$/.exec(String(batchNumber ?? '').trim());
  if (!match) return '';
  const digits = match[2];
  return parseDateValue(`${digits.slice(0, 2)}/${digits.slice(2, 4)}/20${digits.slice(4, 6)}`) || '';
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
  if (!sku) missing.push('SKU');
  if (!manufacturingDate && !suggestion) missing.push('manufactured date');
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

function parseJsonPayload(text) {
  try {
    const data = JSON.parse(text);
    if (data && typeof data === 'object' && data.item_name) {
      return {
        ok: true,
        format: 'json',
        warnings: [],
        data: {
          gtin: data.gtin || '',
          item_name: data.item_name,
          batch_number: data.batch_number || '',
          expiry_date: data.expiry_date || '',
          sku: data.sku || '',
          description: data.description || '',
          manufacturing_date: data.manufacturing_date || '',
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

  const json = parseJsonPayload(text);
  if (json) return json;

  const fields = splitQrFields(text);

  if (fields.length === LEGACY_FIELD_COUNT) {
    const legacy = parseLegacy(fields);
    if (legacy.ok) return legacy;
  }

  return parseLabelled(fields) || parsePositional(fields) || unrecognised(fields);
}
