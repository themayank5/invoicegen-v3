import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { DatabaseService } from '../../core/database/database.service';
import { removeExpense } from '../../core/database/save-expenses';
import {
  EXPENSE_COLUMNS, EXPENSE_RANGES, ExpenseSort, ExpenseSortKey, categoryTiles, expenseClaimable, expenseFigures,
  expenseGst, expenseList, expenseSum, inExpenseRange, nextExpenseSort,
} from '../../domain/expense-rows';
import { Expense } from '../../domain/expenses';
import { rupees, shortDate } from '../../domain/format';
import { StatementRange } from '../../domain/ledger';
import { payModeLabel } from '../../domain/payments';
import { Confirm } from '../../shared/confirm';
import { MobileCards } from '../../shared/mobile-cards';
import { Pager } from '../../shared/pager';
import { Toasts } from '../../shared/toasts';
import { ExpenseDrawer, SavedExpense } from './expense-drawer';

/** The drawer: adding, or editing one expense. */
type Open = { expense: Expense | null };

@Component({
  selector: 'app-expenses-page',
  imports: [Pager, MobileCards, ExpenseDrawer],
  templateUrl: './expenses-page.html',
  host: { style: 'display: contents' },
})
export class ExpensesPage {
  protected readonly database = inject(DatabaseService);
  private readonly toasts = inject(Toasts);
  private readonly confirm = inject(Confirm);

  protected readonly columns = EXPENSE_COLUMNS;
  protected readonly ranges = EXPENSE_RANGES;
  protected readonly money = rupees;
  protected readonly date = shortDate;
  protected readonly gst = expenseGst;
  protected readonly claimable = expenseClaimable;
  protected readonly payMode = payModeLabel;

  protected readonly range = signal<StatementRange>('this-fy');
  protected readonly category = signal('');
  protected readonly search = signal('');
  /** More categories than fit on one line: all of them are shown. */
  protected readonly expanded = signal(false);
  protected readonly sort = signal<ExpenseSort>({ key: null, dir: 'asc' });
  protected readonly pageSize = signal(10);
  protected readonly open = signal<Open | null>(null);

  protected readonly all = computed(() => this.database.data()?.expenses ?? []);
  private readonly inPeriod = computed(() => this.all().filter((x) => inExpenseRange(x, this.range())));
  protected readonly filtered = computed(() => expenseList(this.inPeriod(), this.category(), this.search(), this.sort()));
  protected readonly filteredTotal = computed(() => expenseSum(this.filtered()));
  protected readonly categories = computed(() => categoryTiles(this.inPeriod(), this.category(), this.expanded()));

  // back to page 1 on a new search, period, category or sorting, and never past the last page
  private readonly lastPage = computed(() => Math.max(1, Math.ceil(this.filtered().length / this.pageSize())));
  protected readonly page = linkedSignal<{ view: string; last: number }, number>({
    source: () => ({ view: JSON.stringify([this.search(), this.range(), this.category(), this.sort()]), last: this.lastPage() }),
    computation: ({ view, last }, previous) => (!previous || previous.source.view !== view ? 1 : Math.min(previous.value, last)),
  });
  protected readonly pageRows = computed(() => {
    const start = (this.page() - 1) * this.pageSize();
    return this.filtered().slice(start, start + this.pageSize());
  });

  protected readonly cards = computed(() => {
    const f = expenseFigures(this.all());
    const change = f.difference > 0 ? `${rupees(f.difference)} more than last month` : f.difference < 0 ? `${rupees(-f.difference)} less than last month` : 'the same as last month';
    const count = (n: number) => `${n} expense${n === 1 ? '' : 's'}`;
    return [
      { color: 'kpi-blue', label: 'This Month', value: rupees(f.month), sub: count(f.monthCount) + (f.lastMonthCount ? ` · ${change}` : '') },
      { color: 'kpi-green', label: 'This Financial Year', value: rupees(f.year), sub: count(f.yearCount) },
      { color: 'kpi-violet', label: 'GST credit (estimate)', value: rupees(f.credit), sub: 'This financial year, from GST bills with the GSTIN, not blocked' },
      { color: 'kpi-amber', label: 'Biggest This Month', value: f.top ? f.top[0] : '—', sub: f.top ? rupees(f.top[1]) : 'No expenses this month' },
    ];
  });

  protected sortBy(key: ExpenseSortKey): void {
    this.sort.update((s) => nextExpenseSort(s, key));
  }

  protected chooseCategory(value: string): void {
    this.category.update((chosen) => (chosen === value ? '' : value));
  }

  protected showMore(open: boolean): void {
    this.expanded.set(open);
    if (!open) this.category.set(''); // a hidden category cannot stay chosen
  }

  protected onSaved(saved: SavedExpense): void {
    this.open.set(null);
    if (!inExpenseRange(saved.expense, this.range())) this.range.set('all'); // keep the new expense in view
    this.toasts.show(saved.message, 'success');
  }

  protected async remove(x: Expense): Promise<void> {
    const message = `${x.category}, ${rupees(x.total)}${x.paidTo ? ` to ${x.paidTo}` : ''} on ${shortDate(x.date)} will be deleted.`;
    if (!(await this.confirm.ask('Delete this expense?', message, 'Delete Expense'))) return;
    try {
      await this.database.updateExpenses(removeExpense(x));
      this.toasts.show('Expense deleted.', 'info');
    } catch (error) {
      this.toasts.show((error as Error).message, 'error');
    }
  }
}
