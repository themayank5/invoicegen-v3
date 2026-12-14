/**
 * E-way bill help, the same rules as eway.js in the original app. The bill itself is made on the
 * government's portal: the app works out what the portal asks for, writes a file in the portal's
 * bulk-upload format and keeps the number the portal gave.
 */
import { taxModeOf } from './draft';
import { isoDate } from './format';
import { calc, round2 } from './invoice-calc';
import { InvoiceRecord } from './invoices';
import { checkGstin } from './validation';
import { STATES } from './values';

type Loose = Record<string, any>;

export const EWAY_KEY = 'gst_invoice_eway_v1';
export const EWAY_PORTAL_URL = 'https://ewaybillgst.gov.in/';
const DEFAULT_LIMIT = 50000;
const FILE_VERSION = '1.0.1118'; // the value used in the portal's own sample file
export const EWAY_MODES: [number, string][] = [[1, 'Road'], [2, 'Rail'], [3, 'Air'], [4, 'Ship / Road cum Ship'], [6, 'Metro Rail']];
/** The app's units as the portal's unit codes (the portal has no code for a crate). */
const UNITS: Record<string, string> = { nos: 'NOS', kg: 'KGS', gm: 'GMS', litre: 'LTR', metre: 'MTR', 'sq. metre': 'SQM', box: 'BOX', packet: 'PAC', set: 'SET', pair: 'PRS', dozen: 'DOZ', quintal: 'QTL', tonne: 'TON', bag: 'BAG', crate: 'OTH', bunch: 'BUN' };
const unitCode = (unit: unknown) => UNITS[String(unit || 'Nos').trim().toLowerCase()] || 'OTH';
/** The GST rates the portal's own table accepts. */
const IGST_RATES = [0, 0.1, 0.25, 1, 1.5, 3, 5, 12, 18, 28];

export function ewayLimit(raw: unknown): number {
  const limit = Number((raw as Loose | null)?.['limit']);
  return Number.isFinite(limit) && limit > 0 ? Math.round(limit) : DEFAULT_LIMIT;
}

const isService = (hsn: unknown) => /^99/.test(String(hsn ?? '').trim());
const portalDate = (iso: unknown) => {
  const p = String(iso || '').slice(0, 10).split('-');
  return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : '';
};
const plain = (value: unknown, max: number) => String(value ?? '').replace(/&/g, ' AND ').replace(/[^A-Za-z0-9 \-/.]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const address = (value: unknown, max: number) => String(value ?? '').replace(/[\r\n]+/g, ', ').replace(/[^A-Za-z0-9 @#\-/,&.]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const pincode = (addr: unknown) => String(addr || '').match(/\b(\d{6})\b(?!.*\b\d{6}\b)/)?.[1] ?? '';

/** The town: the last part of the address, ahead of a state name and the pincode. */
function placeOf(addr: unknown, stateCode: unknown): string {
  const parts = String(addr || '').replace(/\b\d{6}\b/g, '').split(',').map((p) => p.replace(/\d+/g, '').trim()).filter(Boolean);
  const states = STATES.map(([, name]) => name.toLowerCase());
  const last = () => parts[parts.length - 1].toLowerCase();
  // Delhi and Chandigarh are towns as well as states
  while (parts.length > 1 && states.includes(last()) && !['delhi', 'chandigarh'].includes(last())) parts.pop();
  return address(parts[parts.length - 1] || STATES.find(([code]) => code === stateCode)?.[1] || '', 50);
}

const named = (snapshot: Loose) => ((snapshot?.['items'] ?? []) as Loose[]).filter((i) => String(i['name'] || '').trim());
/** A line with a service code is left out: e-way bills are for goods. */
const hasGoodsLine = (snapshot: Loose) => named(snapshot).some((i) => !isService(i['hsn']));

export interface EwayLine { name: string; hsn: string; unit: string; qty: number; g: number; taxable: number }

/** Each goods line with the invoice discount taken off it (shared over the lines of its rate). */
function goodsLines(snapshot: Loose): EwayLine[] {
  const C = calc(snapshot);
  const rows = C.rows.map((r, i) => ({ r, i })).filter(({ r }) => r.filled && String(r.name || '').trim() && !isService(r.hsn));
  const slab: Record<string, number> = {};
  for (const r of C.rows) if (r.filled) slab[r.g] = round2((slab[r.g] || 0) + r.tx);
  const share: Record<string, number> = {}; // rate -> discount still to give
  for (const g of Object.keys(C.groups)) share[g] = round2(C.groups[g].discount || 0);
  const lastOfRate: Record<string, number> = {};
  rows.forEach(({ r }, k) => (lastOfRate[r.g] = k));
  return rows.map(({ r, i }, k) => {
    let cut = 0;
    if (share[r.g] > 0 && slab[r.g] > 0) {
      cut = k === lastOfRate[r.g] ? share[r.g] : round2((C.groups[r.g].discount! * r.tx) / slab[r.g]);
      share[r.g] = round2(share[r.g] - cut);
    }
    return { name: String(r.name), hsn: String(r.hsn || '').trim(), unit: (snapshot['items'][i]?.unit as string) || 'Nos', qty: r.q, g: r.g, taxable: round2(r.tx - cut) };
  });
}

export interface EwayDetails {
  fromPincode: string; fromPlace: string; toPincode: string; toPlace: string;
  mode: number; distance: string; vehicleNo: string; vehicleType: 'R' | 'O';
  transporterId: string; transporterName: string; transDocNo: string; transDocDate: string;
  send4: boolean; no: string; date: string;
}

/** What was saved on the invoice, over starting values taken from the invoice. */
export function ewayDetails(snapshot: Loose): EwayDetails {
  const customer: Loose = snapshot['customer'] || {};
  const to = customer['shipSame'] === false && String(customer['shipping'] || '').trim() ? customer['shipping'] : customer['billing'];
  return {
    fromPincode: pincode(snapshot['seller']?.addr), fromPlace: placeOf(snapshot['seller']?.addr, snapshot['seller']?.state),
    toPincode: pincode(to), toPlace: placeOf(to, snapshot['meta']?.pos),
    mode: 1, distance: '', vehicleNo: '', vehicleType: 'R', transporterId: '', transporterName: '', transDocNo: '', transDocDate: '',
    send4: false, no: '', date: '', ...snapshot['eway'],
  };
}

const vehicleOk = (v: string) => /^[A-Z]{2}[0-9]{1,3}[A-Z]{0,3}[0-9]{4}$/.test(v) || /^(DF|TR|BP|NP)[A-Z0-9]{6}$/.test(v) || /^[A-Z]{3}[0-9]{4}$/.test(v);

export interface EwayBuilt { bill: Loose; problems: string[]; warnings: string[]; lines: EwayLine[]; details: EwayDetails; total: number }

/** One bill of the portal file. Problems stop the file; warnings only tell. */
export function ewayBuild(record: InvoiceRecord): EwayBuilt {
  const snapshot = record.snapshot as Loose;
  const problems: string[] = [], warnings: string[] = [];
  const d = ewayDetails(snapshot);
  const seller: Loose = snapshot['seller'] || {}, customer: Loose = snapshot['customer'] || {}, meta: Loose = snapshot['meta'] || {};
  const figures = calc(snapshot);
  const lines = goodsLines(snapshot);
  const docNo = String(record.invoiceNo || meta['no'] || '').trim();
  const gstin = String(seller['gstin'] || '').trim().toUpperCase();
  if (!gstin || checkGstin(gstin).status === 'error') problems.push('Your GSTIN is missing or not valid (Seller Info).');
  if (!docNo) problems.push('The invoice has no number yet.');
  else if (docNo.length > 16) problems.push(`The invoice number ${docNo} is longer than the portal's 16 characters.`);
  if (!/^[A-Za-z0-9/\-.]+$/.test(docNo)) problems.push('The invoice number has a character the portal does not accept.');
  if (!lines.length) problems.push('The invoice has no goods (a line with a service code is left out).');
  if (!/^\d{6}$/.test(String(d.fromPincode))) problems.push('Enter the pincode of the place the goods go from.');
  if (!/^\d{6}$/.test(String(d.toPincode))) problems.push('Enter the pincode of the place the goods go to.');
  const distance = Number(d.distance);
  if (String(d.distance).trim() === '' || !Number.isFinite(distance) || distance < 0) problems.push('Enter the distance in km.');
  else if (distance > 4000) problems.push('The distance cannot be more than 4000 km.');
  const mode = Number(d.mode) || 1;
  const vehicle = String(d.vehicleNo || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const transporter = String(d.transporterId || '').trim().toUpperCase();
  if (mode === 1) {
    if (!vehicle && !transporter) problems.push("For road transport enter the vehicle number, or the transporter's ID.");
    if (vehicle && !vehicleOk(vehicle)) problems.push(`The vehicle number ${vehicle} does not look right (for example KA12AB1234).`);
  } else if (!String(d.transDocNo || '').trim() || !String(d.transDocDate || '').trim()) problems.push('For rail, air or ship enter the transport document number and its date.');
  if (transporter && checkGstin(transporter).status === 'error') problems.push('The transporter ID is not a valid GSTIN.');
  if (String(meta['date'] || '') > isoDate()) problems.push('The invoice date is in the future.');
  lines.forEach((l, i) => {
    const n = i + 1;
    if (!l.hsn) problems.push(`Item ${n} (${l.name}) has no HSN code.`);
    else if (!/^\d+$/.test(l.hsn)) problems.push(`The HSN of item ${n} (${l.name}) must be numbers only.`);
    else if (l.hsn.length !== 4 && l.hsn.length !== 8) {
      if (d.send4 && l.hsn.length >= 4) warnings.push(`Item ${n} (${l.name}): only the first 4 digits of its HSN (${l.hsn}) are sent.`);
      else warnings.push(`Item ${n} (${l.name}): the portal's format lists 4 or 8 digits for an HSN, and this one has ${l.hsn.length}. Check it before you upload.`);
    }
    if (!(l.qty > 0)) problems.push(`Item ${n} (${l.name}) has no quantity.`);
    if (!IGST_RATES.includes(l.g)) warnings.push(`Item ${n} (${l.name}): the portal's rate table does not list ${l.g}% GST. It may refuse this item.`);
  });
  const leftOut = named(snapshot).some((i) => isService(i['hsn']));
  if (leftOut) warnings.push('Lines with a service code are left out of the file.');
  if ([seller['name'], customer['name']].filter(Boolean).some((n) => plain(n, 100) !== String(n).trim())) warnings.push('A name has characters the portal does not accept (for example &). They are changed in the file.');

  const toGstin = String(customer['gstin'] || '').trim().toUpperCase() || 'URP';
  const posCode = Number(meta['pos']) || Number(toGstin.slice(0, 2)) || Number(seller['state']);
  const taxable = round2(lines.reduce((a, l) => a + l.taxable, 0));
  const byRate: Record<string, number> = {}; // the tax on the goods only, rate by rate
  for (const l of lines) byRate[l.g] = round2((byRate[l.g] || 0) + l.taxable);
  const tax = figures.mode === 'none' ? 0 : round2(Object.entries(byRate).reduce((a, [g, base]) => a + round2((base * Number(g)) / 100), 0));
  const intra = figures.intra;
  const cg = intra ? round2(tax / 2) : 0, sg = intra ? round2(tax - cg) : 0, ig = intra ? 0 : tax;
  // the invoice's round-off goes in "other charges", unless a service line is left out of the file
  const total = round2(Number(figures.total) || 0);
  const gap = round2(total - round2(taxable + cg + sg + ig));
  const heaviest = lines.slice().sort((a, b) => b.taxable - a.taxable)[0];
  const hsnOf = (l: EwayLine | undefined) => (d.send4 && l && /^\d{6,7}$/.test(l.hsn) ? l.hsn.slice(0, 4) : l ? l.hsn : '');
  const bill = {
    userGstin: gstin, supplyType: 'O', subSupplyType: 1, subSupplyDesc: '', docType: taxModeOf(seller) === 'gst' ? 'INV' : 'BIL', docNo, docDate: portalDate(meta['date'] || record.invoiceDate), transType: 1,
    fromGstin: gstin, fromTrdName: plain(seller['name'], 100), fromAddr1: address(String(seller['addr'] || '').replace(/\b\d{6}\b/g, ''), 120), fromAddr2: '',
    fromPlace: address(d.fromPlace, 50), fromPincode: Number(d.fromPincode) || 0, fromStateCode: Number(seller['state']) || 0, actualFromStateCode: Number(seller['state']) || 0,
    toGstin, toTrdName: plain(customer['name'], 100), toAddr1: address(String(customer['billing'] || '').replace(/\b\d{6}\b/g, ''), 120), toAddr2: '',
    toPlace: address(d.toPlace, 50), toPincode: Number(d.toPincode) || 0, toStateCode: posCode || 0, actualToStateCode: posCode || 0,
    totalValue: taxable, cgstValue: cg, sgstValue: sg, igstValue: ig, cessValue: 0, TotNonAdvolVal: 0, OthValue: !leftOut && Math.abs(gap) <= 2 ? gap : 0, totInvValue: total,
    transMode: mode, transDistance: Number.isFinite(distance) ? distance : 0, transporterName: plain(d.transporterName, 25), transporterId: transporter,
    transDocNo: String(d.transDocNo || '').trim(), transDocDate: d.transDocDate ? portalDate(d.transDocDate) : '', vehicleNo: vehicle, vehicleType: d.vehicleType === 'O' ? 'O' : 'R',
    mainHsnCode: hsnOf(heaviest),
    itemList: lines.map((l, i) => ({
      itemNo: i + 1, productName: plain(l.name, 100), productDesc: plain(l.name, 100), hsnCode: hsnOf(l), quantity: l.qty,
      qtyUnit: unitCode(l.unit), taxableAmount: l.taxable,
      sgstRate: intra ? l.g / 2 : 0, cgstRate: intra ? l.g / 2 : 0, igstRate: intra ? 0 : l.g, cessRate: 0, cessNonAdvol: 0,
    })),
  };
  return { bill, problems, warnings, lines, details: d, total };
}

export function ewayBuildSafe(record: InvoiceRecord): EwayBuilt {
  try {
    return ewayBuild(record);
  } catch {
    return { bill: {}, problems: ['This invoice could not be read.'], warnings: [], lines: [], details: ewayDetails({}), total: 0 };
  }
}

export const ewayFileText = (bills: Loose[]): string => JSON.stringify({ version: FILE_VERSION, billLists: bills }, null, 2);
export function ewayFileName(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `eway-bills-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}.json`;
}

/** The text copied for typing into the portal. */
export function ewaySummary({ bill: b, lines }: EwayBuilt, invoiceNo: string): string {
  const money = (n: number) => Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return [
    `E-way bill details for ${invoiceNo || 'this invoice'} dated ${b['docDate']}`,
    `Supply: Outward, Supply | Document: ${b['docType'] === 'INV' ? 'Tax Invoice' : 'Bill of Supply'} ${b['docNo']} | Transaction: Regular`,
    `From: ${b['fromTrdName']}, GSTIN ${b['fromGstin']}, ${b['fromAddr1']}, ${b['fromPlace']} ${b['fromPincode']} (state ${b['fromStateCode']})`,
    `To: ${b['toTrdName']}, GSTIN ${b['toGstin']}, ${b['toAddr1']}, ${b['toPlace']} ${b['toPincode']} (state ${b['toStateCode']})`,
    `Taxable value ${money(b['totalValue'])} | CGST ${money(b['cgstValue'])} | SGST ${money(b['sgstValue'])} | IGST ${money(b['igstValue'])} | Invoice value ${money(b['totInvValue'])}`,
    'Goods:',
    ...lines.map((l, i) => `${i + 1}. ${l.name} | HSN ${l.hsn || '-'} | ${l.qty} ${l.unit} (${unitCode(l.unit)}) | taxable ${money(l.taxable)} | GST ${l.g}%`),
    `Transport: ${(EWAY_MODES.find((m) => m[0] === b['transMode']) ?? EWAY_MODES[0])[1]}, ${b['transDistance']} km${b['vehicleNo'] ? `, vehicle ${b['vehicleNo']}${b['vehicleType'] === 'O' ? ' (over dimensional cargo)' : ''}` : ''}${b['transporterId'] ? `, transporter ${b['transporterId']}${b['transporterName'] ? ' ' + b['transporterName'] : ''}` : ''}${b['transDocNo'] ? `, document ${b['transDocNo']} ${b['transDocDate']}` : ''}`,
  ].join('\n');
}

/** The value that counts for the limit: the total with tax, less exempt goods on a mixed bill (Rule 138). */
function consignmentValue(snapshot: Loose, total: number): number {
  const items = named(snapshot);
  if (!(items.some((i) => !+i['gst']) && items.some((i) => +i['gst'] > 0))) return total;
  const C = calc(snapshot);
  const exempt = round2(C.rows.filter((r) => r.filled && r.g === 0).reduce((a, r) => a + r.tx, 0) - (C.groups['0']?.discount || 0));
  return exempt > 0 ? round2(total - exempt) : total;
}

export type EwayState = 'done' | 'needed' | 'below' | '';
/** '' when it is not a saved invoice with goods from a seller with a GSTIN. */
/** An invoice still being made that may need an e-way bill. */
export function mayNeedEway(doc: Loose, total: number, limit: number): boolean {
  if (doc['docType'] && doc['docType'] !== 'invoice') return false;
  if (!String(doc['seller']?.gstin || '').trim()) return false;
  return hasGoodsLine(doc) && consignmentValue(doc, total) > limit;
}

export function ewayState(record: InvoiceRecord, limit: number): EwayState {
  const snapshot = record.snapshot as Loose;
  if (record.status !== 'saved' || !hasGoodsLine(snapshot) || !String(snapshot['seller']?.gstin || '').trim()) return '';
  if (snapshot['eway']?.no) return 'done';
  return consignmentValue(snapshot, Number(record.total)) > limit ? 'needed' : 'below';
}

export type EwayFilter = 'needed' | 'done' | 'below';
export const EWAY_FILTERS: [EwayFilter, string][] = [['needed', 'Needs an e-way bill'], ['done', 'Done'], ['below', 'Below the limit (may still need one)']];
