/**
 * What can be done to the invoice being made: picking items and customers, quantities, dates, a new invoice.
 * Each function changes the copy of the document it is given (the rules of the handlers in the original app.js).
 */
import { Customer, ShipAddress, normalizeShipAddresses } from './customers';
import { placeOfSupply, taxModeOf } from './draft';
import { isoDate } from './format';
import { QUOTE_VALID_DAYS, addDays } from './invoice-save';
import { Item, normalizeUnit } from './items';
import { financialYearLabel, parseNumber } from './numbering';
import { itemTax } from './row-tax';

type Loose = Record<string, any>;

export type NextNumber = (date: string, quote: boolean) => string;

const key = (value: unknown) => String(value || '').trim().toLowerCase();
export const isQuote = (doc: Loose) => doc['docType'] === 'quotation';
export const modeOf = (doc: Loose) => taxModeOf(doc['seller']);
export { itemTax };

export const emptyCustomer = () => ({ name: '', gstin: '', phone: '', email: '', billing: '', shipSame: true, shipping: '', shippingPhone: '', shippingEmail: '' });

const blankLine = (patch: Loose = {}): Loose => ({ name: '', hsn: '', rate: 0, qty: 1, unit: 'Nos', unitExplicit: false, gst: 18, disc: 0, ...patch });

export const itemRate = (item: Item, priceList: unknown): number =>
  priceList === 'wholesale' && +item.wholesaleRate > 0 ? +item.wholesaleRate : +item.rate;

export function syncPlaceOfSupply(doc: Loose): void {
  doc['meta'].pos = placeOfSupply(doc['customer'], { state: String(doc['seller']?.state || '') });
}

/** Keeps the document consistent with its tax type. */
export function enforceTaxMode(doc: Loose): void {
  const mode = modeOf(doc);
  if (mode !== 'gst' && doc['priceMode'] === 'incl') doc['priceMode'] = 'excl';
  if (mode === 'none') for (const row of doc['items'] as Loose[]) if (+row['gst']) row['gst'] = 0;
}

/* ---------- item rows ---------- */

/** A row whose name is typed by hand: asked for, or a name that is not in Item Details. */
export function isCustomRow(line: Loose, catalog: ReadonlySet<string>): boolean {
  return Boolean(line['custom']) || (key(line['name']) !== '' && !catalog.has(key(line['name'])));
}

export function pickItem(doc: Loose, row: number, item: Item): void {
  const line = doc['items'][row];
  line.name = item.name;
  line.hsn = item.hsn;
  line.rate = itemRate(item, doc['customer']?.priceList);
  line.unit = normalizeUnit(item.unit);
  line.unitExplicit = true;
  line.gst = itemTax(doc, item);
  if (!(+line.qty > 0)) line.qty = 1; // every item starts with a quantity of 1
}

export function customItem(doc: Loose, row: number): void {
  const old: Loose = doc['items'][row] ?? {};
  doc['items'][row] = blankLine({
    qty: old['qty'] || 1, unit: old['unit'] || doc['items'][0]?.unit || 'Nos', unitExplicit: old['unitExplicit'] || false,
    gst: modeOf(doc) === 'gst' ? (old['gst'] || 18) : 0, custom: true,
  });
}

export function backToList(doc: Loose, row: number): void {
  const old: Loose = doc['items'][row] ?? {};
  doc['items'][row] = blankLine({ qty: old['qty'] || 1, unit: old['unit'] || 'Nos', gst: modeOf(doc) === 'gst' ? 18 : 0 });
}

export function addRow(doc: Loose): void {
  doc['items'].push(blankLine({ unit: doc['items'][0]?.unit || 'Nos' }));
}

export function deleteRow(doc: Loose, row: number): void {
  doc['items'].splice(row, 1);
  if (!doc['items'].length) doc['items'].push(blankLine({ qty: 0 }));
}

/** Choosing a unit also sets it on the rows where none was chosen yet. */
export function setUnit(doc: Loose, row: number, unit: string): void {
  Object.assign(doc['items'][row], { unit, unitExplicit: true });
  for (const line of doc['items'] as Loose[]) if (!line['unitExplicit']) line['unit'] = unit;
}

export const closesQuantityMenu = (doc: Loose, row: number): boolean =>
  row !== 0 || (Number(doc['items'][0]?.qty) > 0 && Boolean(doc['items'][0]?.unitExplicit));

/** The rate typed is the one shown: before GST. */
export function setRate(doc: Loose, row: number, text: string): void {
  const line = doc['items'][row];
  const inclusive = doc['priceMode'] === 'incl' && modeOf(doc) === 'gst';
  line.rate = text === '' ? '' : +text * (inclusive ? 1 + (+line.gst || 0) / 100 : 1);
}

/** Works the rate out from a typed taxable value. False when there is no quantity to divide by. */
export function setValue(doc: Loose, row: number, text: string): boolean {
  const line = doc['items'][row];
  if (text === '') {
    line.rate = '';
    return true;
  }
  if (!(+line.qty > 0)) return false;
  const inclusive = doc['priceMode'] === 'incl' && modeOf(doc) === 'gst';
  const before = inclusive ? +text * (1 + (+line.gst || 0) / 100) : +text;
  line.rate = (before + (+line.disc || 0)) / +line.qty;
  return true;
}

/* ---------- stock: an invoice can never sell more than Item Details holds ---------- */

export function stockAvailable(doc: Loose, row: number, items: readonly Item[]): number {
  const line = doc['items'][row];
  if (!line || isQuote(doc) || !key(line.name)) return Infinity;
  const item = items.find((entry) => key(entry.name) === key(line.name));
  if (!item || item.stock === null || item.stock === undefined || Number.isNaN(+item.stock)) return Infinity;
  let available = +item.stock;
  (doc['items'] as Loose[]).forEach((other, i) => {
    if (i !== row && key(other['name']) === key(line.name)) available -= +other['qty'] || 0;
  });
  return Math.max(0, Math.round(available * 1000) / 1000);
}

/** Lowers any quantity that is more than the stock. Returns what to tell the user, or ''. */
export function clampStock(doc: Loose, items: readonly Item[]): string {
  const changed: { name: string; to: number; unit: string }[] = [];
  for (let row = doc['items'].length - 1; row >= 0; row--) {
    const line = doc['items'][row];
    const available = stockAvailable(doc, row, items);
    if ((+line.qty || 0) > available) {
      changed.unshift({ name: line.name, to: available, unit: line.unit || 'Nos' });
      line.qty = available;
    }
  }
  if (!changed.length) return '';
  const c = changed[0];
  const text = c.to > 0 ? `Only ${c.to} ${c.unit} of “${c.name}” in stock. The quantity was set to ${c.to}.` : `“${c.name}” is out of stock, so it cannot be sold.`;
  return changed.length > 1 ? `${text} (${changed.length - 1} more item${changed.length === 2 ? '' : 's'} adjusted)` : text;
}

/* ---------- customer ---------- */

/** The price list decides the rates of rows already picked from the item list. */
export function reprice(doc: Loose, items: readonly Item[]): void {
  for (const row of doc['items'] as Loose[]) {
    if (row['custom'] || !row['name']) continue;
    const match = items.find((i) => key(i.name) === key(row['name']) && String(i.hsn) === String(row['hsn']))
      ?? items.find((i) => key(i.name) === key(row['name']));
    if (match) row['rate'] = itemRate(match, doc['customer']?.priceList);
  }
}

export function pickCustomer(doc: Loose, customer: Customer, items: readonly Item[]): void {
  doc['customer'] = { ...emptyCustomer(), ...structuredClone(customer) };
  doc['customer'].priceList = customer.priceList === 'wholesale' ? 'wholesale' : 'retail';
  syncPlaceOfSupply(doc);
  reprice(doc, items);
}

export function clearCustomer(doc: Loose): void {
  doc['customer'] = emptyCustomer();
  syncPlaceOfSupply(doc);
}

const sameCustomer = (customers: readonly Customer[], customer: Loose): Customer | undefined => {
  const name = key(customer['name']);
  const gstin = String(customer['gstin'] || '').trim().toUpperCase();
  return name ? customers.find((c) => key(c.name) === name && (!gstin || !c.gstin || c.gstin.trim().toUpperCase() === gstin)) : undefined;
};

/** The customer's saved shipping addresses: from the customer list as it is now, else the invoice's copy. */
export function shipOptions(customers: readonly Customer[], customer: Loose): ShipAddress[] {
  const saved = normalizeShipAddresses(sameCustomer(customers, customer)?.shippingAddresses);
  return saved.length ? saved : normalizeShipAddresses(customer['shippingAddresses']);
}

/** The saved shipping address offered when the invoice has none: from the customer list as it is now. */
export function savedShipping(customers: readonly Customer[], customer: Loose): ShipAddress | null {
  return normalizeShipAddresses(sameCustomer(customers, customer)?.shippingAddresses)[0] || normalizeShipAddresses(customer['shippingAddresses'])[0] || null;
}

/** What the customer drawer of the invoice saves: these change the invoice only, never the customer list. */
export function setCustomer(doc: Loose, values: Loose): void {
  doc['customer'] = { ...doc['customer'], ...values };
  syncPlaceOfSupply(doc);
}

/** choice: '' same as billing, else the place of a saved address. */
export function shipTo(doc: Loose, choice: string, customers: readonly Customer[]): void {
  const options = shipOptions(customers, doc['customer']);
  const address = options[+choice];
  const c = doc['customer'];
  if (choice === '' || !address) {
    c.shipSame = true;
    return;
  }
  Object.assign(c, { shippingAddresses: options, shipSame: false, shipping: address.address, shippingPhone: address.phone || '', shippingEmail: address.email || '' });
}

/* ---------- dates, type and a new invoice ---------- */

/** If the invoice date moves into another financial year, an automatic number moves with it. */
export function setDate(doc: Loose, field: string, value: string, next: NextNumber): void {
  const meta = doc['meta'];
  meta[field] = value;
  if (field !== 'date') return;
  if (isQuote(doc) && (!meta.valid || meta.valid < meta.date)) meta.valid = addDays(meta.date, QUOTE_VALID_DAYS);
  const parsed = parseNumber(meta.no);
  if (parsed && parsed.fy !== financialYearLabel(meta.date)) meta.no = next(meta.date, isQuote(doc));
}

export function setDocType(doc: Loose, quote: boolean, next: NextNumber): void {
  if (isQuote(doc) === quote) return;
  doc['docType'] = quote ? 'quotation' : 'invoice';
  doc['meta'].no = next(doc['meta'].date, quote);
  doc['meta'].valid = quote ? addDays(doc['meta'].date, QUOTE_VALID_DAYS) : '';
}

export function isBlank(doc: Loose): boolean {
  const customerEmpty = ['name', 'gstin', 'phone', 'email', 'billing', 'shipping', 'shippingPhone', 'shippingEmail']
    .every((k) => !String(doc['customer']?.[k] || '').trim());
  return customerEmpty && (doc['items'] as Loose[]).every((item) => !key(item['name']) && !key(item['hsn']) && !Number(item['rate']) && !Number(item['disc']));
}

/** The same business and settings, with an empty customer and one empty row. */
export function startNew(doc: Loose, roundDefault: boolean, next: NextNumber, today = isoDate()): void {
  delete doc['quoteRef'];
  delete doc['eway'];
  delete doc['draftId'];
  delete doc['paidAmount'];
  delete doc['useCredit'];
  Object.assign(doc, { watermark: 'paid', paper: '', round: roundDefault });
  const meta = doc['meta'];
  meta.no = next(today, isQuote(doc));
  meta.date = today;
  meta.due = '';
  if (isQuote(doc)) meta.valid = addDays(today, QUOTE_VALID_DAYS);
  doc['customer'] = emptyCustomer();
  syncPlaceOfSupply(doc);
  doc['items'] = [blankLine()];
  doc['discount'] = { type: 'percent', value: '', basis: 'taxable' };
}
