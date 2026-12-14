import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AutoBackup } from '../../core/backup/auto-backup.service';
import { AUTO_DAYS, autoActive, autoDue, backupState, daysSince, lastCopyText } from '../../core/backup/backup-meta';
import { Backup } from '../../core/backup/backup.service';
import { DatabaseService } from '../../core/database/database.service';
import { DraftStore } from '../../core/draft.service';
import { taxModeOf, taxModeRaw } from '../../domain/draft';
import { ewayState } from '../../domain/eway';
import { isoDate, rupees, shortDate } from '../../domain/format';
import { dueDate, filedPeriods, periodList, returnData } from '../../domain/gstr1';
import type { Codes } from '../../domain/hsn';
import { returnTab } from '../../core/return-view';
import { Bounds } from '../../domain/invoice-list';
import { InvoiceRecord } from '../../domain/invoices';
import { stockState } from '../../domain/items';
import { paymentState, rangeBounds } from '../../domain/ledger';
import { payModeLabel } from '../../domain/payments';
import { billPayState, supplyPayState } from '../../domain/purchase-figures';
import { Purchase } from '../../domain/purchases';
import { ReportBooks, periodFigures, receivables, topSellers, unbilledSupplies } from '../../domain/report-figures';
import { ReportType } from '../../domain/report-tables';
import { money2, normalizeState } from '../../domain/values';
import { WelcomeNotices } from '../../shared/welcome-notices';
import { PageTab, askedAction, askedPreview, chosenTab } from '../invoices/asked-preview';
import { InvoicePreview } from '../invoices/invoice-preview';
import { reportType } from '../reports/chosen-report';
import {
  DASH_ALL_RANGES, DASH_CHART_RANGES, DASH_RANGES, DASH_TOP_RANGES,
  addDays, chartBuckets, chip, dashRange, periodMoney, rangeText, shortMoney,
} from './dashboard-figures';

type Slot = 'a' | 'b' | 'c' | 'd' | 'e' | 'f';

// The first section starts on Today and the second on This month each time the app is opened;
// a choice lasts only while the app stays open.
const chosen = signal<Record<Slot, string>>({ a: 'today', b: 'month', c: 'month', d: 'month', e: 'm6', f: 'fy' });

const NO_BOOKS: ReportBooks = { invoices: [], payments: [], items: [], suppliers: [], purchases: [], supplies: [], expenses: [] };
const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

interface Attention { level: 'bad' | 'warn' | 'info'; n: string; title: string; detail: string; go: string; label: string }

/** A section that cannot be worked out is left out with a warning; the others still show. */
function section<T>(name: string, work: () => T): T | null {
  try {
    return work();
  } catch (error) {
    console.error('Dashboard section failed.', name, error);
    return null;
  }
}

@Component({
  selector: 'app-dashboard-page',
  imports: [NgTemplateOutlet, WelcomeNotices, InvoicePreview],
  templateUrl: './dashboard-page.html',
  host: { style: 'display: contents' },
})
export class DashboardPage {
  private readonly database = inject(DatabaseService);
  private readonly store = inject(DraftStore);
  private readonly backup = inject(Backup);
  private readonly auto = inject(AutoBackup);
  private readonly router = inject(Router);

  protected readonly money = rupees;
  protected readonly date = shortDate;
  protected readonly ranges = DASH_RANGES;
  protected readonly allRanges = DASH_ALL_RANGES;
  protected readonly chartRanges = DASH_CHART_RANGES;
  protected readonly topRanges = DASH_TOP_RANGES;
  protected readonly chosen = chosen;

  private readonly todayDate = isoDate();
  private readonly books = computed<ReportBooks>(() => this.database.data() ?? NO_BOOKS);
  private readonly seller = computed(() => this.store.draft().seller);
  private readonly gst = computed(() => taxModeOf(this.seller()) === 'gst');
  /** The official HSN/SAC list, for the GSTR-1 check. It is large, so it comes in after the page. */
  private readonly codes = signal<Codes | null>(null);
  protected readonly preview = signal<InvoiceRecord | null>(null);

  constructor() {
    if (!this.gst()) return;
    void import('../../domain/hsn')
      .then((lib) => lib.loadCodes())
      .then((codes) => this.codes.set(codes))
      .catch(() => undefined); // offline and not cached yet: the codes are not checked
  }

  /* ----- 1 and 2: a period against the one before ----- */

  private compare(slot: Slot) {
    const range = dashRange(chosen()[slot], this.todayDate);
    const books = this.books();
    return {
      range, dates: rangeText(range),
      now: periodFigures(books, [range.from, range.to]),
      before: periodFigures(books, [range.prevFrom, range.prevTo]),
    };
  }

  protected readonly today = computed(() => section('today', () => {
    const c = this.compare('a');
    const m = periodMoney(this.books(), c.range.from, c.range.to);
    const modes = m.byMode.map(([mode, value]) => `${payModeLabel(mode)} ${rupees(value)}`);
    const out = [m.spentExpenses ? `Expenses ${rupees(m.spentExpenses)}` : '', m.paidSuppliers ? `Suppliers ${rupees(m.paidSuppliers)}` : ''].filter(Boolean).join(' · ');
    return {
      ...c, collected: m.collected, out: m.out,
      // two modes are enough to read at a glance
      modes: modes.length > 2 ? `${modes.slice(0, 2).join(' · ')} · +${modes.length - 2} more` : modes.join(' · '),
      allModes: modes.length > 2 ? modes.join(' · ') : null,
      outText: m.out ? out : 'nothing paid out',
      salesChip: chip(c.now.sales, c.before.sales),
      invoiceChip: chip(c.now.invoices, c.before.invoices),
    };
  }));

  protected readonly month = computed(() => section('month', () => {
    const c = this.compare('b');
    return {
      ...c, gst: this.gst(),
      salesChip: chip(c.now.sales, c.before.sales),
      gstChip: chip(c.now.gst, c.before.gst),
      purchaseChip: chip(c.now.purchases, c.before.purchases, false),
      expenseChip: chip(c.now.expenses, c.before.expenses, false),
      profitChip: chip(c.now.profit, c.before.profit),
    };
  }));

  /* ----- 3: needs attention ----- */

  protected readonly attention = computed(() => section('attention', () => {
    const books = this.books(), today = this.todayDate;
    const items: Attention[] = [];
    const add = (level: Attention['level'], n: number | string, title: string, detail: string, go: string, label = 'Open') =>
      items.push({ level, n: String(n), title, detail, go, label });

    const { totals } = receivables(books);
    if (totals.overdueCount) add('bad', totals.overdueCount, plural(totals.overdueCount, 'Invoice overdue', 'Invoices overdue'), `Customers owe you ${rupees(totals.overdue)} past the due date`, 'report:receivables');
    if (totals.soonCount) add('warn', totals.soonCount, plural(totals.soonCount, 'Invoice due soon', 'Invoices due soon'), `${rupees(totals.soon)} comes due in the next few days`, 'report:receivables');

    const bills = this.unpaidBills();
    const late = bills.filter((x) => x.state.overdue), weekEnd = addDays(today, 7);
    const soon = bills.filter((x) => !x.state.overdue && x.bill.dueDate && x.bill.dueDate <= weekEnd);
    const due = (list: typeof bills) => rupees(money2(list.reduce((a, x) => a + x.state.due, 0)));
    if (late.length) add('bad', late.length, plural(late.length, 'Supplier bill overdue', 'Supplier bills overdue'), `You owe ${due(late)}`, 'purchases');
    if (soon.length) add('warn', soon.length, plural(soon.length, 'Supplier bill due this week', 'Supplier bills due this week'), `${due(soon)} to pay`, 'purchases');

    if (this.gst()) {
      const from = addDays(today, -15), limit = this.store.ewayLimit();
      const eway = books.invoices.filter((r) => ewayState(r, limit) === 'needed' && String(r.invoiceDate || '').slice(0, 10) >= from).length;
      if (eway) add('warn', eway, plural(eway, 'E-way bill to check', 'E-way bills to check'), 'Invoices over ₹50,000 with goods, from the last 15 days, with no e-way bill number saved', 'archive:eway');

      const settings = this.store.gstr1();
      const periods = periodList(books.invoices, settings, today), period = periods[1] ?? periods[0];
      if (period && !filedPeriods(settings).includes(period.id)) {
        const errors = section('gstr1', () => {
          const data = returnData(books.invoices, period, settings, this.codes());
          return data.empty ? null : data.problems.filter((p) => p.level === 'error').length;
        });
        if (errors) add('bad', errors, `GSTR-1 for ${period.label}`, `${plural(errors, 'Problem', 'Problems')} to fix before you file it`, 'gstr', 'Fix');
        else if (errors === 0) add('info', '✓', `GSTR-1 for ${period.label}`, 'Ready to check, and not marked as filed yet', 'gstr');
      }
    }

    const drafts = books.invoices.filter((r) => r.status === 'draft' && r.snapshot['docType'] !== 'quotation').length;
    const quotes = books.invoices.filter((r) => r.status === 'quotation').length;
    if (drafts) add('info', drafts, plural(drafts, 'Draft invoice', 'Draft invoices'), 'Started but not finished', 'archive:draft');
    if (quotes) add('info', quotes, plural(quotes, 'Open quotation', 'Open quotations'), 'Not turned into an invoice yet', 'archive:quotation');
    const low = books.items.filter((item) => ['warning', 'danger', 'out'].includes(stockState(item))).length;
    if (low) add('warn', low, plural(low, 'Item low on stock', 'Items low on stock'), 'Low or out of stock: check before you sell', 'items');
    return items;
  }));

  private unpaidBills() {
    const { purchases, supplies } = this.books();
    return purchases.map((bill) => ({ bill, state: billPayState(bill, supplies) })).filter((x) => x.state.due > 0);
  }

  /* ----- 4: money to collect and to pay ----- */

  private split(parts: [string, number, string][]) {
    const total = parts.reduce((a, p) => a + p[1], 0);
    return {
      label: parts.map((p) => `${p[0]} ${rupees(p[1])}`).join(', '),
      bars: total ? parts.filter((p) => p[1] > 0).map(([label, value, color]) => ({ color, width: `${((value / total) * 100).toFixed(2)}%`, title: `${label}: ${rupees(value)}` })) : [],
      parts: parts.map(([label, value, color]) => ({ label, value, color })),
    };
  }

  protected readonly collect = computed(() => section('collect', () => {
    const books = this.books();
    const range = dashRange(chosen().c, this.todayDate);
    const owed = receivables(books, [range.from, range.to]);
    const { buckets } = owed;
    return {
      all: range.key === 'all', period: range.label.toLowerCase(),
      total: owed.totals.owed, overdue: owed.totals.overdue, customers: owed.people.length,
      top: owed.people.slice(0, 5),
      split: this.split([
        ['On time', money2(buckets.nodue.amount + buckets.current.amount), '#22c55e'],
        ['Late up to 60 days', money2(buckets.d30.amount + buckets.d60.amount), '#f59e0b'],
        ['Late over 60 days', money2(buckets.d90.amount + buckets.d90p.amount), '#dc2626'],
      ]),
      earlier: range.key === 'all' ? 0 : money2(receivables(books).totals.owed - owed.totals.owed),
    };
  }));

  protected readonly pay = computed(() => section('pay', () => {
    const books = this.books(), today = this.todayDate, weekEnd = addDays(today, 7);
    const range = dashRange(chosen().d, today);
    const inRange = (value: string) => !range.from || (String(value || '').slice(0, 10) >= range.from && String(value || '').slice(0, 10) <= range.to);
    const allBills = this.unpaidBills();
    const allChallans = unbilledSupplies(books).map((supply) => ({ supply, state: supplyPayState(supply) })).filter((x) => x.state.due > 0);
    const bills = allBills.filter((x) => inRange(x.bill.billDate)), challans = allChallans.filter((x) => inRange(x.supply.date));
    const sum = (list: readonly { state: { due: number } }[]) => list.reduce((a, x) => a + x.state.due, 0);
    const challanDue = money2(sum(challans));
    const owed = money2(sum(bills) + challanDue);
    const late = money2(sum(bills.filter((x) => x.state.overdue)));
    const soon = money2(sum(bills.filter((x) => !x.state.overdue && x.bill.dueDate && x.bill.dueDate <= weekEnd)));
    const name = (bill: Purchase) => books.suppliers.find((s) => s.id === bill.supplierId)?.name || bill.supplierName || 'Supplier';
    // overdue first, then by due date; bills without one last
    const order = (x: (typeof bills)[number]) => (x.state.overdue ? 0 : x.bill.dueDate ? 1 : 2) * 1e12 + (x.bill.dueDate ? Date.parse(x.bill.dueDate) : 9e11);
    return {
      all: range.key === 'all', period: range.label.toLowerCase(), total: owed, late,
      suppliers: new Set([...bills.map((x) => x.bill.supplierId), ...challans.map((x) => x.supply.supplierId)]).size,
      split: this.split([['Overdue', late, '#dc2626'], ['Due this week', soon, '#f59e0b'], ['Later', money2(owed - late - soon), '#22c55e']]),
      next: [...bills].sort((a, b) => order(a) - order(b)).slice(0, 5).map((x) => ({
        name: name(x.bill), due: x.state.due, overdue: x.state.overdue,
        sub: `${x.bill.billNo || 'Bill'} · ${x.state.overdue ? `${x.state.daysLate} day${x.state.daysLate === 1 ? '' : 's'} overdue` : x.bill.dueDate ? `due ${shortDate(x.bill.dueDate)}` : 'no due date'}`,
      })),
      challans: challans.length, challanDue,
      earlier: range.key === 'all' ? 0 : money2(sum(allBills) + sum(allChallans) - owed),
    };
  }));

  /* ----- 5: recent invoices and payments ----- */

  protected readonly recent = computed(() => section('recent', () => {
    const books = this.books();
    const chips: Record<string, [string, string, string]> = { paid: ['Paid', '#dcfce7', '#166534'], part: ['Part paid', '#fef9c3', '#854d0e'], notpaid: ['Not paid', '#fee2e2', '#991b1b'] };
    return {
      invoices: books.invoices.map((record, index) => ({ record, index })).filter((x) => x.record.status === 'saved')
        .sort((a, b) => String(b.record.invoiceDate).localeCompare(String(a.record.invoiceDate)) || b.index - a.index).slice(0, 5)
        .map(({ record }) => ({ record, chip: chips[paymentState(books, record).state] ?? chips['notpaid'] })),
      payments: books.payments.map((payment, index) => ({ payment, index })).filter((x) => x.payment.mode !== 'credit' && +x.payment.amount > 0)
        .sort((a, b) => String(b.payment.date).localeCompare(String(a.payment.date)) || b.index - a.index).slice(0, 5)
        .map(({ payment }) => ({ payment, sub: `${payment.invoiceNo} · ${shortDate(payment.date)} · ${payModeLabel(payment.mode)}` })),
    };
  }));

  /* ----- 6: charts and the best sellers ----- */

  protected readonly chart = computed(() => section('chart', () => {
    const books = this.books(), key = chosen().e;
    const months = chartBuckets(key, this.todayDate).map((bucket) => {
      const figures = periodFigures(books, [bucket.from, bucket.to]);
      return { ...bucket, sales: figures.sales, purchases: figures.purchases };
    });
    const max = Math.max(1, ...months.flatMap((m) => [m.sales, m.purchases]));
    const dense = months.length > 12;
    const height = (value: number) => `${Math.max(value > 0 ? 2 : 0, (value / max) * 100).toFixed(1)}%`;
    return {
      dense, name: (this.chartRanges.find((r) => r[0] === key)?.[1] ?? '').toLowerCase(),
      sales: money2(months.reduce((a, m) => a + m.sales, 0)), purchases: money2(months.reduce((a, m) => a + m.purchases, 0)),
      bars: months.map((m) => ({
        label: m.label, title: `${m.name}: sales ${rupees(m.sales)}, purchases ${rupees(m.purchases)}`,
        salesHeight: height(m.sales), purchaseHeight: height(m.purchases),
        salesText: m.sales > 0 && !dense ? shortMoney(m.sales) : '', purchaseText: m.purchases > 0 && !dense ? shortMoney(m.purchases) : '',
      })),
    };
  }));

  protected readonly top = computed(() => section('top', () => {
    const key = chosen().f;
    let label = 'all time';
    let bounds: Bounds = ['', ''];
    if (key === 'fy') {
      label = 'this financial year';
      bounds = rangeBounds('this-fy', ['', '']);
    } else if (key !== 'all') {
      const range = dashRange(key, this.todayDate);
      label = range.label.toLowerCase();
      bounds = [range.from, range.to];
    }
    const { customers, items } = topSellers(this.books(), bounds);
    return { label, customers, items: items.map((r) => ({ ...r, sold: `${+r.qty.toFixed(2)} sold` })) };
  }));

  /* ----- 7: due dates ----- */

  protected readonly due = computed(() => section('due', () => {
    if (!this.gst()) {
      return {
        gst: false as const, rows: [],
        note: taxModeRaw(this.seller()) === 'composition'
          ? 'A composition seller pays tax with CMP-08 (usually due on the 18th of the month after each quarter) and files GSTR-4 once a year (usually by 30 June).'
          : 'Your tax type has no GST returns to file.',
      };
    }
    const settings = this.store.gstr1(), state = normalizeState(this.seller().state), today = this.todayDate;
    const periods = periodList(this.books().invoices, settings, today);
    const ended = periods[1] ?? periods[0], current = periods[1] ? periods[0] : null;
    const row = (form: 'GSTR-1' | 'GSTR-3B', period: (typeof periods)[number], go: string, note = '') => {
      const date = dueDate(period, form, settings, state);
      const filed = form === 'GSTR-1' && filedPeriods(settings).includes(period.id);
      const left = Math.round((Date.parse(date) - Date.parse(today)) / 86400000);
      const tag = filed ? { cls: 'due-tag is-soon', text: 'Marked as filed' }
        : left < 0 ? { cls: 'due-tag is-overdue', text: `${-left} day${left === -1 ? '' : 's'} late` }
          : left === 0 ? { cls: 'due-tag is-soon', text: 'Due today' }
            : left <= 5 ? { cls: 'due-tag is-soon', text: `In ${left} day${left === 1 ? '' : 's'}` }
              : { cls: 'text-muted', text: `In ${left} days` };
      return { form, period: period.label, sub: `due ${shortDate(date)}${note}`, tag, filed, go };
    };
    const rows = [row('GSTR-1', ended, 'gstr1'), row('GSTR-3B', ended, 'gstr3b', ' · filing is not tracked here')];
    if (current) rows.push(row('GSTR-1', current, 'gstr1'), row('GSTR-3B', current, 'gstr3b'));
    return {
      gst: true as const, rows,
      note: settings.frequency === 'quarterly'
        ? 'Quarterly (QRMP): the tax for the first two months is paid by challan PMT-06 by the 25th of the next month. GSTR-3B for the quarter is due on the 22nd or the 24th depending on your state.'
        : 'Monthly filing. Late filing has a daily fee and interest on the tax. A month with no sales still needs a nil return.',
    };
  }));

  /* ----- 8: data and backup ----- */

  protected readonly data = computed(() => section('data', () => {
    const books = this.database.data(), meta = this.backup.meta();
    const counts = [
      `${books?.invoices.filter((r) => r.status === 'saved').length ?? 0} invoices`, `${books?.customers.length ?? 0} customers`,
      `${books?.items.length ?? 0} items`, `${books?.suppliers.length ?? 0} suppliers`,
      `${books?.purchases.length ?? 0} purchase bills`, `${books?.expenses.length ?? 0} expenses`,
    ].join(' · ');
    const [state, label] = backupState(meta);
    const days = meta.lastBackup ? daysSince(meta.lastBackup) : 0;
    const when = meta.lastBackup
      ? `${new Date(meta.lastBackup).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })} (${days <= 0 ? 'today' : `${days} day${days === 1 ? '' : 's'} ago`})`
      : 'never from this browser';

    // automatic backup: off, on and working, or on but waiting for something
    const every = AUTO_DAYS.find(([value]) => value === meta.autoDays)?.[1] ?? `Every ${meta.autoDays || 7} days`;
    const on = `On · ${every.toLowerCase()}`;
    let auto: { head: string; cls: string; sub: string; off?: boolean };
    if (!autoActive(meta)) auto = { head: 'Off', cls: 'dash-warn', sub: 'It saves a copy to a second folder by itself.', off: true };
    else if (this.auto.notice() === 'password') auto = { head: 'On · password needed', cls: 'dash-warn', sub: 'Enter the backup password once so the copies can start.' };
    else if (this.auto.notice() === 'permission' || this.auto.needsPermission()) auto = { head: 'On · folder needs permission', cls: 'dash-warn', sub: 'Open Backup & Restore and allow the folder again.' };
    else if (this.auto.problem()) auto = { head: 'On · problem', cls: 'text-danger', sub: this.auto.problem() };
    else if (autoDue(meta)) auto = { head: on, cls: 'dash-warn', sub: `A copy is due. ${lastCopyText(meta)}` };
    else auto = { head: on, cls: 'text-success', sub: `${lastCopyText(meta)} Folder: ${meta.autoFolderName}${meta.autoLock ? ', locked with a password' : ''}.` };

    return { counts, connected: this.database.connected(), ok: state === 'ok', label, when, auto };
  }));

  /* ----- actions ----- */

  protected choose(slot: Slot, key: string): void {
    chosen.update((c) => ({ ...c, [slot]: key }));
  }

  /** Opens the page behind a figure. */
  protected go(target: string): void {
    const [kind, what] = target.split(':');
    if (kind === 'report') {
      reportType.set(what as ReportType);
      void this.router.navigate(['/reports']);
    } else if (kind === 'archive') {
      chosenTab.set(what as PageTab);
      void this.router.navigate(['/invoices']);
    } else if (kind === 'gstr' || kind === 'gstr1' || kind === 'gstr3b') {
      if (kind !== 'gstr') returnTab.set(kind);
      void this.router.navigate(['/gst-return']);
    }
    else void this.router.navigate([`/${kind}`]);
  }

  protected keyGo(event: Event, target: string): void {
    event.preventDefault();
    this.go(target);
  }

  /** As in the original: leaving the invoice on view lands on View All Invoices. */
  protected closePreview(): void {
    this.preview.set(null);
    void this.router.navigate(['/invoices']);
  }

  /** A button on the invoice on view that needs View All Invoices. */
  protected handOver(action: 'cancel' | 'credit' | 'debit' | 'eway', record: InvoiceRecord): void {
    askedAction.set({ action, record });
    askedPreview.set(record);
    chosenTab.set('saved');
    this.preview.set(null);
    void this.router.navigate(['/invoices']);
  }
}
