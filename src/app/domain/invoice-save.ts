/**
 * The rules for saving an invoice or quotation, and for turning a draft into one.
 * Ported from invoiceSaveProblem() and saveArchivePreviewEditsAndPrint() in the original app.
 */
import { taxModeOf, taxModeRaw, placeOfSupply } from './draft';
import { isoDate, rupees } from './format';
import { calc } from './invoice-calc';
import { documentDate, isQuotation } from './invoice-sheet';
import { InvoiceRecord } from './invoices';
import { BooksChange, creditAvailable, filedMessage } from './invoice-changes';
import { notesAgainst } from './invoice-list';
import { Books } from './ledger';
import { Payment, PaymentMode, defaultPayMode } from './payments';
import { HINDI_STATES, STATES, money2, newRecordId } from './values';

type Loose = Record<string, any>;

/** Rule 46: an unregistered buyer's name, address and state are needed from this invoice value. */
const BUYER_DETAILS_LIMIT = 50000;
export const QUOTE_VALID_DAYS = 15;

export function addDays(date: string, days: number): string {
  const d = new Date(`${date || isoDate()}T00:00:00`);
  d.setDate(d.getDate() + days);
  return isoDate(d);
}

export interface SaveRules {
  /** The number the app would give an invoice with this date. */
  nextNumber: (date: string) => string;
  /** Yearly turnover above ₹5 crore: HSN of at least 6 digits. */
  bigTurnover: boolean;
}

/** What stops a document from being saved, or ''. Drafts are not checked: they can be finished later. */
export function saveProblem(doc: Loose, word: 'invoice' | 'quotation', rules: SaveRules): string {
  const meta: Loose = doc['meta'] ?? {}, seller: Loose = doc['seller'] ?? {};
  const dt = (v: string) => documentDate(v, doc['lang']);
  const date = String(meta['date'] || ''), due = String(meta['due'] || ''), valid = String(meta['valid'] || '');
  if (!date.trim()) return `Choose the ${word} date.`;
  if (due && due < date) return `The due date (${dt(due)}) is before the ${word} date (${dt(date)}). Choose a due date on or after it, or clear it.`;
  if (valid && valid < date) return `The valid-until date (${dt(valid)}) is before the ${word} date (${dt(date)}).`;

  const items = (doc['items'] ?? []) as Loose[];
  const named = (item: Loose) => String(item['name'] || '').trim();
  if (!items.some(named)) return `Add at least one item to the ${word}.`;
  const empty = items.findIndex((item) => named(item) && !(+item['qty'] > 0));
  if (empty >= 0) return `Item ${empty + 1} (${named(items[empty])}) has no quantity. Enter a quantity above zero, or delete the row.`;
  if (word !== 'invoice') return '';

  // A composition scheme seller cannot sell to another state (CGST Act Section 10(2)(b)).
  if (taxModeRaw(seller) === 'composition' && seller['state'] && meta['pos'] && seller['state'] !== meta['pos']) {
    const state = (code: string) => {
      const found = STATES.find(([k]) => k === code);
      return found ? (doc['lang'] === 'hi' ? HINDI_STATES[found[1]] || found[1] : found[1]) : code;
    };
    return `You are a composition scheme seller, so you cannot sell to another state. The place of supply is ${state(meta['pos'])}, but your state is ${state(seller['state'])}. Change the place of supply, or use a different seller.`;
  }
  if (taxModeOf(seller) !== 'gst') return '';

  // GST tax invoice (Rule 46): the invoice number, and the buyer's details on a large sale
  const no = String(meta['no'] || '').trim() || rules.nextNumber(date);
  if (no.length > 16) return `Invoice number ${no} is ${no.length} characters long. GST allows at most 16 characters. Shorten the number or its prefix.`;
  if (!/^[A-Za-z0-9/-]+$/.test(no)) return `Invoice number ${no} has characters GST does not accept. Use only letters, numbers, / and -.`;
  if (rules.bigTurnover) {
    const short = items.findIndex((item) => named(item) && !/^(\d{6}|\d{8})$/.test(String(item['hsn'] || '').trim()));
    if (short >= 0) {
      const code = String(items[short]['hsn'] || '').trim();
      return `Item ${short + 1} (${named(items[short])}) ${code ? `has HSN/SAC ${code}, which is too short` : 'has no HSN/SAC code'}. Your yearly turnover is above ₹5 crore, so GST needs at least 6 digits. Correct it in Item Details, or type a 6-digit code on the invoice.`;
    }
  }
  const buyer: Loose = doc['customer'] ?? {};
  const registered = Boolean(String(buyer['gstin'] || '').trim());
  const total = money2(calc(doc).total);
  if (registered || total >= BUYER_DETAILS_LIMIT) {
    const missing = [!String(buyer['name'] || '').trim() && 'name', !String(buyer['billing'] || '').trim() && 'billing address'].filter(Boolean);
    if (missing.length) {
      return registered
        ? `The customer has a GSTIN, so GST needs the customer's ${missing.join(' and ')} on the invoice.`
        : `This invoice is ${rupees(total)}, to a customer without a GSTIN. GST needs the customer's ${missing.join(' and ')} on it when the amount is ₹50,000 or more.`;
    }
  }
  return '';
}

/**
 * A draft becomes a real document: it gets today's date and the next free number only now.
 * Returns the finished document, or why it cannot be saved.
 */
export function finishDraft(doc: Loose, rules: SaveRules, today = isoDate()): { doc: Loose; problem: string } {
  const quote = isQuotation(doc);
  const word = quote ? 'quotation' : 'invoice';
  const meta: Loose = { ...doc['meta'] };
  meta['date'] ||= today;
  const problem = saveProblem({ ...doc, meta }, word, rules);
  if (problem) return { doc, problem };
  if (!meta['pos']) meta['pos'] = placeOfSupply(doc['customer'] ?? {}, { state: String(doc['seller']?.state || '') });
  if (!meta['pos']) return { doc, problem: 'Choose the Place of Supply before saving. It decides between CGST + SGST and IGST.' };

  meta['date'] = today;
  if (quote && (!meta['valid'] || meta['valid'] < today)) meta['valid'] = addDays(today, QUOTE_VALID_DAYS);
  meta['no'] = rules.nextNumber(today);
  const done: Loose = { ...doc, meta };
  delete done['draftId'];
  if (done['watermark'] === 'draft') done['watermark'] = ''; // a finished invoice does not carry the DRAFT stamp
  return { doc: done, problem: '' };
}

/** Takes the draft out of the list and puts the finished document at its end. */
export const saveFinished = (draft: InvoiceRecord, doc: Loose): BooksChange => (books) => {
  const same = (r: InvoiceRecord) => r.status === 'draft' && (draft.snapshot['draftId']
    ? r.snapshot['draftId'] === draft.snapshot['draftId']
    : JSON.stringify(r.snapshot) === JSON.stringify(draft.snapshot));
  if (!books.invoices.some(same)) throw new Error(`This ${isQuotation(doc) ? 'quotation' : 'invoice'} is no longer in the saved list.`);
  const record = {
    invoiceNo: String(doc['meta'].no),
    customerName: String(doc['customer']?.name || '').trim(),
    total: calc(doc).total,
    invoiceDate: String(doc['meta'].date || ''),
    status: isQuotation(doc) ? 'quotation' : 'saved',
    snapshot: doc,
  } as InvoiceRecord;
  return { ...books, invoices: [...books.invoices.filter((r) => !same(r)), record] };
};

/** The draft being edited, saved again as a draft: it keeps its place in the list and still has no number. */
export function updateDraft(draft: InvoiceRecord, input: Loose, newDraftId: () => string): { change: BooksChange; record: InvoiceRecord } {
  const quote = isQuotation(input);
  const draftId = String(input['draftId'] || draft.snapshot['draftId'] || newDraftId());
  const doc: Loose = { ...input, draftId, watermark: 'draft', meta: { ...input['meta'], no: '' } };
  const record = {
    invoiceNo: '',
    customerName: String(doc['customer']?.name || '').trim(),
    total: calc(doc).total,
    invoiceDate: String(doc['meta'].date || ''),
    status: 'draft',
    snapshot: doc,
  } as InvoiceRecord;
  const change: BooksChange = (books) => {
    const at = books.invoices.findIndex((r) => r.status === 'draft' && (draft.snapshot['draftId']
      ? r.snapshot['draftId'] === draft.snapshot['draftId']
      : JSON.stringify(r.snapshot) === JSON.stringify(draft.snapshot)));
    if (at < 0) throw new Error(`This ${quote ? 'quotation' : 'invoice'} is no longer in the saved list.`);
    return { ...books, invoices: books.invoices.map((r, i) => (i === at ? record : r)) };
  };
  return { change, record };
}

/** A saved quotation opened on the invoice page: to change it, or to make an invoice from it. */
export function fromQuotation(record: InvoiceRecord, mode: 'edit' | 'convert', nextNumber: (date: string) => string, today = isoDate()): Loose {
  const doc: Loose = structuredClone(record.snapshot);
  if (!Array.isArray(doc['terms']?.list)) {
    const old = typeof doc['terms']?.text === 'string' ? (doc['terms'].text as string) : '';
    doc['terms'] = { list: old.split(/\r?\n/).map((t) => t.trim()).filter(Boolean) };
  }
  if (mode === 'edit') {
    doc['docType'] = 'quotation';
    delete doc['quoteRef'];
    return doc;
  }
  delete doc['convertedTo'];
  doc['docType'] = 'invoice';
  doc['quoteRef'] = record.invoiceNo;
  doc['meta'].date = today;
  doc['meta'].due = '';
  delete doc['meta'].valid;
  doc['meta'].no = nextNumber(today);
  return doc;
}

/* ---------- the invoice being made ---------- */

const key = (value: unknown) => String(value || '').trim().toLowerCase();

/** What was typed beside "Part paid", or 0. */
export const partPaidAmount = (doc: Loose): number => Math.max(0, money2(String(doc['paidAmount'] ?? '').replace(/[,\s₹]/g, '')));

export interface CreditInfo { name: string; available: number; use: boolean; applied: number; left: number; total: number }

/** The customer's credit from a credit note that this invoice could use. */
export function creditInfo(doc: Loose, books: Books): CreditInfo | null {
  if (!doc['customer'] || isQuotation(doc) || doc['docType'] === 'creditnote') return null;
  const name = String(doc['customer'].name || '').trim();
  if (!name) return null;
  const no = key(doc['meta']?.no);
  const own = no ? books.payments.filter((p) => p.mode === 'credit' && p.auto && key(p.invoiceNo) === no).reduce((sum, p) => sum + money2(p.amount), 0) : 0;
  const available = money2(creditAvailable(books, name) + own);
  if (!(available > 0)) return null;
  const total = money2(calc(doc).total);
  const use = doc['useCredit'] !== false;
  const applied = use ? money2(Math.min(available, total)) : 0;
  return { name, available, use, applied, left: money2(available - applied), total };
}

/**
 * "Paid" records a payment for the full amount, "Part paid" for what was received, "Not paid" takes the automatic
 * one away. Saving again replaces the automatic payment; payments recorded by hand are never touched.
 */
export function autoPayments(books: Books, record: InvoiceRecord): Books {
  if (record.status !== 'saved') return books;
  const no = key(record.invoiceNo);
  const snap = record.snapshot as Loose;
  const mine = (p: Payment) => key(p.invoiceNo) === no;
  const oldCredit = money2(books.payments.filter((p) => mine(p) && p.auto && p.mode === 'credit').reduce((sum, p) => sum + money2(p.amount), 0));
  let kept = books.payments.filter((p) => !(mine(p) && p.auto));
  const received = () => money2(kept.filter(mine).reduce((sum, p) => sum + money2(p.amount), 0));
  const payment = (amount: number, mode: PaymentMode, note: string): Payment => ({
    id: newRecordId('P'), date: record.invoiceDate || isoDate(), invoiceNo: record.invoiceNo, customerName: record.customerName,
    amount, mode, reference: '', note, auto: true,
  });

  const wanted = money2(snap['creditUsed']);
  if (wanted > 0) {
    const free = money2(creditAvailable(books, record.customerName) + oldCredit);
    const amount = money2(Math.min(wanted, free, money2(Number(record.total) - received())));
    if (amount > 0) kept = [...kept, payment(amount, 'credit', 'Customer credit used when the invoice was saved')];
  }
  const stamp = snap['watermark'];
  if (stamp === 'paid' || stamp === 'partpaid') {
    const rest = money2(Number(record.total) - received());
    const amount = stamp === 'paid' ? rest : money2(Math.min(rest, money2(snap['paidAmount'])));
    if (amount > 0) kept = [...kept, payment(amount, snap['payMode'] || defaultPayMode(), stamp === 'paid' ? 'Paid when the invoice was saved' : 'Received when the invoice was saved')];
  }
  return JSON.stringify(kept) === JSON.stringify(books.payments) ? books : { ...books, payments: kept };
}

export interface SaveContext extends SaveRules {
  books: Books;
  /** Months marked as filed in GST Return. */
  filed: readonly string[];
  paper: string;
  newDraftId: () => string;
}

/** Saving over a document that is already saved asks first. */
export interface Override { title: string; confirmLabel: string; /** an issued invoice: a credit note is offered instead */ issued: InvoiceRecord | null; no: string; draft: boolean }

export interface SavePlan {
  problem: string;
  /** Set when the amount received is what is missing. */
  field?: 'part';
  confirm?: Override;
  change?: BooksChange;
  /** The number used, or '' for a draft. */
  no?: string;
  draftId?: string;
  /** The document as it should be kept on screen (place of supply filled in, "Part paid" turned into "Paid"). */
  doc?: Loose;
}

const refuse = (problem: string): SavePlan => ({ problem });

/** Save & Print, or Save as Draft, from the invoice page (saveCurrentInvoiceToArchive() in the original). */
export function planSave(input: Loose, as: 'saved' | 'draft', context: SaveContext): SavePlan {
  const doc: Loose = { ...input, meta: { ...input['meta'] } };
  const quote = isQuotation(doc);
  const draft = as === 'draft';
  const word = quote ? 'quotation' : 'invoice';
  const problem = draft ? '' : saveProblem(doc, word, context);
  if (problem) return refuse(`${problem} The ${word} was not saved.`);

  if (!quote && !draft && doc['watermark'] === 'partpaid') {
    const received = partPaidAmount(doc);
    if (!(received > 0)) return { problem: 'Enter the amount received (beside Part paid), or choose Not paid. The invoice was not saved.', field: 'part' };
    if (received >= money2(calc(doc).total - (creditInfo(doc, context.books)?.applied ?? 0))) doc['watermark'] = 'paid';
  }
  if (!draft && !doc['meta'].pos) doc['meta'].pos = placeOfSupply(doc['customer'] ?? {}, { state: String(doc['seller']?.state || '') });
  if (!draft && !doc['meta'].pos) {
    return refuse(`Choose the Place of Supply under Invoice details (or add your state in Seller Info) before saving this ${word}. It decides between CGST + SGST and IGST.`);
  }

  const record = (status: string, no: string, snapshot: Loose): InvoiceRecord => ({
    invoiceNo: no,
    customerName: String(doc['customer']?.name || '').trim(),
    total: calc(doc).total,
    invoiceDate: String(doc['meta'].date || ''),
    status,
    snapshot,
  } as InvoiceRecord);

  // A draft has no number. It gets one when it is saved and printed from the draft.
  if (draft) {
    const draftId = String(doc['draftId'] || context.newDraftId());
    const saved = record('draft', '', { ...doc, draftId, watermark: 'draft', paper: context.paper, meta: { ...doc['meta'], no: '' } });
    return {
      problem: '', doc, draftId, no: '',
      change: (books) => {
        const at = books.invoices.findIndex((r) => r.snapshot['draftId'] === draftId);
        const invoices = [...books.invoices];
        if (at >= 0) invoices[at] = saved; else invoices.push(saved);
        return { ...books, invoices };
      },
    };
  }

  const no = String(doc['meta'].no || '').trim();
  if (!no) return refuse(`Enter ${quote ? 'a' : 'an'} ${word} number before saving this ${word}.`);
  if (!quote) {
    const lock = filedMessage(context.filed, doc['meta'].date, 'saving an invoice with this date');
    if (lock) return refuse(lock);
  }
  const same = (r: InvoiceRecord) => r.status !== 'draft' && key(r.invoiceNo) === key(no);
  const existing = context.books.invoices.find(same);
  if (existing && !quote) {
    const notes = existing.status === 'saved'
      ? (['creditnote', 'debitnote'] as const).flatMap((status) => notesAgainst(context.books, status, no))
      : [];
    const stop = existing.status === 'cancelled'
      ? `Invoice ${no} is cancelled, so its number cannot be used again. Start a new invoice.`
      : existing.status === 'creditnote' || existing.status === 'debitnote' ? `${no} is a ${existing.status === 'debitnote' ? 'debit' : 'credit'} note number. Use a different invoice number.`
        : notes.length ? `Invoice ${no} has credit or debit note${notes.length === 1 ? '' : 's'} ${notes.map((n) => n.invoiceNo).join(', ')}, so it cannot be changed. Make another credit or debit note for any further correction.` : '';
    const locked = !stop && existing.status === 'saved' ? filedMessage(context.filed, existing.invoiceDate, 'changing this invoice') : '';
    if (stop || locked) return refuse(stop || locked);
  }

  const applied = !quote ? creditInfo(doc, context.books)?.applied ?? 0 : 0;
  const snapshot: Loose = {
    ...doc,
    paper: context.paper,
    ...(!quote && (doc['watermark'] === 'paid' || doc['watermark'] === 'partpaid') ? { payMode: doc['payMode'] || defaultPayMode() } : {}),
    ...(!quote && doc['watermark'] === 'partpaid' ? { paidAmount: partPaidAmount(doc) } : {}),
    creditUsed: applied,
  };
  delete snapshot['history'];
  if (existing && !quote && existing.status === 'saved') {
    // The issued invoice is kept as an earlier version (pictures come from the current one).
    const old: Loose = { ...existing.snapshot };
    const history: Loose[] = Array.isArray(old['history']) ? old['history'] : [];
    delete old['history'];
    if (old['seller']) { old['seller'] = { ...old['seller'] }; delete old['seller'].logo; }
    if (old['sign']) { old['sign'] = { ...old['sign'] }; delete old['sign'].sig; }
    snapshot['history'] = [...history, { replacedAt: new Date().toISOString(), total: existing.total, invoiceDate: existing.invoiceDate, customerName: existing.customerName, snapshot: old }].slice(-10);
  }
  const saved = record(quote ? 'quotation' : 'saved', no, snapshot);
  const change: BooksChange = (books) => {
    const at = books.invoices.findIndex(same);
    let invoices = books.invoices.filter((r) => !same(r));
    if (at >= 0) invoices.splice(Math.min(at, invoices.length), 0, saved);
    else invoices.push(saved);
    if (!quote && doc['quoteRef']) {
      invoices = invoices.map((r) => (r.status === 'quotation' && r.invoiceNo === doc['quoteRef'] ? { ...r, snapshot: { ...r.snapshot, convertedTo: no } } : r));
    }
    return autoPayments({ ...books, invoices }, saved);
  };
  // Replacing a finished invoice needs a yes; saving a quotation over itself does not.
  let confirm: Override | undefined;
  if (existing && !(quote && existing.status === 'quotation')) {
    const issued = existing.status === 'saved';
    confirm = {
      title: issued ? 'Change an issued invoice?' : 'Override saved invoice?',
      confirmLabel: issued ? 'Save over it anyway' : 'Yes, Override',
      issued: issued ? existing : null, no, draft: false,
    };
  }
  return { problem: '', change, confirm, no, doc };
}
