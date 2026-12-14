import { Component, ElementRef, afterNextRender, computed, inject, input, linkedSignal, output, signal, viewChild } from '@angular/core';
import { FormField, form, maxLength } from '@angular/forms/signals';
import { DatabaseService } from '../../core/database/database.service';
import { DraftStore } from '../../core/draft.service';
import { addExpense, replaceExpense } from '../../core/database/save-expenses';
import { categoriesInUse, expenseClaimable, expenseGst, expenseSplit } from '../../domain/expense-rows';
import { Expense } from '../../domain/expenses';
import { isoDate, rupees } from '../../domain/format';
import { PAY_CHOICES, defaultPayMode, rememberPayMode } from '../../domain/payments';
import { checkGstin } from '../../domain/validation';
import { newRecordId, normalizeState } from '../../domain/values';

export interface SavedExpense { expense: Expense; message: string }

type Field = 'date' | 'category' | 'total' | 'gstin';

/** Adds an expense, or edits the one given. */
@Component({
  selector: 'app-expense-drawer',
  imports: [FormField],
  templateUrl: './expense-drawer.html',
  host: { '(document:keydown.escape)': 'closed.emit()' },
})
export class ExpenseDrawer {
  readonly expense = input<Expense | null>(null);
  /** The category the list is showing: a new expense starts with it. */
  readonly startCategory = input('');
  readonly closed = output<void>();
  readonly saved = output<SavedExpense>();

  private readonly database = inject(DatabaseService);
  private readonly store = inject(DraftStore);
  private readonly categoryBox = viewChild.required<ElementRef<HTMLInputElement>>('categoryBox');
  private readonly totalBox = viewChild.required<ElementRef<HTMLInputElement>>('totalBox');

  protected readonly today = isoDate();
  protected readonly rates = [5, 12, 18, 28, 40];
  protected readonly modes = PAY_CHOICES;
  protected readonly money = rupees;

  private readonly list = computed(() => this.database.data()?.expenses ?? []);
  protected readonly categories = computed(() => categoriesInUse(this.list()));
  protected readonly payees = computed(() =>
    [...new Set([...this.list().map((x) => x.paidTo), ...(this.database.data()?.suppliers.map((s) => s.name) ?? [])].filter(Boolean))].sort());

  protected readonly model = linkedSignal(() => {
    const x = this.expense();
    if (x) {
      return {
        date: x.date, category: x.category, total: x.total.toFixed(2), paidTo: x.paidTo, payMode: x.payMode, reference: x.reference,
        hasGst: expenseGst(x) > 0, gstRate: x.gstRate || 18, billNo: x.billNo, gstin: x.gstin, note: x.note, blocked: x.blocked,
      };
    }
    const last = [...this.list()].sort((a, b) => b.created.localeCompare(a.created))[0];
    return {
      date: isoDate(), category: this.startCategory(), total: '', paidTo: '', payMode: last?.payMode || defaultPayMode(), reference: '',
      hasGst: false, gstRate: 18, billNo: '', gstin: '', note: '', blocked: false,
    };
  });
  protected readonly fields = form(this.model, (path) => {
    maxLength(path.category, 40);
    maxLength(path.paidTo, 80);
    maxLength(path.reference, 60);
    maxLength(path.billNo, 40);
    maxLength(path.gstin, 15);
    maxLength(path.note, 200);
  });
  /** A mode the list does not have shows as the first choice, and is kept unless another is picked. */
  protected readonly shownMode = computed(() => (this.modes.some(([key]) => key === this.model().payMode) ? this.model().payMode : this.modes[0][0]));

  private readonly ownState = computed(() => normalizeState(this.store.business()?.state));
  protected readonly split = computed(() => {
    const d = this.model();
    return expenseSplit(d.total, d.gstRate, d.gstin.toUpperCase(), this.ownState());
  });

  protected readonly error = signal('');
  /** The box the message is about. */
  protected readonly wrong = signal<Field | null>(null);
  protected readonly busy = signal(false);

  constructor() {
    afterNextRender(() => (this.expense() ? this.totalBox() : this.categoryBox()).nativeElement.focus());
  }

  protected set(change: Partial<ReturnType<typeof this.model>>): void {
    this.model.update((m) => ({ ...m, ...change }));
  }

  protected clearError(): void {
    this.error.set('');
    this.wrong.set(null);
  }

  /** Only digits and one decimal point. */
  protected onTotal(event: Event): void {
    const box = event.target as HTMLInputElement;
    const clean = box.value.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1');
    if (clean !== box.value) box.value = clean;
    this.set({ total: clean });
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy()) return;
    this.clearError();
    const d = this.model();
    const formElement = event.target as HTMLFormElement;

    const fail = (field: Field, message: string) => {
      this.wrong.set(field);
      this.error.set(message);
      formElement.querySelector<HTMLElement>(`[data-field="${field}"]`)?.focus();
    };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date)) return fail('date', 'Choose the date you paid.');
    if (d.date > isoDate()) return fail('date', 'The date cannot be in the future.');
    const category = d.category.trim();
    if (!category) return fail('category', 'Choose a category, for example Rent or Electricity.');
    const totalText = d.total.replace(/[,\s₹]/g, '');
    if (!/^\d+(\.\d{1,2})?$/.test(totalText) || !(Number(totalText) > 0)) return fail('total', 'Enter the amount paid, for example 15000 or 1250.50.');
    const gstin = d.hasGst ? d.gstin.trim().toUpperCase() : '';
    if (gstin && checkGstin(gstin).status === 'error') return fail('gstin', 'This GSTIN is not valid. Check it, or leave it blank.');

    const original = this.expense();
    const split = expenseSplit(totalText, d.hasGst ? d.gstRate : 0, gstin, this.ownState());
    const record: Expense = {
      id: original?.id || newRecordId('E'), date: d.date, category, paidTo: d.paidTo.trim(), billNo: d.hasGst ? d.billNo.trim() : '', gstin,
      taxable: split.taxable, gstRate: d.hasGst ? Number(d.gstRate) : 0, cgst: split.cgst, sgst: split.sgst, igst: split.igst, total: split.total,
      payMode: d.payMode || 'cash', reference: d.reference.trim(), note: d.note.trim(), created: original?.created || new Date().toISOString(),
      blocked: d.hasGst && d.blocked,
    };

    this.busy.set(true);
    try {
      await this.database.updateExpenses(original ? replaceExpense(original, record) : addExpense(record));
      rememberPayMode(record.payMode);
      this.saved.emit({
        expense: record,
        message: `${original ? 'Expense updated' : 'Expense saved'}: ${category} ${rupees(record.total)}${record.paidTo ? ` to ${record.paidTo}` : ''}.`
          + (expenseClaimable(record) ? ` GST credit ${rupees(expenseGst(record))}.` : ''),
      });
    } catch (error) {
      this.error.set((error as Error).message || 'Could not save the expense.');
    } finally {
      this.busy.set(false);
    }
  }
}
