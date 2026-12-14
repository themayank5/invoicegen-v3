import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { DatabaseService } from '../../core/database/database.service';
import { DraftStore } from '../../core/draft.service';
import { taxModeOf } from '../../domain/draft';
import { EWAY_FILTERS, EwayFilter, ewayBuildSafe, ewayFileName, ewayFileText, ewayState } from '../../domain/eway';
import { downloadBlob } from '../../shared/download';
import { Trash, TrashEntry } from '../../core/trash';
import { rupees, shortDate } from '../../domain/format';
import { cancelBlock, cancelRecord, deleteRecord, filedMessage } from '../../domain/invoice-changes';
import {
  Bounds, INVOICE_TABS, InvoiceSort, InvoiceSortKey, InvoiceTab, PAY_FILTERS, PERIODS, PayFilter, Period, Row,
  canDelete, inBounds, inTab, invoiceFigures, invoiceIssues, invoiceLabel, invoiceRows, isCancelled, isNote,
  moneyOf, monthBounds, nextInvoiceSort, notesAgainst,
} from '../../domain/invoice-list';
import { InvoiceRecord } from '../../domain/invoices';
import { Books, rangeBounds } from '../../domain/ledger';
import { NoteKind, creditableInvoices } from '../../domain/notes';
import { Confirm } from '../../shared/confirm';
import { MobileCards } from '../../shared/mobile-cards';
import { Pager } from '../../shared/pager';
import { Toasts } from '../../shared/toasts';
import { CancelDrawer } from './cancel-drawer';
import { EwayDialog } from './eway-dialog';
import { PageTab, askedAction, askedPreview, chosenTab } from './asked-preview';
import { InvoicePreview } from './invoice-preview';
import { NoteDrawer } from './note-drawer';
import { PaymentDrawer } from './payment-drawer';
import { ShareDialog } from './share-dialog';

// kept while the app is open, like the original
const ewayFilter = signal<EwayFilter>('needed');
/** Invoice numbers ticked for the portal file. */
const ewayPicked = signal<ReadonlySet<string>>(new Set());
const period = signal<Period>('all');
const custom = signal<Bounds>(['', '']);
const search = signal('');
const payFilter = signal<PayFilter>('all');
const sort = signal<InvoiceSort>({ key: null, dir: 'asc' });
const pageSize = signal(10);

/** The record whose payments or cancelling is open. */
type Open = { view: 'payments' | 'cancel'; record: InvoiceRecord };

const INTROS: Record<PageTab, [string, string]> = {
  saved: ['Saved invoices', 'Search by invoice number (for example INV/25-26/0001) or customer name.'],
  draft: ['Draft invoices', 'Search by invoice number (for example INV/25-26/0001) or customer name.'],
  quotation: ['Quotations', 'Search by quotation number (for example QTN/25-26/001) or customer name.'],
  creditnote: ['Credit notes', 'A credit note reduces a saved invoice: goods returned, a wrong rate, or a discount after the sale.'],
  eway: ['E-way bills', 'Saved invoices with goods. For the portal file, each invoice needs its places, distance and vehicle: press Details to fill them in. Some goods and short moves may not need an e-way bill, and some states have their own limit.'],
  debitnote: ['Debit notes', 'A debit note adds to a saved invoice: a rate that was too low, or an item or quantity that was not billed.'],
};

@Component({
  selector: 'app-invoices-page',
  imports: [Pager, MobileCards, PaymentDrawer, CancelDrawer, InvoicePreview, ShareDialog, NoteDrawer, EwayDialog],
  templateUrl: './invoices-page.html',
  host: { style: 'display: contents' },
})
export class InvoicesPage {
  protected readonly database = inject(DatabaseService);
  private readonly store = inject(DraftStore);
  private readonly trash = inject(Trash);
  private readonly toasts = inject(Toasts);
  private readonly confirm = inject(Confirm);

  protected readonly ewayFilters = EWAY_FILTERS;
  private readonly ewayOn = computed(() => taxModeOf(this.store.draft().seller) === 'gst');
  protected readonly tabs = computed<[PageTab, string][]>(() => {
    const [saved, ...rest] = INVOICE_TABS as [PageTab, string][];
    return this.ewayOn() ? [saved, ['eway', 'E-way Bills'], ...rest] : [saved, ...rest];
  });
  protected readonly periods = PERIODS;
  protected readonly payFilters = PAY_FILTERS;
  protected readonly money = rupees;
  protected readonly date = shortDate;
  protected readonly canDelete = canDelete;
  protected readonly isCancelled = isCancelled;
  protected readonly isNote = isNote;

  /** The tab shown: the E-way Bills tab goes when the business stops charging GST. */
  protected readonly tab = computed<PageTab>(() => (chosenTab() === 'eway' && !this.ewayOn() ? 'saved' : chosenTab()));
  protected readonly ewayFilter = ewayFilter;
  protected readonly ewayPicked = ewayPicked;
  protected readonly ewayFor = signal<{ record: InvoiceRecord; fromTab: boolean } | null>(null);
  protected readonly period = period;
  protected readonly custom = custom;
  protected readonly search = search;
  protected readonly payFilter = payFilter;
  protected readonly sort = sort;
  protected readonly pageSize = pageSize;
  protected readonly open = signal<Open | null>(null);
  protected readonly preview = signal<InvoiceRecord | null>(askedPreview());
  private readonly asked = askedPreview.set(null); // shown once

  constructor() {
    const asked = askedAction();
    if (!asked) return;
    askedAction.set(null);
    // after the fields below are set up
    queueMicrotask(() => {
      if (asked.action === 'cancel') this.openCancel(asked.record);
      else if (asked.action === 'eway') this.ewayFor.set({ record: asked.record, fromTab: false });
      else this.openNote(asked.action, asked.record);
    });
  }
  protected readonly sharing = signal<InvoiceRecord | null>(null);
  protected readonly noting = signal<{ kind: NoteKind; invoice: InvoiceRecord | null } | null>(null);

  protected readonly all = computed(() => this.database.data()?.invoices ?? []);
  private readonly books = computed<Books>(() => ({ invoices: this.all(), payments: this.database.data()?.payments ?? [] }));

  private readonly bounds = computed<Bounds>(() => {
    const p = period();
    if (p === 'all') return ['', ''];
    if (p === 'custom') return custom();
    if (p === 'this-month' || p === 'last-month') return monthBounds(p === 'this-month' ? 0 : -1);
    return rangeBounds(p, custom());
  });

  protected readonly rows = computed<Row[]>(() => {
    const tab = this.tab();
    return tab === 'eway' ? this.ewayEntries(ewayFilter(), search()) : invoiceRows(this.books(), { tab, bounds: this.bounds(), search: search(), pay: payFilter(), sort: sort() });
  });

  /** Saved invoices with goods in the period, newest first. */
  private ewayEntries(filter: EwayFilter, text = ''): Row[] {
    const query = text.trim().toLowerCase();
    return this.all()
      .map((record, index) => ({ record, index }))
      .filter(({ record }) => ewayState(record, this.store.ewayLimit()) === filter && inBounds(record, this.bounds()))
      .filter(({ record }) => !query || record.invoiceNo.toLowerCase().includes(query) || record.customerName.toLowerCase().includes(query))
      .sort((a, b) => b.index - a.index);
  }
  protected readonly ewayRows = computed(() => (this.tab() !== 'eway' ? [] : this.pageRows().map(({ record }) => {
    const state = ewayState(record, this.store.ewayLimit());
    const { problems } = ewayBuildSafe(record);
    return { record, state, problems, ready: !problems.length, number: (record.snapshot['eway'] as { no?: string } | undefined)?.no ?? '' };
  })));
  protected readonly ewayEmpty = computed(() => {
    if (search().trim() || period() !== 'all') return 'No invoices match your search or selected period.';
    return ewayFilter() === 'needed' ? 'No saved invoice needs an e-way bill right now.' : ewayFilter() === 'done' ? 'No invoice has an e-way bill number saved yet.' : 'No invoice with goods is below the limit.';
  });

  // back to page 1 on a new search, period, tab, filter or sorting, and never past the last page
  private readonly lastPage = computed(() => Math.max(1, Math.ceil(this.rows().length / pageSize())));
  protected readonly page = linkedSignal<{ view: string; last: number }, number>({
    source: () => ({ view: JSON.stringify([chosenTab(), period(), custom(), search(), payFilter(), sort(), ewayFilter()]), last: this.lastPage() }),
    computation: ({ view, last }, previous) => (!previous || previous.source.view !== view ? 1 : Math.min(previous.value, last)),
  });
  protected readonly pageRows = computed(() => {
    const start = (this.page() - 1) * pageSize();
    return this.rows().slice(start, start + pageSize()).map((row: Row) => ({
      ...row,
      money: this.tab() === 'saved' && row.record.status === 'saved' ? moneyOf(this.books(), row.record) : null,
    }));
  });

  protected readonly counts = computed(() => {
    const inRange = this.all().filter((r) => inBounds(r, this.bounds()));
    const counts = Object.fromEntries(INVOICE_TABS.map(([key]) => [key, inRange.filter((r) => inTab(r, key)).length])) as Record<PageTab, number>;
    counts.eway = this.ewayOn() ? this.ewayEntries('needed').length : 0;
    return counts;
  });

  protected readonly figures = computed(() => invoiceFigures(this.all(), this.books(), this.bounds()));
  protected readonly periodName = computed(() => PERIODS.find(([key]) => key === period())?.[1] ?? 'All time');
  protected readonly trend = computed(() => {
    const { thisMonth, lastMonth } = this.figures();
    if (lastMonth > 0) {
      const percent = ((thisMonth - lastMonth) / lastMonth) * 100;
      return { cls: percent >= 0 ? 'is-up' : 'is-down', text: `${percent >= 0 ? '▲' : '▼'} ${Math.abs(percent).toFixed(1)}% vs last month` };
    }
    return thisMonth > 0 ? { cls: 'is-up', text: '▲ New this month' } : { cls: 'is-flat', text: 'No sales last month to compare' };
  });
  protected readonly owedSelected = computed(() => this.tab() === 'saved' && payFilter() === 'due');

  protected readonly flagged = computed(() => (this.tab() !== 'saved' ? [] : this.all()
    .filter((r) => r.status === 'saved')
    .map((record) => ({ record, issues: invoiceIssues(record) }))
    .filter((entry) => entry.issues.length)));

  protected readonly heading = computed(() => INTROS[this.tab()]);
  protected readonly showPayment = computed(() => this.tab() === 'saved');
  protected readonly columns = computed<[InvoiceSortKey, string][]>(() => {
    const tab = this.tab();
    const word = tab === 'quotation' ? 'Quotation' : tab === 'creditnote' ? 'Credit Note' : tab === 'debitnote' ? 'Debit Note' : 'Invoice';
    return [
      ['invoiceNo', `${word} No.`], ['customerName', 'Customer Name'], ['total', 'Total Amount'],
      ...(tab === 'saved' ? [['payment', 'Payment'], ['balance', 'Balance due']] as [InvoiceSortKey, string][] : []),
      ['invoiceDate', `${word} Date`],
    ];
  });
  protected readonly emptyText = computed(() => {
    const tab = this.tab(), pay = payFilter(), query = search().trim();
    if (tab === 'saved' && pay !== 'all' && !query) {
      return pay === 'overdue' ? 'No overdue invoices in this period.'
        : pay === 'due' || pay === 'notpaid' ? 'No unpaid invoices in this period. Everything is paid.' : 'No invoices with this payment status in this period.';
    }
    if (query || period() !== 'all') return 'No invoices match your search or selected period.';
    return tab === 'draft' ? 'No draft invoices yet. Use Invoice Actions, then Save as Draft on the invoice page.'
      : tab === 'quotation' ? 'No quotations yet. Turn on the Quotation switch on the Generate Invoice page, then save.'
        : tab === 'creditnote' ? 'No credit notes yet. Use + Credit note, or open a saved invoice and choose Credit note.'
          : 'No invoices saved yet. Use Invoice Actions, then Save & Print Invoice on the invoice page.';
  });

  protected chooseTab(value: PageTab): void {
    chosenTab.set(value);
  }

  protected tick(invoiceNo: string, on: boolean): void {
    ewayPicked.update((picked) => {
      const next = new Set(picked);
      if (on) next.add(invoiceNo);
      else next.delete(invoiceNo);
      return next;
    });
  }

  /** One file for the portal with every ticked invoice that is ready. */
  protected downloadPicked(): void {
    const bills = this.all()
      .filter((r) => ewayPicked().has(r.invoiceNo) && ewayState(r, this.store.ewayLimit()))
      .map((r) => ewayBuildSafe(r))
      .filter((built) => !built.problems.length)
      .map((built) => built.bill);
    if (!bills.length) return this.toasts.show('Tick at least one invoice that is ready.', 'error');
    downloadBlob(new Blob([ewayFileText(bills)], { type: 'application/json' }), ewayFileName());
    this.toasts.show(`${bills.length} bill${bills.length === 1 ? '' : 's'} in the file. On the portal: E-way Bill > Generate Bulk, then upload it.`, 'success', { duration: 9000 });
    ewayPicked.set(new Set());
  }

  /** From the tab the list stays; from the invoice on view, that view shows the new details. */
  protected ewaySaved(record: InvoiceRecord): void {
    if (!this.ewayFor()?.fromTab) this.preview.set(this.all().find((r) => r.status === 'saved' && r.invoiceNo === record.invoiceNo) ?? null);
    this.ewayFor.set(null);
  }

  protected sortBy(key: InvoiceSortKey): void {
    sort.update((s) => nextInvoiceSort(s, key));
  }

  protected choosePeriod(value: Period): void {
    period.set(value);
    // a custom range starts as this month
    if (value === 'custom' && !custom()[0] && !custom()[1]) custom.set(monthBounds(0));
  }

  protected setDate(end: 0 | 1, value: string): void {
    custom.update((c) => (end === 0 ? [value, c[1]] : [c[0], value]));
  }

  protected choosePay(value: PayFilter): void {
    payFilter.set(value);
    chosenTab.set('saved');
  }

  /** The "Money Owed" card and its overdue count: a second click shows everything again. */
  protected showOwed(value: PayFilter, tabs: HTMLElement): void {
    this.choosePay(chosenTab() === 'saved' && payFilter() === value ? 'all' : value);
    requestAnimationFrame(() => tabs.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }

  private filed(): string[] {
    return (this.store.gstr1()['filed'] as string[] | undefined) ?? [];
  }

  /** A draft was saved (again as a draft, or as an invoice or quotation): its tab is where it now is. */
  protected finished(record: InvoiceRecord): void {
    chosenTab.set(record.status === 'draft' ? 'draft' : record.status === 'quotation' ? 'quotation' : 'saved');
    this.preview.set(record);
  }

  protected openCancel(record: InvoiceRecord): void {
    // the original words the lock of an invoice differently here than when the cancelling is saved
    const block = isNote(record) ? cancelBlock(this.books(), this.filed(), record, true) : filedMessage(this.filed(), record.invoiceDate, 'cancelling it');
    if (block) return this.toasts.show(block, 'error', { duration: 10000 });
    if (!this.database.connected()) return this.toasts.show('Connect your data folder first.', 'error');
    this.open.set({ view: 'cancel', record });
  }

  /** A new credit or debit note: for one saved invoice, or (without one) for an invoice picked in the form. */
  protected openNote(kind: NoteKind, invoice: InvoiceRecord | null = null): void {
    if (!this.database.connected()) return this.toasts.show(`Connect your data folder first. ${kind === 'debit' ? 'Debit' : 'Credit'} notes are saved in invoices.csv.`, 'error');
    if (invoice && invoice.status !== 'saved') return;
    if (kind === 'credit' && invoice && !creditableInvoices(this.books(), invoice.customerName, kind).includes(invoice)) {
      return this.toasts.show(`Invoice ${invoice.invoiceNo} is already fully credited.`, 'info');
    }
    this.open.set(null);
    this.noting.set({ kind, invoice });
  }

  protected noteSaved(kind: NoteKind): void {
    this.noting.set(null);
    this.preview.set(null);
    chosenTab.set(kind === 'debit' ? 'debitnote' : 'creditnote');
  }

  protected openPayments(record: InvoiceRecord): void {
    if (record.status !== 'saved') return;
    if (!this.database.connected()) return this.toasts.show('Connect your data folder first. Payments are saved in payments.csv in that folder.', 'error');
    this.open.set({ view: 'payments', record });
  }

  protected onCancelled(record: InvoiceRecord): void {
    this.open.set(null);
    this.preview.set(null);
    chosenTab.set(isNote(record) ? (record.status as InvoiceTab) : 'saved');
  }

  protected async restore(record: InvoiceRecord): Promise<void> {
    const word = record.status === 'debitnote' ? 'Debit' : 'Credit';
    const payments = (record.snapshot['cancelled'] as { payments?: unknown[] } | undefined)?.payments?.length;
    try {
      await this.database.updateInvoices(cancelRecord(record, this.filed(), null));
      this.preview.set(null);
      chosenTab.set(isNote(record) ? (record.status as InvoiceTab) : 'saved');
      this.toasts.show(isNote(record) ? `${word} note ${record.invoiceNo} was restored.`
        : `Invoice ${record.invoiceNo} was restored${payments ? ' with its payments' : ''}. Its items are taken from stock again.`, 'success', { duration: 7000 });
    } catch (error) {
      this.toasts.show((error as Error).message || 'Could not restore the invoice.', 'error', { duration: 10000 });
    }
  }

  protected async remove(record: InvoiceRecord, index: number): Promise<void> {
    const testOnly = !canDelete(record);
    if (record.status === 'saved') {
      const notes = [...notesAgainst(this.books(), 'creditnote', record.invoiceNo), ...notesAgainst(this.books(), 'debitnote', record.invoiceNo)];
      if (notes.length) {
        const one = notes.length === 1;
        return this.toasts.show(`Invoice ${record.invoiceNo} has credit note${one ? '' : 's'} ${notes.map((n) => n.invoiceNo).join(', ')}. Delete ${one ? 'it' : 'them'} first (Credit Notes tab).`, 'error', { duration: 8000 });
      }
    }
    const word = record.status === 'creditnote' ? 'Credit Note' : record.status === 'debitnote' ? 'Debit Note' : 'Invoice';
    const who = record.customerName ? ` for ${record.customerName}` : '';
    const title = `Delete this ${word.toLowerCase()}?`;
    if (!(await this.confirm.ask(title, `${invoiceLabel(record)}${who} will be deleted from invoices.csv.`, `Delete ${word}`))) return;
    try {
      await this.database.updateInvoices(deleteRecord(record, testOnly));
    } catch (error) {
      return this.toasts.show((error as Error).message || 'Could not delete this invoice.', 'error');
    }
    const label = `${invoiceLabel(record)}${record.customerName ? ` · ${record.customerName}` : ''}`;
    const [entry] = this.trash.add('invoice', [{ label, data: record, index }]);
    this.toasts.show(`${invoiceLabel(record)} was deleted.`, 'info', { action: { label: 'Undo', run: () => void this.undo(entry) } });
  }

  private async undo(entry: TrashEntry): Promise<void> {
    try {
      await this.trash.restoreOne(entry);
      this.toasts.show(`${entry.label} was restored.`, 'success');
    } catch (error) {
      this.toasts.show((error as Error).message || 'Could not restore this item.', 'error');
    }
  }
}
