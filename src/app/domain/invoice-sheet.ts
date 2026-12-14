/**
 * Everything printed on one invoice sheet, worked out from a saved (or current) invoice.
 * The rules are those of sheetHTML() in the original app; the layout is in shared/invoice-sheet.
 */
import { taxModeOf, taxModeRaw } from './draft';
import { rupees, sameName } from './format';
import { calc, round2 } from './invoice-calc';
import { Template, accentVars, normalizeStyle } from './invoice-style';
import { totalWords } from './invoice-words';
import { Books, paymentState } from './ledger';
import { HINDI_STATES, STATES, money2 } from './values';

type Loose = Record<string, any>;

export const QUANTITY_UNITS = ['Nos', 'Kg', 'Gm', 'Litre', 'Metre', 'Sq. metre', 'Box', 'Packet', 'Set', 'Pair', 'Dozen', 'Quintal', 'Tonne', 'Bag', 'Crate', 'Bunch'];
const COMPOSITION_WORDING = 'Composition taxable person, not eligible to collect tax on supplies';
const UTGST_STATES = ['04', '26', '31', '35', '38', '97'];
const stateTaxWord = (code: unknown) => (UTGST_STATES.includes(String(code || '').trim().padStart(2, '0')) ? 'UTGST' : 'SGST');

const LABELS = ['ORIGINAL FOR RECIPIENT', 'DUPLICATE FOR TRANSPORTER', 'TRIPLICATE FOR SUPPLIER'];
const SERVICE_LABELS = ['ORIGINAL FOR RECIPIENT', 'DUPLICATE FOR SUPPLIER'];
/** Rule 48: a goods invoice has 3 copies, a services invoice (every item has a SAC, 99…) only 2. */
export function copyLabels(doc: Loose): string[] {
  const named = ((doc['items'] ?? []) as Loose[]).filter((item) => String(item['name'] || '').trim());
  return named.length > 0 && named.every((item) => /^99/.test(String(item['hsn'] || '').trim())) ? SERVICE_LABELS : LABELS;
}

export const isQuotation = (doc: Loose): boolean => doc['docType'] === 'quotation';
export const hasGoods = (doc: Loose): boolean =>
  ((doc['items'] ?? []) as Loose[]).some((i) => String(i['name'] || '').trim() && !/^99/.test(String(i['hsn'] ?? '').trim()));

const billTitle = (seller: Loose) => {
  if (taxModeRaw(seller) === 'composition' || String(seller['gstin'] || '').trim()) return 'BILL OF SUPPLY';
  const typed = String(seller['billTitle'] || '').trim();
  return typed && !/tax\s*invoice/i.test(typed) ? typed : 'BILL';
};

const STAMPS: Record<string, Stamp> = {
  paid: { text: 'PAID', cls: 'is-paid' },
  partpaid: { text: 'PART PAID', cls: 'is-partpaid' },
  notpaid: { text: 'NOT PAID', cls: 'is-notpaid' },
  draft: { text: 'DRAFT', cls: 'is-draft' },
};

export interface Stamp { text: string; cls: string }
export type Line = [label: string, value: string];
export interface SettleRow { label: string; value: string; main: boolean }
export interface MetaItem { label: string; value: string; isDate: boolean; key: string; extra?: string }
export interface SheetRow {
  index: number; name: string; hsn: string; rate: string; qty: string; value: string; tax: string; taxTag: string; total: string;
  filled: boolean; open: boolean; rateOneLine: boolean; valueOneLine: boolean; taxOneLine: boolean; totalOneLine: boolean;
}
export interface ReceiptItem { name: string; qty: string; amount: string; sub: string }

export interface SheetModel {
  template: Template;
  classes: string;
  style: string;
  watermark: Stamp | null;
  taxMode: 'gst' | 'none' | 'own';
  quote: boolean;
  noteTitle: string; // 'CREDIT NOTE', 'DEBIT NOTE' or ''
  title: string;
  copy: string;
  composition: string;
  seller: { name: string; gstin: string; classicGstin: string; otherGstin: string; addr: string; mobile: string; email: string };
  showLogo: boolean; logo: string; signature: string;
  meta: MetaItem[];
  customer: { name: string; address: string; phone: string; email: string; gstin: string; delivery: string; state: string; unregistered: boolean };
  ship: { address: string; phoneLabel: string; phone: string; email: string; gstin: string };
  bank: { bank: string; acc: string; ifsc: string; branch: string };
  upi: string; // the UPI link for the QR code, or ''
  show: { bank: boolean; qr: boolean; signature: boolean; terms: boolean };
  signName: string;
  terms: string[];
  eway: Line[];
  rows: SheetRow[];
  taxHeading: string; taxPercentHeading: string; amountHeading: string;
  totals: { discount: Line[]; taxable: Line | null; taxes: Line[]; roundOff: Line | null; total: string; settle: SettleRow[] };
  span: [number, number];
  words: string;
  foot: string;
  receipt: { items: ReceiptItem[]; taxes: Line[]; meta: Line[]; customer: { name: string; phone: string; gstin: string } | null };
  labels: Record<SheetWord, string>;
}

const WORDS = [
  'Address:', 'Mobile:', 'Email:', 'Phone:', 'Ph:', 'Customer Details:', 'Shipping address:', 'Delivery address:', 'State:',
  'Bank Details:', 'Bank:', 'Account #:', 'Branch:', 'Pay using UPI:', 'Authorized Signatory', 'For', 'Terms and Conditions:',
  'Item', 'HSN/SAC', 'Rate', 'Qty', 'Value', 'Total', 'Total amount (in words):', 'Page',
] as const;
export type SheetWord = (typeof WORDS)[number];

export interface SheetContext {
  /** The label of this copy ('ORIGINAL FOR RECIPIENT'); a quotation has none. */
  copy: string;
  /** The status of the saved record being shown, or null for the invoice being made. */
  status: string | null;
  books: Books;
  /** Names in Item Details: a row with any other name is a custom item. */
  catalog: readonly string[];
  /** A word in the language of the document. */
  word: (english: string) => string;
  /** 'asset:…' picture values as something an <img> can show. */
  picture: (value: string | null) => string;
  /** Customer credit the invoice being made is about to use. */
  liveCredit?: number;
  /** Compact layout for small paper when printing. */
  smallPaper?: boolean;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const HINDI_MONTHS = ['जन॰', 'फ़र॰', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुल॰', 'अग॰', 'सित॰', 'अक्टू॰', 'नव॰', 'दिस॰'];

/** "2026-11-06" as printed in the document's own language: "6 Nov 2026". */
export function documentDate(value: unknown, language: unknown): string {
  const p = String(value || '').split('-');
  return p.length === 3 ? `${+p[2]} ${(language === 'hi' ? HINDI_MONTHS : MONTHS)[+p[1] - 1]} ${p[0]}` : '';
}

export function sheetModel(doc: Loose, ctx: SheetContext): SheetModel {
  const L = ctx.word;
  const hindi = doc['lang'] === 'hi';
  const C = calc(doc);
  const s: Loose = doc['seller'] ?? {}, m: Loose = doc['meta'] ?? {}, c: Loose = doc['customer'] ?? {}, b: Loose = doc['bank'] ?? {};
  const sign: Loose = doc['sign'] ?? {};
  const date = (v: unknown) => documentDate(v, doc['lang']);
  const stateName = (code: unknown) => {
    const found = STATES.find(([k]) => k === code);
    return found ? (hindi ? HINDI_STATES[found[1]] || found[1] : found[1]) : String(code ?? '');
  };
  const oneLine = (v: unknown) => String(v ?? '').replace(/\s*\n\s*/g, ' ');
  const text = (v: unknown) => String(v ?? '');
  const rs = (n: number) => rupees(n);

  const taxMode = taxModeOf(s);
  const nonGst = taxMode !== 'gst';
  const feeName = String(s['taxName'] || '').trim() || 'Fee';
  const registeredBill = taxMode === 'none' && Boolean(s['gstin']); // a GST seller's bill of supply shows HSN/SAC
  const showHsn = taxMode === 'gst' || registeredBill;
  const stTax = stateTaxWord(s['state']);
  const taxLabel = taxMode === 'own' ? feeName : C.intra ? `CGST+${stTax}` : 'IGST';
  const quote = isQuotation(doc);
  const note: Loose | null = doc['docType'] === 'creditnote' ? doc['creditNote'] || {} : doc['docType'] === 'debitnote' ? doc['debitNote'] || {} : null;
  const noteWord = doc['docType'] === 'debitnote' ? 'Debit Note' : 'Credit Note';
  const hasItems = C.rows.some((r) => r.filled);
  const style = normalizeStyle(doc['style'] || {});

  /* ---- money received ---- */
  const record = !quote && m['no'] && (!ctx.status || ctx.status === 'saved')
    ? ctx.books.invoices.find((r) => r.status === 'saved' && sameName(r.invoiceNo, m['no']))
    : undefined;
  const state = record ? paymentState(ctx.books, record) : null;
  const pay = state && !state.legacy ? state : null;
  const partPaid = pay?.state === 'part';
  const savedCredit = pay ? money2(pay.rows.filter((p) => p.mode === 'credit').reduce((sum, p) => sum + money2(p.amount), 0)) : 0;
  const credit = ctx.liveCredit || savedCredit;
  const settle: SettleRow[] = [];
  const settleRow = (label: string, value: string, main = false) => settle.push({ label, value, main });
  if (hasItems && credit > 0) settleRow(L('Less: customer credit'), `−${rs(credit)}`);
  if (partPaid) {
    const cash = money2(pay.paid - savedCredit);
    if (cash > 0) settleRow(L('Amount paid'), rs(cash));
    settleRow(L('Balance due'), rs(pay.due), true);
  } else if (hasItems && credit > 0) {
    if (pay?.state === 'paid') {
      const cash = money2(pay.paid - savedCredit);
      if (cash > 0) settleRow(L('Amount paid'), rs(cash));
    } else settleRow(L('Amount to pay'), rs(Math.max(0, money2(C.total - credit))), true);
  }
  const toCollect = pay ? pay.due : money2(Math.max(0, C.total - credit));

  /* ---- totals ---- */
  const taxes: Line[] = [];
  for (const g of Object.keys(C.groups).sort((a, z) => Number(a) - Number(z))) {
    const t = C.groups[g].tax;
    if (taxMode === 'none') break;
    if (taxMode === 'own') {
      if (Number(g) > 0) taxes.push([`${feeName} ${g}%`, rs(t)]);
    } else if (C.intra) {
      const half = round2(t / 2);
      taxes.push([`GST ${g}% (CGST ${Number(g) / 2}% + ${stTax} ${Number(g) / 2}%)`, `${rs(t)} (${rs(half)} + ${rs(round2(t - half))})`]);
    } else taxes.push([`IGST ${g}%`, rs(t)]);
  }
  const signedRound = (C.roundoff < 0 ? '-' : '') + rs(Math.abs(C.roundoff));
  const discountLabel = doc['discount']?.type === 'amount' && !nonGst ? L('Discount (before GST)') : `${L('Discount')} (${+C.discountPercent.toFixed(2)}%)`;
  const totals: SheetModel['totals'] = {
    discount: C.discount ? [[L('Amount before discount'), rs(C.beforeDiscount)], [discountLabel, '- ' + rs(C.discount)]] : [],
    taxable: taxMode !== 'none' ? [taxMode === 'own' ? L('Amount') : L('Taxable Amount'), hasItems ? rs(C.taxable) : ''] : null,
    taxes,
    roundOff: doc['round'] || C.roundoff ? [L('Round off'), signedRound] : null,
    total: hasItems ? rs(C.total) : '',
    settle,
  };

  /* ---- item rows ---- */
  const catalog = new Set(ctx.catalog.map((name) => name.trim().toLowerCase()));
  const lines = (doc['items'] ?? []) as Loose[];
  const unitOf = (line: Loose) => (QUANTITY_UNITS.includes(line?.['unit']) ? (line['unit'] as string) : 'Nos');
  const fits = (n: number) => Math.abs(n) <= 10000000;
  const rows: SheetRow[] = C.rows.map((r, i) => {
    const line = lines[i] ?? {};
    const name = String(line['name'] || '').trim().toLowerCase();
    return {
      index: i + 1, name: text(r.name), hsn: text(r.hsn), rate: r.filled ? rs(r.unit) : '',
      qty: +line['qty'] > 0 ? `${r.q} ${unitOf(line)}` : '', value: r.filled ? rs(r.tx) : '',
      tax: r.filled ? rs(r.tax) : '', taxTag: r.filled ? `(${taxLabel} ${r.g}%)` : '', total: r.filled ? rs(r.amt) : '',
      filled: r.filled, open: Boolean(line['custom']) || (name !== '' && !catalog.has(name)),
      rateOneLine: fits(r.unit), valueOneLine: fits(r.tx), taxOneLine: fits(r.tax), totalOneLine: fits(r.amt),
    };
  });

  /* ---- top of the sheet ---- */
  const numberText = ctx.status === 'draft' ? L('Draft') : text(m['no']); // a draft has no number yet
  const item = (label: string, value: string, key = '', extra?: string): MetaItem => ({ label, value, isDate: key !== '', key, extra });
  const place = L('Place of Supply');
  const meta: MetaItem[] = note
    ? [
        item(L(`${noteWord} No`), numberText), item(L(`${noteWord} Date`), date(m['date'])),
        item(L('Against Invoice'), text(note['against']), '', note['againstDate'] ? `(${date(note['againstDate'])})` : undefined),
        item(place, stateName(m['pos'])),
        item(L('Reason'), `${L(note['reasonText'] || '')}${note['note'] ? ` – ${note['note']}` : ''}`),
      ]
    : quote
      ? [item(L('Quotation No'), numberText), item(L('Quotation Date'), date(m['date']), 'date'), item(place, stateName(m['pos'])), item(L('Valid Until'), date(m['valid']), 'valid')]
      : [
          item(L(nonGst ? 'Bill No' : 'Invoice No'), numberText), item(L(nonGst ? 'Bill Date' : 'Invoice Date'), date(m['date']), 'date'),
          item(place, stateName(m['pos'])), ...(nonGst ? [] : [item(L('Reverse Charge'), L('No'))]), item(L('Due Date'), date(m['due']), 'due'),
        ];

  const custGstin = c['gstin'] && showHsn ? text(c['gstin']) : '';
  const sellerGstinShown = Boolean(s['gstin']) && taxMode !== 'own';
  const unregistered = Boolean(note) && !String(c['gstin'] || '').trim();
  const shipAddress = text(c['shipSame'] ? c['billing'] : c['shipping']);
  const upi = b['upi']
    ? `upi://pay?pa=${b['upi']}&pn=${encodeURIComponent(text(s['name']))}${b['qrAmt'] && toCollect > 0 ? '&am=' + toCollect.toFixed(2) : ''}&cu=INR`
    : '';
  const cancelled = Boolean(doc['cancelled']);
  const stampKey = text(doc['watermark']);
  let watermark: Stamp | null = STAMPS[stampKey] ?? null;
  if (cancelled) watermark = { text: 'CANCELLED', cls: 'is-cancelled' };
  else if (stampKey && stampKey !== 'draft' && pay) watermark = STAMPS[pay.state === 'part' ? 'partpaid' : pay.state === 'credited' ? '' : pay.state] ?? null;

  const eway: Loose = doc['eway'] || {};
  const ewayLines: Line[] = [];
  if (eway['no'] && hasGoods(doc)) {
    ewayLines.push([L('E-way bill no'), text(eway['no'])]);
    if (eway['date']) ewayLines.push([L('Dated'), date(eway['date'])]);
    const vehicle = text(eway['vehicleNo']).toUpperCase();
    if (vehicle) ewayLines.push([L('Vehicle No'), vehicle]);
  }

  const classes = [
    'sheet', `tpl-${style.template}`, style.compact || ctx.smallPaper ? 'is-compact' : '', nonGst ? `tax-${taxMode}` : '',
    registeredBill ? 'with-hsn' : '', style.showLogo ? '' : 'no-logo', style.accent.toLowerCase() === '#000000' ? '' : 'accented',
    style.fontSize !== 'md' ? `fs-${style.fontSize}` : '', style.logoPosition === 'left' ? 'logo-left' : '',
  ].filter(Boolean).join(' ');
  // the fee's name as a CSS string for the phone and tablet card labels
  const feeCss = (value: string) => "'" + value.replace(/[^\p{L}\p{N} %.\-]/gu, '') + "'";

  const receiptItems: ReceiptItem[] = C.rows.map((r, i) => ({ r, line: lines[i] ?? {} })).filter(({ r }) => r.filled).map(({ r, line }) => ({
    name: text(r.name),
    qty: `${r.q}${line['unit'] ? ' ' + line['unit'] : ''} × ${rs(r.unit)}`,
    amount: rs(r.amt),
    sub: taxMode === 'none'
      ? registeredBill && r.hsn ? `HSN ${r.hsn}` : ''
      : taxMode === 'own' && !(r.g > 0) ? '' : `${!nonGst && r.hsn ? 'HSN ' + r.hsn + ' · ' : ''}${taxLabel} ${r.g}% = ${rs(r.tax)}`,
  }));
  const receiptMeta: Line[] = [
    ...(note ? [[L('Against Invoice'), text(note['against'])] as Line] : []),
    [note ? L(`${noteWord} No`) : quote ? L('Quotation No') : L(nonGst ? 'Bill No' : 'Invoice No'), numberText],
    [L('Date'), date(m['date'])],
    ...(m['pos'] && !nonGst ? [[place, stateName(m['pos'])] as Line] : []),
  ];

  return {
    template: style.template,
    classes,
    style: `${accentVars(style.accent)}${taxMode === 'own' ? `;--lbl-gst:${feeCss(feeName + ' %')};--lbl-tax:${feeCss(feeName)}` : ''}`,
    watermark,
    taxMode,
    quote,
    noteTitle: note ? noteWord.toUpperCase() : '',
    title: note ? L(noteWord.toUpperCase()) : quote ? L('QUOTATION') : nonGst ? L(billTitle(s)) : L('TAX INVOICE'),
    copy: quote ? '' : L(ctx.copy),
    composition: taxModeRaw(s) === 'composition' && !quote ? L(COMPOSITION_WORDING) : '',
    seller: {
      name: text(s['name']),
      gstin: sellerGstinShown ? text(s['gstin']) : '',
      classicGstin: (taxMode === 'gst' ? Boolean(s['gstin']) : sellerGstinShown) ? text(s['gstin']) : '',
      otherGstin: sellerGstinShown ? text(s['gstin']) : '',
      addr: oneLine(s['addr']), mobile: text(s['mobile']), email: text(s['email']),
    },
    showLogo: style.showLogo,
    logo: ctx.picture(s['logo'] ?? null),
    signature: ctx.picture(sign['sig'] ?? null),
    meta: nonGst ? meta.filter((row) => row.label !== place) : meta, // a plain bill has no place of supply
    customer: {
      name: text(c['name']), address: oneLine(c['billing']), phone: text(c['phone']), email: text(c['email']), gstin: custGstin,
      unregistered,
      delivery: unregistered ? oneLine(c['shipSame'] === false && String(c['shipping'] || '').trim() ? c['shipping'] : c['billing']) : '',
      state: unregistered && m['pos'] ? `${stateName(m['pos'])} (${m['pos']})` : '',
    },
    ship: {
      address: oneLine(shipAddress),
      phoneLabel: c['shipSame'] ? L('Phone:') : L('Ph:'),
      phone: text(c['shipSame'] ? c['phone'] : c['shippingPhone']),
      email: text(c['shipSame'] ? c['email'] : c['shippingEmail']),
      gstin: c['shipSame'] ? custGstin : '',
    },
    bank: { bank: text(b['bank']), acc: text(b['acc']), ifsc: text(b['ifsc']), branch: text(b['branch']) },
    upi,
    show: { bank: style.showBank, qr: style.showQr && !quote, signature: style.showSignature, terms: style.showTerms },
    signName: text(sign['companyName'] || s['name']),
    terms: ((doc['terms']?.list ?? String(doc['terms']?.text ?? '').split(/\r?\n/)) as string[]).map((t) => String(t)).filter((t) => t.trim()),
    eway: ewayLines,
    rows,
    taxHeading: taxMode === 'own' ? feeName : L('Tax Amount'),
    taxPercentHeading: taxMode === 'own' ? `${feeName} %` : 'GST %',
    amountHeading: taxMode === 'none' ? L('Amount') : L('Total Amount'),
    totals,
    span: [taxMode === 'none' ? (registeredBill ? 5 : 4) : taxMode === 'own' ? 5 : 6, taxMode === 'none' ? 1 : 2],
    words: hasItems ? totalWords(C.total, hindi ? 'hi' : 'en') : '',
    foot: quote ? (nonGst ? L('This is a quotation.') : L('This is a quotation, not a tax invoice.')) : L('This is a digitally signed document.'),
    receipt: {
      items: receiptItems,
      taxes: taxMode === 'none' ? [] : Object.keys(C.groups).sort((a, z) => Number(a) - Number(z))
        .filter((g) => taxMode !== 'own' || Number(g) > 0).map((g) => [`${taxLabel} ${g}%`, rs(C.groups[g].tax)] as Line),
      meta: receiptMeta,
      customer: c['name'] ? { name: text(c['name']), phone: text(c['phone']), gstin: custGstin } : null,
    },
    labels: Object.fromEntries(WORDS.map((w) => [w, L(w)])) as Record<SheetWord, string>,
  };
}
