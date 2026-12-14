/**
 * GSTR-1: the sales of one month or quarter arranged the way the return asks for them,
 * with the problems to fix first. The same rules as the original app (gstr1.js).
 */
import { taxModeOf, taxModeRaw } from './draft';
import { isoDate, rupees, shortDate } from './format';
import type { Code, Codes } from './hsn';
import { isCancelled, isNote } from './invoice-list';
import { InvoiceRecord } from './invoices';
import { netFactor } from './ledger';
import { parseNumber } from './numbering';
import { checkGstin } from './validation';
import { STATES, money2, normalizeState } from './values';

type Loose = Record<string, any>;

export type ZeroType = 'nil' | 'exempt' | 'nongst';
export const ZERO_TYPES: readonly (readonly [ZeroType, string])[] = [['nil', 'Nil-rated'], ['exempt', 'Exempt'], ['nongst', 'Non-GST']];

export interface Gstr1Settings {
  frequency: string;
  bigTurnover: boolean;
  everBig?: boolean;
  zero?: unknown; // item name -> ZeroType
  filed?: unknown; // period ids
}

export const EINVOICE_WARNING = 'If your turnover was above ₹5 crore in any year since 2017-18, GST needs e-invoicing: each invoice to a registered business must be reported to the government e-invoice portal to get an IRN. InvoiceGen cannot do this. Use the government e-invoice portal or your accountant, and do not rely on InvoiceGen invoices alone.';

export interface Period { id: string; from: string; to: string; label: string }

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const RETURN_STATUSES = ['saved', 'cancelled', 'creditnote', 'debitnote'];
export const RATES = [0, 0.1, 0.25, 1, 1.5, 3, 5, 6, 7.5, 12, 18, 28, 40];
/** The app's units as GST "unit quantity codes". */
const UQC: Record<string, string> = {
  nos: 'NOS', kg: 'KGS', gm: 'GMS', litre: 'LTR', metre: 'MTR', 'sq. metre': 'SQM', box: 'BOX', packet: 'PAC',
  set: 'SET', pair: 'PRS', dozen: 'DOZ', quintal: 'QTL', tonne: 'TON', bag: 'BAG', bunch: 'BUN',
};
/** Quarterly GSTR-3B is due on the 22nd in these states and on the 24th in the others. */
const STATES_DUE_ON_22 = ['22', '23', '24', '26', '27', '29', '30', '31', '32', '33', '34', '35', '36', '37'];
const pad = (n: number) => String(n).padStart(2, '0');

export const filedPeriods = (settings: Gstr1Settings): string[] => (Array.isArray(settings.filed) ? (settings.filed as string[]) : []);

export function periodOf(id: string): Period {
  const [kind, value] = id.split(':');
  if (kind === 'M') {
    const [y, m] = value.split('-').map(Number);
    return { id, from: `${value}-01`, to: `${value}-${pad(new Date(y, m, 0).getDate())}`, label: `${MONTHS[m - 1]} ${y}` };
  }
  const [fy, q] = value.split('-').map(Number);
  const start = 3 + (q - 1) * 3; // April = 3
  const from = new Date(fy, start, 1), to = new Date(fy, start + 3, 0);
  return { id, from: isoDate(from), to: isoDate(to), label: `${MONTHS[from.getMonth()]}–${MONTHS[to.getMonth()]} ${to.getFullYear()} (Q${q}, FY ${fy}-${String(fy + 1).slice(2)})` };
}

/** Newest first, from the current period back to the oldest saved document. */
export function periodList(invoices: readonly InvoiceRecord[], settings: Gstr1Settings, today = isoDate()): Period[] {
  const dates = invoices.filter((r) => RETURN_STATUSES.includes(r.status))
    .map((r) => String(r.invoiceDate || '').slice(0, 10)).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  const first = dates[0] && dates[0] < today ? dates[0] : today;
  const out: Period[] = [];
  const seen = new Set<string>();
  let y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7));
  const id = () => (settings.frequency === 'quarterly'
    ? `Q:${m >= 4 ? y : y - 1}-${m >= 4 ? Math.floor((m - 4) / 3) + 1 : 4}`
    : `M:${y}-${pad(m)}`);
  const add = () => { const next = id(); if (!seen.has(next)) { seen.add(next); out.push(periodOf(next)); } };
  const back = () => { if (--m === 0) { m = 12; y--; } };
  for (let i = 0; i < 120; i++) {
    add();
    if (`${y}-${pad(m)}` <= first.slice(0, 7)) break;
    back();
  }
  if (out.length < 2) { back(); add(); } // always offer the period just finished
  return out;
}

/** The usual due date of a period's return; it can be changed by notification. */
export function dueDate(period: Period, form: 'GSTR-1' | 'GSTR-3B', settings: Gstr1Settings, state: string): string {
  const [y, m] = period.to.slice(0, 7).split('-').map(Number);
  const monthly = settings.frequency !== 'quarterly';
  const day = form === 'GSTR-1' ? (monthly ? 11 : 13) : monthly ? 20 : STATES_DUE_ON_22.includes(state) ? 22 : 24;
  return `${m === 12 ? y + 1 : y}-${pad(m === 12 ? 1 : m + 1)}-${pad(day)}`;
}

/* ---------- the figures ---------- */

export interface Money { taxable: number; igst: number; cgst: number; sgst: number }
export type RateLine = Money & { rate: number };
export interface Doc {
  record: InvoiceRecord; no: string; date: string; name: string; gstin: string; pos: string; inter: boolean; value: number; rates: RateLine[];
}
export type NoteDoc = Doc & { against: string; reason: string; noteType: 'C' | 'D' };
export type SmallRow = Money & { pos: string; inter: boolean; rate: number };
export interface NilRow { supply: string; to: string; nil: number; exempt: number; nongst: number; unknown: number }
export type HsnRow = Money & { hsn: string; description: string; uqc: string; rate: number; qty: number; value: number };
export interface DocsRow { type: string; from: string; to: string; total: number; cancelled: number; net: number }
export interface ZeroItem { key: string; name: string; type: ZeroType | ''; taxable: number }
export interface Problem { level: 'error' | 'warning'; text: string; view?: InvoiceRecord; edit?: 'seller' }
export type Totals = Money & { invoices: number; creditNotes: number; debitNotes: number; cancelled: number };

export interface ReturnData {
  period: Period;
  gstins: string[];
  /** The GSTIN picked, when the invoices carry more than one. */
  chosen: string;
  sellerGstin: string;
  empty: boolean;
  b2b: Doc[]; b2cl: Doc[]; b2cs: SmallRow[]; cdnr: NoteDoc[]; cdnur: NoteDoc[]; nil: NilRow[];
  hsnb2b: HsnRow[]; hsnb2c: HsnRow[]; docs: DocsRow[];
  problems: Problem[];
  zeroItems: ZeroItem[];
  totals: Totals;
}

export const SECTIONS = [
  ['b2b', 'B2B', 'Table 4', 'Invoices to customers with a GSTIN'],
  ['b2cl', 'B2C Large', 'Table 5', 'Other-state sales to customers without a GSTIN, above ₹1 lakh each'],
  ['b2cs', 'B2C Small', 'Table 7', 'All other sales without a GSTIN, added up by state and rate (after their credit notes)'],
  ['cdnr', 'Credit / debit notes (registered)', 'Table 9B', 'Credit and debit notes to customers with a GSTIN'],
  ['cdnur', 'Credit / debit notes (unregistered)', 'Table 9B', 'Credit and debit notes for B2C Large invoices; other unregistered ones are added to or taken off B2C Small'],
  ['nil', 'Nil-rated, exempt, non-GST', 'Table 8', 'Sales at 0%'],
  ['hsnb2b', 'HSN summary: B2B', 'Table 12', 'Goods and services sold to registered customers, by HSN code'],
  ['hsnb2c', 'HSN summary: B2C', 'Table 12', 'Goods and services sold to unregistered customers, by HSN code'],
  ['docs', 'Documents issued', 'Table 13', 'Compulsory since the May 2025 return. Invoices, credit notes and debit notes each have their own rows, with cancelled ones'],
] as const;
export type SectionKey = (typeof SECTIONS)[number][0];

export const gst = (o: { igst?: number; cgst?: number; sgst?: number }) => money2((o.igst || 0) + (o.cgst || 0) + (o.sgst || 0));
export const signedMoney = (v: number) => (v < 0 ? `−${rupees(-v)}` : rupees(v));
export const stateName = (code: string) => STATES.find(([c]) => c === code)?.[1] || code;

export interface Figures { count: number; unit: string; taxable: number; gst: number; cancelled: number }

/** Count, taxable value and GST shown on a section's card. */
export function sectionFigures(data: ReturnData, key: SectionKey): Figures {
  const sum = <T>(list: readonly T[], of: (row: T) => number) => list.reduce((a, r) => a + of(r), 0);
  if (key === 'b2b' || key === 'b2cl' || key === 'cdnr' || key === 'cdnur') {
    const rows: Doc[] = data[key], all = rows.flatMap((r) => r.rates);
    return { count: rows.length, unit: key.startsWith('cdn') ? 'note' : 'invoice', taxable: money2(sum(all, (r) => r.taxable)), gst: money2(sum(all, gst)), cancelled: 0 };
  }
  if (key === 'nil') return { count: data.nil.length, unit: 'row', taxable: money2(sum(data.nil, (r) => r.nil + r.exempt + r.nongst + r.unknown)), gst: 0, cancelled: 0 };
  if (key === 'docs') return { count: sum(data.docs, (r) => r.total), unit: 'number', cancelled: sum(data.docs, (r) => r.cancelled), taxable: 0, gst: 0 };
  const rows: (SmallRow | HsnRow)[] = data[key];
  return { count: rows.length, unit: 'row', taxable: money2(sum(rows, (r) => r.taxable)), gst: money2(sum(rows, gst)), cancelled: 0 };
}

const sellerOf = (r: InvoiceRecord): Loose => (r.snapshot as Loose)['seller'] ?? {};
const gstinOf = (party: Loose | undefined) => String(party?.['gstin'] || '').trim().toUpperCase();
const RENAMED = / \((rate difference|discount after sale|adjustment|additional charge)\)$/;

/**
 * A GST seller's sales are in GSTR-1, and so are the "No tax" sales of a seller who has a GSTIN
 * (exempt supplies still go in Table 8). A composition seller files other returns.
 */
const inReturn = (seller: Loose) => taxModeOf(seller) === 'gst'
  || (taxModeOf(seller) === 'none' && taxModeRaw(seller) !== 'composition' && Boolean(gstinOf(seller)));

const threshold = (date: string) => (date >= '2024-08-01' ? 100000 : 250000); // B2C Large limit
const interState = (r: InvoiceRecord) => {
  const own = normalizeState(sellerOf(r)['state']), pos = normalizeState((r.snapshot as Loose)['meta']?.['pos']);
  return Boolean(own && pos && own !== pos);
};

/* A credit note can cut the tax only if declared by 30 November after the financial year of the invoice (section 34(2)). */
const deadlineYear = (date: string) => (Number(date.slice(5, 7)) >= 4 ? Number(date.slice(0, 4)) + 1 : Number(date.slice(0, 4)));
const noteIsLate = (invoiceDate: string, noteDate: string) => /^\d{4}-\d{2}-\d{2}/.test(invoiceDate) && noteDate.slice(0, 10) > `${deadlineYear(invoiceDate)}-11-30`;

interface Line { name: string; hsn: string; unit: string; qty: number; g: number; taxable: number; tax: number }

/** Lines with taxable value and GST, after the bill discount. */
function linesOf(invoices: readonly InvoiceRecord[], record: InvoiceRecord): Line[] {
  const snap = record.snapshot as Loose, incl = snap['priceMode'] === 'incl', factor = netFactor(record.snapshot);
  const original = isNote(record) ? invoices.find((r) => r.invoiceNo === (snap['creditNote'] || snap['debitNote'])?.['against']) : undefined;
  return ((snap['items'] as Loose[] | undefined) ?? []).filter((l) => String(l['name'] || '').trim() || +l['rate']).map((l) => {
    const g = taxModeOf(snap['seller']) === 'gst' ? +l['gst'] || 0 : 0;
    const qty = +l['qty'] || 0, base = Math.max(0, (+l['rate'] || 0) * qty - (+l['disc'] || 0));
    const taxable = (incl ? base / (1 + g / 100) : base) * factor;
    // money only, no goods moved: a debit note, or a credit note that is not a return
    const adjustment = record.status === 'debitnote' || (record.status === 'creditnote' && snap['creditNote']?.['mode'] !== 'return');
    const unit = String(l['unit'] || (original?.snapshot as Loose | undefined)?.['items']?.[l['cnLine']]?.['unit'] || 'Nos');
    return {
      name: String(l['name'] || '').replace(RENAMED, '').trim() || '(no name)', hsn: String(l['hsn'] || '').trim(),
      unit, qty: adjustment ? 0 : qty, g, taxable, tax: taxable * g / 100,
    };
  });
}

const blank = (): Money => ({ taxable: 0, igst: 0, cgst: 0, sgst: 0 });
function add(target: Money, taxable: number, tax: number, inter: boolean, sign = 1): void {
  target.taxable += sign * taxable;
  if (inter) target.igst += sign * tax;
  else { target.cgst += sign * tax / 2; target.sgst += sign * tax / 2; }
}
function rounded<T extends object>(o: T): T {
  const row = o as Loose;
  for (const k of ['taxable', 'igst', 'cgst', 'sgst', 'value', 'qty']) if (k in row) row[k] = money2(row[k]);
  return o;
}

/* ---------- HSN/SAC codes against the GST portal's own list ---------- */

const known = new WeakMap<Codes, Set<string>>();
function isKnown(codes: Codes, code: string): boolean {
  let set = known.get(codes);
  if (!set) known.set(codes, (set = new Set([...codes.hsn, ...codes.sac].map((r) => r.c))));
  return set.has(code);
}

/** What a code means, with the line above it when its own words are only "Other" or very short. */
function codeWords(codes: Codes, item: Code): string {
  if (item.sac) return item.d;
  if (item.d.length >= 18 && !/^other\b/i.test(item.d)) return item.d;
  for (let n = item.c.length - 1; n >= 2; n--) {
    const parent = codes.byCode.get(item.c.slice(0, n));
    if (parent && parent.d.length > 6) {
      const up = parent.d.replace(/\s*:\s*$/, '');
      return item.d + ' — ' + (up.length > 80 ? up.slice(0, 80) + '…' : up);
    }
  }
  return item.d;
}

/** Up to three real codes close to a wrong one: those sharing all but its last digit, then its first four. */
function codesNear(codes: Codes, code: string): string[] {
  for (const prefix of [code.slice(0, -1), code.slice(0, 4)]) {
    if (prefix.length < 4) continue;
    const near = codes.hsn.filter((r) => r.c.startsWith(prefix) && r.c.length >= Math.min(code.length, 6));
    near.sort((a, b) => Math.abs(a.c.length - code.length) - Math.abs(b.c.length - code.length) || a.c.localeCompare(b.c));
    if (near.length) {
      return near.slice(0, 3).map((r) => {
        const d = codeWords(codes, r).replace(/\s+/g, ' ').replace(/\s+,/g, ',').replace(/\s*:\s*(—|$)/, ' $1').trim();
        return `${r.c} (${d.length > 60 ? d.slice(0, 60) + '…' : d})`;
      });
    }
  }
  return [];
}

/* ---------- the return for one period ---------- */

/**
 * `invoices` are all the saved documents. `codes` is the official HSN/SAC list;
 * until it has loaded the codes are not looked up.
 */
export function returnData(invoices: readonly InvoiceRecord[], period: Period, settings: Gstr1Settings, codes: Codes | null, gstin = ''): ReturnData {
  const documents = invoices.filter((r) => {
    const date = String(r.invoiceDate || '').slice(0, 10);
    return RETURN_STATUSES.includes(r.status) && date >= period.from && date <= period.to && inReturn(sellerOf(r));
  });
  const gstins = [...new Set(documents.map((r) => gstinOf(sellerOf(r))).filter(Boolean))].sort();
  const chosen = gstins.length > 1 ? (gstins.includes(gstin) ? gstin : gstins[0]) : '';
  const mine = documents.filter((r) => !chosen || gstinOf(sellerOf(r)) === chosen);
  const sellerGstin = chosen || gstins[0] || '';

  const b2b: Doc[] = [], b2cl: Doc[] = [], cdnr: NoteDoc[] = [], cdnur: NoteDoc[] = [];
  const b2cs = new Map<string, SmallRow>(), nil = new Map<string, NilRow>(), zeroItems = new Map<string, ZeroItem>();
  const hsn = { b2b: new Map<string, HsnRow>(), b2c: new Map<string, HsnRow>() };
  const problems: Problem[] = [], seen = new Set<string>();
  const problem = (level: Problem['level'], text: string, extra: Partial<Problem> = {}) => {
    const key = `${level}|${text}`;
    if (!seen.has(key)) { seen.add(key); problems.push({ level, text, ...extra }); }
  };
  const totals: Totals = { ...blank(), invoices: 0, creditNotes: 0, debitNotes: 0, cancelled: 0 };
  const big = settings.bigTurnover;
  const zeroTypes = (settings.zero && typeof settings.zero === 'object' ? settings.zero : {}) as Record<string, ZeroType>;

  const data = { period, gstins, chosen, sellerGstin, b2b, b2cl, cdnr, cdnur, problems };
  if (!mine.length) return { ...data, empty: true, b2cs: [], nil: [], hsnb2b: [], hsnb2c: [], docs: [], zeroItems: [], totals };

  if (!sellerGstin) problem('error', 'Your business GSTIN is missing on these invoices. Add it in Seller Info; GSTR-1 is filed for a GSTIN.', { edit: 'seller' });
  else if (checkGstin(sellerGstin).status === 'error') problem('error', `Your business GSTIN ${sellerGstin} is not valid. Correct it in Seller Info.`, { edit: 'seller' });
  if (!chosen && sellerGstin) {
    for (const r of mine.filter((r) => !gstinOf(sellerOf(r)))) problem('error', `${r.invoiceNo || 'A document without a number'} has no business GSTIN on it.`, { view: r });
  }

  const numbers = new Set<string>();
  for (const r of mine) {
    const no = String(r.invoiceNo || '').trim();
    const word = r.status === 'creditnote' ? 'Credit note' : r.status === 'debitnote' ? 'Debit note' : 'Invoice';
    if (!no) { problem('error', `${word === 'Invoice' ? 'An invoice' : `A ${word.toLowerCase()}`} dated ${shortDate(r.invoiceDate)} has no number.`, { view: r }); continue; }
    if (no.length > 16) problem('error', `${word} number ${no} is longer than 16 characters, which GST does not accept. Use a shorter prefix.`, { view: r });
    if (!/^[A-Za-z0-9/-]+$/.test(no)) problem('error', `${word} number ${no} has characters GST does not accept. Only letters, numbers, / and - are allowed.`, { view: r });
    if (numbers.has(no.toLowerCase())) problem('error', `${no} is used more than once.`, { view: r });
    numbers.add(no.toLowerCase());
  }

  for (const r of mine) {
    if (isCancelled(r)) { totals.cancelled++; continue; }
    const snap = r.snapshot as Loose;
    const isDebit = r.status === 'debitnote', note = r.status === 'creditnote' || isDebit;
    const sign = r.status === 'creditnote' ? -1 : 1; // a debit note adds, a credit note takes off
    const info: Loose = snap['creditNote'] || snap['debitNote'] || {}, noteWord = isDebit ? 'Debit note' : 'Credit note';
    const buyer = gstinOf(snap['customer']), registered = Boolean(buyer);
    const pos = normalizeState(snap['meta']?.['pos']), inter = interState(r);
    const original = note ? invoices.find((x) => x.invoiceNo === info['against'] && !isNote(x)) : undefined;
    if (isDebit) totals.debitNotes++; else if (note) totals.creditNotes++; else totals.invoices++;
    const againstDate = String(info['againstDate'] || original?.invoiceDate || '');
    if (r.status === 'creditnote' && noteIsLate(againstDate, String(r.invoiceDate || ''))) problem('warning', `Credit note ${r.invoiceNo} is dated after 30 November ${deadlineYear(againstDate)}, the last date for a credit note against invoice ${info['against'] || ''} (section 34(2)). After that date it cannot reduce your tax. Ask your accountant before filing it.`, { view: r });
    if (r.status === 'creditnote' && info['taxReturned'] === 'no') problem('warning', `Credit note ${r.invoiceNo} is to a buyer without a GSTIN and the GST was not given back to the buyer. Then it cannot reduce your tax (section 34(2)). Ask your accountant how to report it.`, { view: r });
    if (note && !original) problem('warning', `${noteWord} ${r.invoiceNo} refers to invoice ${info['against'] || '(none)'}, which is not in your records.`, { view: r });
    if (registered && checkGstin(buyer).status === 'error') problem('error', `${r.invoiceNo}: the customer GSTIN ${buyer} is not valid.`, { view: r });
    if (!pos) problem('error', `${r.invoiceNo} has no place of supply, so its state and tax type are unknown.`, { view: r });

    const rates = new Map<number, RateLine>();
    for (const line of linesOf(invoices, r)) {
      if (!RATES.includes(line.g)) problem('error', `${r.invoiceNo}: ${line.g}% on ${line.name} is not a GST rate the tool accepts.`, { view: r });
      add(totals, line.taxable, line.tax, inter, sign);
      if (line.g > 0) {
        const e = rates.get(line.g) ?? { rate: line.g, ...blank() };
        add(e, line.taxable, line.tax, inter);
        rates.set(line.g, e);
      } else if (line.taxable) {
        const key = line.name.replace(RENAMED, '').trim().toLowerCase();
        const type = zeroTypes[key] || '';
        const z = zeroItems.get(key) ?? { key, name: line.name, type, taxable: 0 };
        z.taxable += sign * line.taxable;
        zeroItems.set(key, z);
        const supply = inter ? 'Inter-state' : 'Intra-state', to = registered ? 'Registered' : 'Unregistered';
        const row = nil.get(`${supply}|${to}`) ?? { supply, to, nil: 0, exempt: 0, nongst: 0, unknown: 0 };
        row[type || 'unknown'] += sign * line.taxable;
        nil.set(`${supply}|${to}`, row);
      }

      // HSN summary
      const side = registered ? 'b2b' : 'b2c';
      const service = /^99/.test(line.hsn);
      const uqc = service ? 'NA' : UQC[line.unit.trim().toLowerCase()] || 'OTH';
      if (!service && uqc === 'OTH') problem('warning', `${r.invoiceNo}: the unit “${line.unit}” of ${line.name} has no GST unit code, so it is shown as OTH.`, { view: r });
      // a code is needed for sales to a GSTIN, or with a turnover above ₹5 crore (then 6 digits)
      const need = big ? 6 : 4;
      const strict = registered || big;
      if (!line.hsn) problem(strict ? 'error' : 'warning', `${r.invoiceNo}: ${line.name} has no HSN/SAC code${strict ? '' : ' (optional for sales without a GSTIN)'}.`, { view: r });
      else if (!/^\d+$/.test(line.hsn) || line.hsn.length < need) problem(strict ? 'error' : 'warning', `${r.invoiceNo}: the HSN/SAC ${line.hsn} of ${line.name} needs at least ${need} digits.`, { view: r });
      else if (codes && !isKnown(codes, line.hsn)) {
        const near = codesNear(codes, line.hsn);
        problem('error', `${r.invoiceNo}: the HSN/SAC ${line.hsn} of ${line.name} is not in the GST HSN list. The GST tool and portal reject it.${near.length ? ` Closest codes: ${near.join(', ')}.` : ''} Correct the code in Item Details. This invoice is already saved, so cancel it and make it again with the right code, or ask your accountant.`, { view: r });
      }
      const hKey = `${line.hsn}|${uqc}|${line.g}`;
      const h = hsn[side].get(hKey) ?? { hsn: line.hsn, description: line.name, uqc, rate: line.g, qty: 0, value: 0, ...blank() };
      h.qty += service ? 0 : sign * line.qty;
      h.value += sign * (line.taxable + line.tax);
      add(h, line.taxable, line.tax, inter, sign);
      hsn[side].set(hKey, h);
    }

    const rateRows = [...rates.values()].sort((a, b) => a.rate - b.rate).map(rounded);
    const doc: Doc = { record: r, no: r.invoiceNo, date: r.invoiceDate, name: r.customerName || '(no customer)', gstin: buyer, pos, inter, value: money2(r.total), rates: rateRows };
    const addSmall = () => {
      for (const row of rateRows) {
        const key = `${pos}|${row.rate}`;
        const e = b2cs.get(key) ?? { pos, inter, rate: row.rate, ...blank() };
        for (const k of ['taxable', 'igst', 'cgst', 'sgst'] as const) e[k] += sign * row[k];
        b2cs.set(key, e);
      }
    };
    if (!rateRows.length) continue; // only 0% lines: they are in the nil / exempt table
    if (!note) {
      if (registered) b2b.push(doc);
      else if (inter && doc.value > threshold(r.invoiceDate)) b2cl.push(doc);
      else addSmall();
    } else {
      const noteDoc: NoteDoc = { ...doc, against: String(info['against'] || ''), reason: String(info['reasonText'] || ''), noteType: isDebit ? 'D' : 'C' };
      if (registered) cdnr.push(noteDoc);
      else if (original && !gstinOf((original.snapshot as Loose)['customer']) && interState(original) && money2(original.total) > threshold(original.invoiceDate)) cdnur.push(noteDoc);
      else addSmall();
    }
  }

  // 0% items still to be classified
  const zeroList = [...zeroItems.values()].map(rounded).sort((a, b) => a.name.localeCompare(b.name));
  const unmarked = zeroList.filter((z) => !z.type).length;
  if (unmarked) problem('error', `${unmarked} item${unmarked === 1 ? '' : 's'} sold at 0% ${unmarked === 1 ? 'is' : 'are'} not marked as nil-rated, exempt or non-GST. Mark ${unmarked === 1 ? 'it' : 'them'} below.`);

  // documents issued: per number series, first to last, with cancelled and missing numbers
  const series = new Map<string, { type: string; parsed: boolean; items: { no: string; seq: number; cancelled: boolean }[] }>();
  for (const r of mine) {
    const parsed = parseNumber(r.invoiceNo);
    const type = r.status === 'creditnote' ? 'Credit Note' : r.status === 'debitnote' ? 'Debit Note' : 'Invoices for outward supply';
    const key = `${type}|${parsed ? `${parsed.prefix}/${parsed.fy}` : String(r.invoiceNo)}`;
    const e = series.get(key) ?? { type, parsed: Boolean(parsed), items: [] };
    e.items.push({ no: String(r.invoiceNo), seq: parsed?.seq ?? 0, cancelled: isCancelled(r) });
    series.set(key, e);
  }
  const everyNumber = new Set(invoices.map((r) => String(r.invoiceNo || '').trim().toLowerCase()));
  const docs = [...series.values()].map((s): DocsRow => {
    const items = s.items.sort((a, b) => a.seq - b.seq || a.no.localeCompare(b.no));
    const first = items[0], last = items[items.length - 1];
    const missing: string[] = [];
    if (s.parsed) {
      const stem = first.no.slice(0, first.no.lastIndexOf('/') + 1), width = first.no.length - stem.length;
      for (let n = first.seq + 1; n < last.seq && n - first.seq <= 20000; n++) { // the limit only guards against a mistyped huge number
        const no = `${stem}${String(n).padStart(width, '0')}`;
        if (!everyNumber.has(no.toLowerCase())) missing.push(no);
      }
    }
    if (missing.length) problem('warning', `${missing.length === 1 ? `Number ${missing[0]} is` : `${missing.length} numbers (${missing.slice(0, 4).join(', ')}${missing.length > 4 ? '…' : ''}) are`} missing from your records. A missing number is counted as cancelled in Table 13: check that each one was really spoiled or never issued, and keep proof.`);
    const cancelled = items.filter((i) => i.cancelled).length + missing.length;
    return { type: s.type, from: first.no, to: last.no, total: items.length + missing.length, cancelled, net: items.length + missing.length - cancelled };
  }).sort((a, b) => a.type.localeCompare(b.type) || a.from.localeCompare(b.from));

  const byDate = (a: Doc, b: Doc) => String(a.date).localeCompare(String(b.date)) || String(a.no).localeCompare(String(b.no));
  const hsnRows = (map: Map<string, HsnRow>) => [...map.values()].map(rounded).sort((a, b) => a.hsn.localeCompare(b.hsn) || a.rate - b.rate);
  if ([...hsn.b2b.values(), ...hsn.b2c.values()].some((h) => h.taxable < -0.005 || h.qty < -0.005)) problem('error', 'An HSN code has more returns than sales in this period, so its total is below zero. The GST tool does not accept that: ask your accountant how to report it.');
  if ([...nil.values()].some((r) => r.nil < -0.005 || r.exempt < -0.005 || r.nongst < -0.005)) problem('error', 'Returns of 0% goods are more than their sales in this period. The GST tool does not accept a figure below zero: ask your accountant.');
  problems.sort((a, b) => (a.level === b.level ? 0 : a.level === 'error' ? -1 : 1));

  return {
    ...data, empty: false,
    b2b: b2b.sort(byDate), b2cl: b2cl.sort(byDate), cdnr: cdnr.sort(byDate), cdnur: cdnur.sort(byDate),
    b2cs: [...b2cs.values()].map(rounded).filter((r) => r.taxable || gst(r)).sort((a, b) => String(a.pos).localeCompare(String(b.pos)) || a.rate - b.rate),
    nil: [...nil.values()].map((r) => ({ ...r, nil: money2(r.nil), exempt: money2(r.exempt), nongst: money2(r.nongst), unknown: money2(r.unknown) })),
    hsnb2b: hsnRows(hsn.b2b), hsnb2c: hsnRows(hsn.b2c),
    docs, zeroItems: zeroList, totals: rounded(totals),
  };
}
