import { Component, ElementRef, afterNextRender, computed, inject, input, linkedSignal, output, signal, viewChild } from '@angular/core';
import { DatabaseService } from '../../core/database/database.service';
import { rupees, shortDate, isoDate } from '../../domain/format';
import { PaymentForm, addPayment, creditAvailable, paymentProblem, removePayment } from '../../domain/invoice-changes';
import { moneyOf } from '../../domain/invoice-list';
import { InvoiceRecord } from '../../domain/invoices';
import { Books } from '../../domain/ledger';
import { PAY_CHOICES, PaymentMode, defaultPayMode, payModeLabel, rememberPayMode } from '../../domain/payments';
import { Toasts } from '../../shared/toasts';

/** The payments of one saved invoice, and the form to record another. */
@Component({
  selector: 'app-payment-drawer',
  templateUrl: './payment-drawer.html',
  host: { '(document:keydown.escape)': 'closed.emit()' },
})
export class PaymentDrawer {
  readonly record = input.required<InvoiceRecord>();
  readonly closed = output<void>();

  private readonly database = inject(DatabaseService);
  private readonly toasts = inject(Toasts);
  private readonly amountBox = viewChild<ElementRef<HTMLInputElement>>('amountBox');

  protected readonly money = rupees;
  protected readonly date = shortDate;
  protected readonly modeLabel = payModeLabel;
  protected readonly modes = PAY_CHOICES;

  private readonly books = computed<Books>(() => ({ invoices: this.database.data()?.invoices ?? [], payments: this.database.data()?.payments ?? [] }));
  protected readonly info = computed(() => moneyOf(this.books(), this.record()));
  protected readonly credit = computed(() => creditAvailable(this.books(), this.record().customerName));

  // starts again with the new balance after a payment is deleted
  protected readonly form = linkedSignal<PaymentForm>(() => {
    const today = isoDate();
    const date = this.record().invoiceDate;
    return { amount: this.info().state.due.toFixed(2), date: date && date > today ? date : today, mode: defaultPayMode() as PaymentMode, reference: '', note: '' };
  });
  protected readonly error = signal('');
  protected readonly wrong = signal<'amount' | 'date' | null>(null);
  protected readonly busy = signal(false);
  protected readonly asking = signal('');

  constructor() {
    afterNextRender(() => setTimeout(() => this.amountBox()?.nativeElement.select(), 260));
  }

  protected set(change: Partial<PaymentForm>): void {
    this.form.update((f) => ({ ...f, ...change }));
  }

  /** Only digits and one decimal point. */
  protected onAmount(event: Event): void {
    const box = event.target as HTMLInputElement;
    const clean = box.value.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1');
    if (clean !== box.value) box.value = clean;
    this.wrong.set(null);
    this.set({ amount: clean });
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy() || !(this.info().state.due > 0)) return;
    this.wrong.set(null);
    this.error.set('');
    const record = this.record();
    const form = this.form();
    const problem = paymentProblem(this.books(), record, form);
    if (problem) {
      this.error.set(problem.message);
      this.wrong.set(problem.field ?? null);
      if (problem.field) (event.target as HTMLFormElement).querySelector<HTMLElement>(`[data-field="${problem.field}"]`)?.focus();
      return;
    }
    this.busy.set(true);
    try {
      await this.database.updateInvoices(addPayment(record, form));
      if (form.mode !== 'credit') rememberPayMode(form.mode);
      const due = moneyOf(this.books(), record).state.due;
      const amount = rupees(Number(form.amount.replace(/[,\s₹]/g, '')));
      this.toasts.show(due > 0
        ? `${amount} received for ${record.invoiceNo}. Balance due ${rupees(due)}.`
        : `${amount} received for ${record.invoiceNo}. The invoice is now fully paid.`, 'success');
      this.closed.emit();
    } catch (error) {
      this.error.set((error as Error).message || 'Could not save the payment.');
    } finally {
      this.busy.set(false);
    }
  }

  protected async remove(id: string): Promise<void> {
    const removed = this.info().state.rows.find((p) => p.id === id);
    this.error.set('');
    try {
      await this.database.updateInvoices(removePayment(id));
      this.asking.set('');
      if (removed) this.toasts.show(`Payment of ${rupees(removed.amount)} deleted.`, 'info');
    } catch (error) {
      this.error.set((error as Error).message || 'Could not delete the payment.');
    }
  }
}
