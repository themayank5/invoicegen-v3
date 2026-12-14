import { Component, computed, inject, signal } from '@angular/core';
import { DatabaseService } from '../../core/database/database.service';
import { DraftStore } from '../../core/draft.service';
import { Customer } from '../../domain/customers';
import { taxModeOf } from '../../domain/draft';
import { rupees, shortDate } from '../../domain/format';
import { Bounds, monthBounds } from '../../domain/invoice-list';
import { rangeBounds } from '../../domain/ledger';
import { financialYearLabel } from '../../domain/numbering';
import { AgeBucket, Group, MONTH_NAMES, Receivables, ReportBooks, aggregate, byTotal, headsTotal, monthLabel } from '../../domain/report-figures';
import { Cell, Kind, REPORT_RANGES, ReportType, SalesGroup, Table, cellText, partyRecords, reportTable, reportTypes } from '../../domain/report-tables';
import { downloadBlob } from '../../shared/download';
import { MobileCards } from '../../shared/mobile-cards';
import { Toasts } from '../../shared/toasts';
import { CustomerStatement } from '../customers/customer-statement';
import { reportChartBy, reportDates, reportGroup, reportParty, reportRange, reportType } from './chosen-report';
import { csvFile, exportFileName, savePdf, xlsxFile } from './report-export';
import { shortMoney } from '../dashboard/dashboard-figures';

const NO_BOOKS: ReportBooks = { invoices: [], payments: [], items: [], suppliers: [], purchases: [], supplies: [], expenses: [] };
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

const AGEING: readonly (readonly [AgeBucket, string, string])[] = [
  ['nodue', 'No due date', '#94a3b8'], ['current', 'Not yet due', '#22c55e'], ['d30', '1–30 days late', '#eab308'],
  ['d60', '31–60 days late', '#f97316'], ['d90', '61–90 days late', '#ef4444'], ['d90p', 'Over 90 days late', '#991b1b'],
];
const PDF_TOAST = 'report-pdf';

interface Card { color: string; label: string; value: string; sub: string }

@Component({
  selector: 'app-reports-page',
  imports: [CustomerStatement, MobileCards],
  templateUrl: './reports-page.html',
  host: { style: 'display: contents' },
})
export class ReportsPage {
  protected readonly database = inject(DatabaseService);
  private readonly store = inject(DraftStore);
  private readonly toasts = inject(Toasts);

  protected readonly ranges = REPORT_RANGES;
  protected readonly range = reportRange;
  protected readonly dates = reportDates;
  protected readonly group = reportGroup;
  protected readonly chartBy = reportChartBy;
  protected readonly party = reportParty;
  protected readonly money = rupees;
  protected readonly statementFor = signal<Customer | null>(null);
  protected readonly groups: readonly (readonly [SalesGroup, string])[] = [['customer', 'By customer'], ['item', 'By item'], ['month', 'By month']];

  private readonly books = computed<ReportBooks>(() => this.database.data() ?? NO_BOOKS);
  private readonly gst = computed(() => taxModeOf(this.store.draft().seller) === 'gst');
  protected readonly types = computed(() => reportTypes(this.gst()));
  /** A GST report goes when the business stops charging GST. */
  protected readonly type = computed<ReportType>(() => (this.types().some(([key]) => key === reportType()) ? reportType() : 'sales'));

  private readonly bounds = computed<Bounds>(() => {
    const range = reportRange();
    if (range === 'custom') return reportDates();
    if (range === 'this-month' || range === 'last-month') return monthBounds(range === 'this-month' ? 0 : -1);
    if (range === 'this-quarter' || range === 'this-fy') return rangeBounds(range, reportDates());
    return ['', ''];
  });
  private readonly agg = computed(() => aggregate(this.books(), this.bounds()));
  protected readonly table = computed<Table>(() => reportTable(this.books(), this.agg(), {
    type: this.type(), group: reportGroup(), party: reportParty(), bounds: this.bounds(),
  }));

  private periodLabel(): string {
    const [from, to] = this.bounds();
    const named = REPORT_RANGES.find(([value]) => value === reportRange())?.[1] ?? 'All time';
    return from || to ? `${named} (${from ? shortDate(from) : 'start'} to ${to ? shortDate(to) : 'today'})` : named;
  }

  /* ----- the four cards ----- */

  protected readonly cards = computed<Card[]>(() => {
    const type = this.type(), table = this.table(), agg = this.agg(), party = reportParty();
    const card = (color: string, label: string, value: string, sub: string): Card => ({ color, label, value, sub });
    // one customer chosen: the cards show only their figures
    const oneParty = type === 'party' && !!party;
    const mine = oneParty ? partyRecords(agg, party) : null;
    const t = mine
      ? { count: mine.length, taxable: mine.reduce((a, r) => a + r.taxable, 0), tax: mine.reduce((a, r) => a + r.tax, 0), total: mine.reduce((a, r) => a + r.total, 0) }
      : agg.totals;

    if (type === 'gst') {
      const f = (table.foot ?? ['', 0, 0, 0, 0, 0]) as number[];
      return [
        card('kpi-blue', 'Taxable Value', rupees(f[1]), 'Sales before GST'),
        card('kpi-green', 'CGST + SGST', rupees(round2(f[2] + f[3])), 'Sales within your state'),
        card('kpi-violet', 'IGST', rupees(f[4]), 'Sales to other states'),
        card('kpi-rose', 'Total GST', rupees(f[5]), count(t.count, 'saved invoice')),
      ];
    }
    if (table.receivables) {
      const { totals, people } = table.receivables;
      return [
        card('kpi-amber', 'Total Owed', rupees(totals.owed), totals.count ? `${count(totals.count, 'invoice')} not fully paid` : 'Every invoice is paid'),
        card('kpi-rose', 'Overdue', rupees(totals.overdue), totals.overdueCount ? `${count(totals.overdueCount, 'invoice')} past the due date` : 'Nothing is late'),
        card('kpi-violet', 'Due in 7 Days', rupees(totals.soon), totals.soonCount ? count(totals.soonCount, 'invoice') : 'Nothing due this week'),
        card('kpi-blue', 'Customers Who Owe', String(people.length), people[0] ? `Most: ${people[0].name}` : 'Nobody owes you'),
      ];
    }
    if (table.pl) {
      const p = table.pl;
      return [
        card('kpi-blue', 'Sales (before GST)', rupees(round2(p.sales)), `Gross profit ${rupees(round2(p.gross))}`),
        card('kpi-amber', 'Cost of Goods Sold', rupees(round2(p.cogs)), p.uncosted ? `${count(p.uncosted, 'item')} without a purchase price` : 'Qty sold × purchase price'),
        card('kpi-violet', 'Expenses', rupees(round2(p.expenses)), 'Rent, salaries, bills and more'),
        card(p.net >= 0 ? 'kpi-green' : 'kpi-rose', p.net >= 0 ? 'Net Profit' : 'Net Loss', rupees(round2(Math.abs(p.net))), p.sales ? `${p.margin.toFixed(1)}% of sales` : 'No sales in this period'),
      ];
    }
    if (table.gstpay) {
      const { out, credit, lost } = table.gstpay;
      const collected = out.cgst + out.sgst + out.igst, claimed = credit.cgst + credit.sgst + credit.igst, net = round2(collected - claimed);
      return [
        card('kpi-blue', 'GST Collected', rupees(round2(collected)), 'On sales, after credit notes'),
        card('kpi-violet', 'GST credit (estimate)', rupees(round2(claimed)), 'Purchase bills and expenses; claim only what the portal allows'),
        card(net > 0 ? 'kpi-rose' : 'kpi-green', net > 0 ? 'GST To Pay' : 'Credit To Carry Forward', rupees(Math.abs(net)), net > 0 ? 'Collected minus credit' : 'More credit than GST collected'),
        card('kpi-amber', 'GST You Cannot Claim', rupees(lost), lost ? "Bills without the supplier's GSTIN" : 'Every GST bill has a GSTIN'),
      ];
    }
    if (table.profit) {
      const p = table.profit;
      return [
        card('kpi-blue', 'Sales (before GST)', rupees(round2(p.revenue)), 'Items with a purchase price'),
        card('kpi-amber', 'Cost', rupees(round2(p.cost)), 'Qty sold × purchase price'),
        card(p.profit >= 0 ? 'kpi-green' : 'kpi-rose', 'Profit', rupees(round2(p.profit)), p.profit >= 0 ? 'Sales minus cost' : 'A loss in this period'),
        card('kpi-violet', 'Margin', `${p.margin.toFixed(1)}%`, p.missing ? `${count(p.missing, 'item')} without a cost` : 'All items have a cost'),
      ];
    }
    const less = agg.totals.creditNotes && !oneParty ? ` · less ${rupees(round2(agg.totals.credited))} credit notes` : '';
    return [
      card('kpi-blue', 'Total Sales', rupees(t.total), `${count(t.count, 'saved invoice')}${less}`),
      card('kpi-green', 'Taxable Value', rupees(round2(t.taxable)), 'Sales before GST'),
      card('kpi-violet', 'GST Collected', rupees(round2(t.tax)), 'CGST + SGST + IGST'),
      card('kpi-rose', 'Average Invoice', rupees(t.count ? t.total / t.count : 0), t.count ? 'Per saved invoice' : 'No saved invoices'),
    ];
  });

  /* ----- what stands above the table ----- */

  /** Revenue by month (the last 24) or by financial year, with the five best customers and items. */
  protected readonly sales = computed(() => {
    if (this.type() !== 'sales') return null;
    const agg = this.agg(), byYear = reportChartBy() === 'fy';
    let points: { label: string; value: number; tip: string }[] = [];
    if (byYear) {
      const years = new Map<string, number>();
      for (const invoice of agg.invoices) {
        const key = financialYearLabel(invoice.invoiceDate);
        years.set(key, (years.get(key) || 0) + (+invoice.total || 0));
      }
      points = [...years.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([key, value]) => ({ label: `FY ${key}`, value, tip: `Financial year 20${key.slice(0, 2)}-${key.slice(3)}` }));
    } else {
      const keys = [...agg.months.keys()].filter((key) => key !== 'unknown').sort();
      if (keys.length) {
        let [y, m] = keys[0].split('-').map(Number);
        const [lastYear, lastMonth] = keys[keys.length - 1].split('-').map(Number);
        while (y < lastYear || (y === lastYear && m <= lastMonth)) {
          const key = `${y}-${String(m).padStart(2, '0')}`;
          points.push({ label: `${MONTH_NAMES[m - 1]} ${String(y).slice(2)}`, value: agg.months.get(key)?.total || 0, tip: monthLabel(key) });
          if (++m > 12) { m = 1; y++; }
        }
        points = points.slice(-24);
      }
    }
    const max = Math.max(...points.map((p) => p.value), 0) || 1;
    const bars = !points.length || points.every((p) => !p.value) ? [] : points.map((p) => ({
      label: p.label,
      title: `${p.tip}: ${rupees(p.value)}`,
      height: `${Math.max(p.value > 0 ? 2 : 0, (p.value / max) * 100).toFixed(1)}%`,
      text: p.value && (points.length <= 12 || p.value === max) ? shortMoney(p.value) : '',
    }));
    const top = (title: string, map: Map<string, Group>) => {
      const rows = byTotal(map).slice(0, 5);
      const most = rows.length ? rows[0].total || 1 : 1;
      return { title, rows: rows.map((r) => ({ name: r.label, value: rupees(round2(r.total)), width: `${((r.total / most) * 100).toFixed(1)}%` })) };
    };
    return {
      bars, label: `Revenue by ${byYear ? 'financial year' : 'month'}`,
      tops: [top('Top 5 customers', agg.customers), top('Top 5 items', agg.items)],
    };
  });

  protected readonly gstHeads = computed(() => {
    const g = this.table().gstpay;
    if (!g) return null;
    const row = (label: string, heads: { cgst: number; sgst: number; igst: number }, cls = '') => ({
      label, cls,
      values: [heads.cgst, heads.sgst, heads.igst].map((v) => cellText(round2(v), 'money')),
      total: cellText(headsTotal(heads), 'money'),
    });
    const { out, credit } = g;
    return [
      row('GST collected on sales', out),
      row('Less: GST credit', { cgst: -credit.cgst, sgst: -credit.sgst, igst: -credit.igst }),
      row('Estimated GST position', { cgst: out.cgst - credit.cgst, sgst: out.sgst - credit.sgst, igst: out.igst - credit.igst }, 'rp-strong'),
    ];
  });

  protected readonly plBars = computed(() => {
    const p = this.table().pl;
    if (!p) return null;
    const max = Math.max(p.sales, 1);
    const bar = (label: string, value: number, cls: string) => ({
      label, cls, value: rupees(round2(value)), width: `${Math.max(0, Math.min(100, (value / max) * 100)).toFixed(1)}%`,
    });
    return [
      bar('Sales', p.sales, 'is-sales'), bar('Cost of goods', p.cogs, 'is-cost'), bar('Expenses', p.expenses, 'is-exp'),
      bar(p.net >= 0 ? 'Net profit' : 'Net loss', Math.abs(p.net), p.net >= 0 ? 'is-profit' : 'is-loss'),
    ];
  });

  protected readonly ageing = computed(() => {
    const data: Receivables | undefined = this.table().receivables;
    if (!data) return null;
    const total = data.totals.owed;
    const top = data.people.slice(0, 5);
    const max = top.length ? top[0].owed || 1 : 1;
    return {
      total,
      bar: total ? AGEING.filter(([key]) => data.buckets[key].amount > 0).map(([key, label, color]) => ({
        color, width: `${((data.buckets[key].amount / total) * 100).toFixed(2)}%`, title: `${label}: ${rupees(data.buckets[key].amount)}`,
      })) : [],
      legend: AGEING.map(([key, label, color]) => {
        const b = data.buckets[key];
        return { label, color, empty: !b.amount, amount: b.amount ? rupees(b.amount) : '—', count: b.count ? count(b.count, 'invoice') : '' };
      }),
      top: top.map((p) => ({ name: p.name, owed: rupees(p.owed), overdue: p.overdue ? rupees(p.overdue) : '', width: `${((p.owed / max) * 100).toFixed(1)}%` })),
    };
  });

  /* ----- the table ----- */

  protected readonly rows = computed(() => {
    const table = this.table(), customers = this.database.data()?.customers ?? [];
    return table.rows.map((row, i) => ({
      strong: table.strong?.includes(i) ?? false,
      cells: row.map((value, c) => {
        const { kind, h } = table.cols[c];
        const name = String(value).trim().toLowerCase();
        return {
          text: cellText(value, kind),
          unknown: value === null,
          // a date or document number is not broken across lines
          keep: kind === 'text' && /^(\d{1,2} \w{3,4} \d{4}|[A-Za-z]+\/\d{2}-\d{2}\/\d+)$/.test(String(value ?? '')),
          right: kind !== 'text',
          bold: kind === 'money' && c === row.length - 1 && h === 'Total',
          customer: table.statementLinks && c === 0 ? customers.find((x) => String(x.name || '').trim().toLowerCase() === name) : undefined,
          party: table.partyLinks && c === 0 ? String(value) : '',
        };
      }),
    }));
  });

  protected footText(value: Cell, kind: Kind): string {
    return value === '' ? '' : kind === 'text' ? String(value) : cellText(value, kind);
  }

  /* ----- actions ----- */

  protected chooseRange(value: string): void {
    reportRange.set(value);
    // a custom range starts as this month
    if (value === 'custom' && !reportDates()[0] && !reportDates()[1]) reportDates.set(monthBounds(0));
  }

  protected setDate(end: 0 | 1, value: string): void {
    reportDates.update((d) => (end === 0 ? [value, d[1]] : [d[0], value]));
  }

  protected chooseType(type: ReportType): void {
    reportType.set(type);
    reportParty.set('');
  }

  protected async download(kind: 'csv' | 'xlsx' | 'pdf'): Promise<void> {
    const table = this.table();
    if (!table.rows.length) return;
    try {
      if (kind === 'csv') downloadBlob(csvFile(table), exportFileName(table, 'csv'));
      else if (kind === 'xlsx') downloadBlob(await xlsxFile(table), exportFileName(table, 'xlsx'));
      else {
        this.toasts.show('Creating the PDF…', 'info', { key: PDF_TOAST });
        await savePdf(table, this.store.draft().seller.name, this.periodLabel());
        this.toasts.show('PDF saved to your Downloads folder.', 'success', { key: PDF_TOAST });
      }
    } catch (error) {
      console.warn('Report export failed.', error);
      this.toasts.show('Could not create that file. Try CSV or Excel instead.', 'error');
    }
  }
}
