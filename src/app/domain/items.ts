import { parseCsv, readTable, toCsv } from './csv';
import { isNotNo, jsonList } from './values';

export const QUANTITY_UNITS = ['Nos', 'Kg', 'Gm', 'Litre', 'Metre', 'Sq. metre', 'Box', 'Packet', 'Set', 'Pair', 'Dozen', 'Quintal', 'Tonne', 'Bag', 'Crate', 'Bunch'];

const UNIT_ALIASES: Record<string, string[]> = {
  Nos: ['no', 'nos', 'no.', 'number', 'numbers', 'pc', 'pcs', 'piece', 'pieces', 'unit', 'units', 'qty'],
  Kg: ['kg', 'kgs', 'kilo', 'kilos', 'kilogram', 'kilograms'],
  Gm: ['g', 'gm', 'gms', 'gram', 'grams', 'gr'],
  Litre: ['l', 'lt', 'ltr', 'ltrs', 'litre', 'litres', 'liter', 'liters'],
  Metre: ['m', 'mtr', 'mtrs', 'metre', 'metres', 'meter', 'meters'],
  'Sq. metre': ['sq. metre', 'sq metre', 'sqm', 'sq.m', 'sq m', 'square metre', 'square meter', 'sq. meter', 'sq meter'],
  Box: ['box', 'boxes', 'bx'],
  Packet: ['packet', 'packets', 'pkt', 'pkts', 'pack', 'packs'],
  Set: ['set', 'sets'],
  Pair: ['pair', 'pairs', 'pr'],
  Dozen: ['dozen', 'dozens', 'dz', 'doz'],
  Quintal: ['quintal', 'quintals', 'qtl', 'qntl'],
  Tonne: ['tonne', 'tonnes', 'ton', 'tons', 'mt'],
  Bag: ['bag', 'bags', 'bori', 'sack', 'sacks'],
  Crate: ['crate', 'crates', 'peti', 'tokri'],
  Bunch: ['bunch', 'bunches', 'gaddi', 'bundle', 'bundles'],
};

// 12 and 28 are old slabs, still accepted on older items
export const GST_RATES = [0, 0.1, 0.25, 1.5, 3, 5, 18, 40];
const LEGACY_GST_RATES = [12, 28];
const KNOWN_GST_RATES = [...GST_RATES, ...LEGACY_GST_RATES].sort((a, b) => a - b);

export const isLegacyGst = (rate: number) => LEGACY_GST_RATES.includes(Number(rate));
export const gstLabel = (rate: number) => (isLegacyGst(rate) ? `${rate}% (old rate)` : [0.1, 0.25, 1.5, 3].includes(rate) ? `${rate}% (special)` : `${rate}%`);
/** The rates offered for an item: the current ones, plus its own old rate so it still shows. */
export const gstOptions = (selected: number) => (isLegacyGst(selected) ? [...GST_RATES, selected].sort((a, b) => a - b) : GST_RATES);

export interface PricePoint { date: string; rate: number }

export interface Item {
  name: string;
  hsn: string;
  rate: number;
  unit: string;
  gst: number;
  fee: number;
  cost: number;
  stock: number | null; // null: stock is not tracked
  wholesaleRate: number;
  active: boolean;
  history: PricePoint[];
}

/** null when the text is not a unit the app knows. */
function knownUnit(value: unknown): string | null {
  const text = String(value ?? '').trim().toLowerCase();
  if (!text) return '';
  return QUANTITY_UNITS.find((unit) => unit.toLowerCase() === text)
    ?? Object.keys(UNIT_ALIASES).find((unit) => UNIT_ALIASES[unit].includes(text))
    ?? null;
}

export const normalizeUnit = (value: unknown): string => knownUnit(value) || 'Nos';

export function normalizeGst(value: unknown): number {
  const text = String(value ?? '').trim().replace('%', '');
  const rate = text === '' ? NaN : Number(text);
  return KNOWN_GST_RATES.includes(rate) ? rate : 18;
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const positive = (value: string) => (Number(value) > 0 ? Number(value) : 0);
const noCommas = (value: string) => value.replace(/,/g, '');

function fee(value: string): number {
  const n = Number(value.replace('%', ''));
  return Number.isFinite(n) && n > 0 && n <= 100 ? Math.round(n * 100) / 100 : 0;
}

function stock(value: string): number | null {
  const text = noCommas(value);
  if (text === '') return null;
  const n = Number(text);
  return Number.isFinite(n) ? round2(n) : null;
}

/** HSN/SAC is compulsory only for a seller who bills with GST. */
export function parseItems(text: string, gstSeller: boolean): Item[] {
  const table = readTable(text);
  if (!table.headers.length) throw new Error('The CSV file is empty.');
  const columns = {
    name: table.column('name', 'item', 'itemname', 'product', 'productname', 'service'),
    hsn: table.column('hsn', 'sac', 'hsnsac', 'hsnsaccode'),
    rate: table.column('rate', 'price', 'unitrate', 'unitprice', 'retailprice', 'retailrate', 'retail', 'sellingprice', 'saleprice'),
    unit: table.column('unit', 'uom', 'unitofmeasure'),
    gst: table.column('gst', 'gstrate', 'gstpercent', 'gstpercentage', 'tax', 'taxrate'),
    cost: table.column('cost', 'costprice', 'purchaseprice', 'purchase'),
    active: table.column('active', 'status'),
    wholesale: table.column('wholesalerate', 'wholesaleprice', 'wholesale'),
    stock: table.column('stock', 'stockonhand', 'quantityonhand', 'openingstock', 'stockqty', 'qtyinstock'),
    fee: table.column('fee', 'feepercent', 'taxpercent', 'owntax', 'mandifee'),
    history: table.column('pricehistory', 'history'),
  };
  if (columns.name < 0) throw new Error('A "name" column is required.');
  if (columns.hsn < 0 && gstSeller) throw new Error('An "hsn/sac" column is required.');
  if (columns.rate < 0) throw new Error('A "Retail price" column is required.');

  return table.rows.flatMap((row) => {
    if (row.length > table.headers.length) return [];
    const value = (index: number) => (index < 0 ? '' : String(row[index] || '').trim());
    const name = value(columns.name);
    const hsn = value(columns.hsn);
    const rawRate = noCommas(value(columns.rate));
    const rate = Number(rawRate);
    if (!name || /^example\b/i.test(name) || (!hsn && gstSeller) || !rawRate || !Number.isFinite(rate) || rate < 0) return [];
    return [{
      name,
      hsn,
      rate,
      unit: normalizeUnit(value(columns.unit)),
      gst: normalizeGst(value(columns.gst)),
      fee: fee(value(columns.fee)),
      cost: positive(noCommas(value(columns.cost))),
      stock: stock(value(columns.stock)),
      wholesaleRate: positive(noCommas(value(columns.wholesale))),
      active: isNotNo(value(columns.active)),
      history: jsonList<PricePoint>(value(columns.history))
        .filter((entry) => entry && Number.isFinite(Number(entry.rate)))
        .map((entry) => ({ date: String(entry.date || ''), rate: Number(entry.rate) })),
    }];
  });
}

export function itemsCsv(list: readonly Item[]): string {
  return toCsv(
    ['name', 'hsn/sac', 'rate', 'unit', 'gst', 'cost', 'active', 'price_history', 'stock', 'wholesale_rate', 'fee'],
    list.map((i) => [
      i.name, i.hsn, i.rate, i.unit, i.gst,
      i.cost > 0 ? i.cost : '',
      i.active ? 'yes' : 'no',
      i.history.length ? JSON.stringify(i.history) : '',
      i.stock ?? '',
      i.wholesaleRate > 0 ? i.wholesaleRate : '',
      i.fee > 0 ? i.fee : '',
    ]),
  );
}

/* ---------- rules used by the item screens ---------- */

export type TaxMode = 'gst' | 'none' | 'own';

export interface ItemRules {
  taxMode: TaxMode;
  /** Yearly turnover above ₹5 crore: GST then needs HSN codes of at least 6 digits. */
  bigTurnover: boolean;
}

export const hsnFormatOk = (value: string, big: boolean) => (big ? /^(\d{6}|\d{8})$/ : /^(\d{4}|\d{6}|\d{8})$/).test(String(value || '').trim());

export const itemKey = (i: Pick<Item, 'name' | 'hsn'>) => `${i.name.trim().toLowerCase()}|${i.hsn.trim().toLowerCase()}`;
export const nameKey = (name: string) => String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '');

export type StockState = 'none' | 'out' | 'danger' | 'warning' | 'ok';

export function stockState(item: Pick<Item, 'stock'>): StockState {
  if (item.stock === null) return 'none';
  if (item.stock <= 0) return 'out';
  if (item.stock < 5) return 'danger';
  return item.stock < 10 ? 'warning' : 'ok';
}

export const marginOf = (price: number, cost: number): number | null => (cost > 0 && price > 0 ? ((price - cost) / price) * 100 : null);
export const percentText = (n: number) => `${n >= 0 ? '' : '−'}${Math.abs(n).toFixed(1)}%`;
export const quantity = (n: number) => String(round2(n));

/** What stops an item from being saved, or ''. */
export function itemProblem(item: Item, rateText: string, rules: ItemRules): string {
  const gst = rules.taxMode === 'gst';
  if (!item.name || (gst && !item.hsn) || !rateText || !Number.isFinite(item.rate) || item.rate < 0) {
    return gst ? 'Enter an item name, HSN/SAC, and a retail price of 0 or more.' : 'Enter an item name and a retail price of 0 or more.';
  }
  if (item.hsn && !hsnFormatOk(item.hsn, rules.bigTurnover)) {
    return rules.bigTurnover ? 'Your yearly turnover is above ₹5 crore, so enter a 6-digit HSN/SAC code (numbers only, 6 or 8 digits).' : 'HSN/SAC must be numbers only, with 4, 6 or 8 digits.';
  }
  if (!Number.isFinite(item.cost) || item.cost < 0) return 'Purchase price cannot be negative.';
  if (item.stock !== null && item.stock < 0) return 'Stock cannot be negative. Enter 0 or more, or leave it blank to not track stock.';
  return '';
}

/** Things worth a second look; they do not stop saving. */
export function itemWarnings(item: Item, rules: ItemRules): string[] {
  const warnings: string[] = [];
  const gst = rules.taxMode === 'gst';
  if (gst && item.gst === 0) warnings.push('0% GST applies only to exempt or nil-rated items. Check that this is correct.');
  if (gst && isLegacyGst(item.gst)) warnings.push(`${item.gst}% was removed in the 22 Sep 2025 GST reform (rates are now 0%, 5%, 18% and 40%). Check the current rate for this item.`);
  if (gst && item.gst === 40) warnings.push('40% applies only to select luxury and sin goods (for example tobacco, pan masala, aerated drinks, high-end cars). Check that this is correct.');
  if (item.cost > 0 && item.cost > item.rate) warnings.push('The purchase price is higher than the selling rate (negative margin).');
  if (item.wholesaleRate > 0 && item.wholesaleRate > item.rate) warnings.push('The wholesale rate is higher than the retail rate.');
  if (item.wholesaleRate > 0 && item.cost > 0 && item.cost > item.wholesaleRate) warnings.push('The purchase price is higher than the wholesale rate (negative margin on wholesale sales).');
  return warnings;
}

function editDistance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let previous = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const temp = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1));
      previous = temp;
    }
  }
  return row[b.length];
}

/** Items whose name is the same as, or very close to, this one's. */
export function similarItems(list: readonly Item[], item: Item): Item[] {
  const key = nameKey(item.name);
  if (!key) return [];
  const allowed = key.length >= 7 ? 2 : key.length >= 4 ? 1 : 0;
  return list.filter((other) => {
    const otherKey = nameKey(other.name);
    if (!otherKey) return false;
    if (otherKey === key) return true;
    return allowed > 0 && Math.abs(otherKey.length - key.length) <= allowed && editDistance(otherKey, key) <= allowed;
  });
}

/** What the add and edit forms hold, as typed. */
export interface ItemDraft {
  name: string; hsn: string; cost: string; rate: string; wholesaleRate: string; stock: string; unit: string; gst: string; fee: string;
}

export function itemFromDraft(draft: ItemDraft, active: boolean, history: PricePoint[]): Item {
  return {
    name: draft.name.trim(),
    hsn: draft.hsn.trim(),
    rate: Number(draft.rate),
    unit: normalizeUnit(draft.unit),
    gst: normalizeGst(draft.gst),
    fee: fee(draft.fee),
    cost: positive(draft.cost),
    stock: stock(noCommas(draft.stock.trim())),
    wholesaleRate: positive(draft.wholesaleRate),
    active,
    history,
  };
}

export interface ItemImport {
  items: Item[];
  invalidRows: number;
  notes: { examples: number; unit: number; gst: number };
}

/** Reads a file chosen for import. Stricter about rows than reading our own items.csv. */
export function readItemImport(text: string, gstSeller: boolean): ItemImport {
  const rows = parseCsv(text);
  if (!rows.length) throw new Error('The CSV file is empty.');
  const table = readTable(text);
  const headers = rows[0];
  const column = {
    name: table.column('name', 'item', 'itemname', 'product', 'productname', 'service'),
    hsn: table.column('hsn', 'sac', 'hsnsac', 'hsnsaccode'),
    rate: table.column('rate', 'price', 'unitrate', 'unitprice', 'retailprice', 'retailrate', 'retail', 'sellingprice', 'saleprice'),
    unit: table.column('unit', 'uom', 'unitofmeasure'),
    gst: table.column('gst', 'gstrate', 'gstpercent', 'gstpercentage', 'tax', 'taxrate'),
    cost: table.column('cost', 'costprice', 'purchaseprice', 'purchase'),
    active: table.column('active', 'status'),
    wholesale: table.column('wholesalerate', 'wholesaleprice', 'wholesale'),
    stock: table.column('stock', 'stockonhand', 'quantityonhand', 'openingstock', 'stockqty', 'qtyinstock'),
    fee: table.column('fee', 'feepercent', 'taxpercent', 'owntax', 'mandifee'),
    history: table.column('pricehistory', 'history'),
  };
  if (column.name < 0) throw new Error('A "name" column is required.');
  if (column.hsn < 0 && gstSeller) throw new Error('An "hsn/sac" column is required.');
  if (column.rate < 0) throw new Error('A "Retail price" column is required.');
  const notes = { examples: 0, unit: 0, gst: 0 };
  if (rows.length < 2) return { items: [], invalidRows: 0, notes };

  let invalidRows = 0;
  const items = rows.slice(1).flatMap((values): Item[] => {
    if (values.length > headers.length) {
      invalidRows++;
      return [];
    }
    const value = (index: number) => (index < 0 ? '' : String(values[index] ?? ''));
    const name = value(column.name).trim();
    if (/^example\b/i.test(name)) {
      notes.examples++;
      return [];
    }
    if (!values.some((v) => String(v).trim())) return [];
    if (column.unit >= 0 && knownUnit(values[column.unit]) === null) notes.unit++;
    const gstText = value(column.gst).trim();
    if (column.gst >= 0 && gstText !== '' && !KNOWN_GST_RATES.includes(Number(gstText.replace('%', '')))) notes.gst++;
    const hsn = value(column.hsn).trim();
    const rawRate = noCommas(value(column.rate).trim());
    const rate = Number(rawRate);
    if (!name || (!hsn && gstSeller) || !rawRate || !Number.isFinite(rate) || rate < 0) {
      invalidRows++;
      return [];
    }
    return [{
      name, hsn, rate,
      unit: normalizeUnit(value(column.unit)),
      gst: normalizeGst(value(column.gst)),
      fee: fee(value(column.fee).trim()),
      cost: positive(noCommas(value(column.cost))),
      stock: stock(noCommas(value(column.stock).trim())),
      wholesaleRate: positive(noCommas(value(column.wholesale))),
      active: column.active < 0 || isNotNo(value(column.active)),
      history: jsonList<PricePoint>(value(column.history).trim())
        .filter((entry) => entry && Number.isFinite(Number(entry.rate)))
        .map((entry) => ({ date: String(entry.date || ''), rate: Number(entry.rate) })),
    }];
  });
  if (!items.length && invalidRows) throw new Error('No valid item rows were found. Each row needs an item name, HSN/SAC and a retail price.');
  if (!items.length && notes.examples) throw new Error('The file only has the example row. Add your items below it (or replace it), then import again.');
  return { items, invalidRows, notes };
}

export function itemTemplateCsv(): string {
  const rows = [
    ['Item name', 'HSN/SAC', 'Purchase price', 'Retail price', 'Wholesale price', 'Stock', 'Unit', 'GST %', 'Fee %', 'Active'],
    ['EXAMPLE - Basmati Rice (this row is not imported)', '1006', '78', '95', '90', '50', 'Kg', '5', '', 'yes'],
  ];
  return `\uFEFF${rows.map((row) => row.map((value) => `"${value.replace(/"/g, '""')}"`).join(',')).join('\r\n')}\r\n`;
}

/** Why rewriting items.csv would lose something, or ''. */
export function itemsSaveRisk(text: string, gstSeller: boolean): string {
  const table = readTable(text);
  const fields = [
    ['name', 'item', 'itemname', 'product', 'productname', 'service'], ['hsn', 'sac', 'hsnsac', 'hsnsaccode'],
    ['rate', 'price', 'unitrate', 'unitprice', 'retailprice', 'retailrate', 'retail', 'sellingprice', 'saleprice'],
    ['unit', 'uom', 'unitofmeasure'], ['gst', 'gstrate', 'gstpercent', 'gstpercentage', 'tax', 'taxrate'],
    ['cost', 'costprice', 'purchaseprice', 'purchase'], ['active', 'status'], ['wholesalerate', 'wholesaleprice', 'wholesale'],
    ['stock', 'stockonhand', 'quantityonhand', 'openingstock', 'stockqty', 'qtyinstock'],
    ['fee', 'feepercent', 'taxpercent', 'owntax', 'mandifee'], ['pricehistory', 'history'],
  ];
  if (fields.filter((names) => table.column(...names) >= 0).length !== table.headers.length) return 'it has columns the app does not know';
  const nameColumn = table.column(...fields[0]);
  const rows = table.rows.filter((row) => !/^example\b/i.test((row[nameColumn] || '').trim()));
  const skipped = rows.length - parseItems(text, gstSeller).length;
  return skipped ? `${skipped} row(s) have no name, HSN/SAC or price, or too many values` : '';
}
