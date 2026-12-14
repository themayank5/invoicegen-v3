import { Component, ElementRef, afterNextRender, computed, inject, input, linkedSignal, output, signal, untracked, viewChild } from '@angular/core';
import { DatabaseService } from '../../core/database/database.service';
import { isoDate, rupees, shortDate } from '../../domain/format';
import { PAY_CHOICES, defaultPayMode, payModeLabel, rememberPayMode } from '../../domain/payments';
import { Books, billReturned, billSupplies, laterRefunds } from '../../domain/purchase-figures';
import { PaymentForm, firstReturnDate, payTarget, planDeletePayment, planPayment, refused } from '../../domain/purchase-plans';
import { Toasts } from '../../shared/toasts';

interface Row {
  id: string; date: string; amount: number; mode: string; reference: string; note: string;
  from?: string; // the challan an advance was paid on
  removable: boolean;
  isRefund?: boolean;
}

/** "+ Pay": what is paid and owed on a bill (or a supply not billed yet), a new payment or refund, and the ones made. */
@Component({
  selector: 'app-payment-drawer',
  templateUrl: './payment-drawer.html',
})
export class PaymentDrawer {
  /** A bill or a supply. */
  readonly recordId = input.required<string>();
  readonly closed = output<void>();
  readonly saved = output<string>();

  private readonly database = inject(DatabaseService);
  private readonly toasts = inject(Toasts);
  private readonly amountBox = viewChild<ElementRef<HTMLInputElement>>('amountBox');
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  protected readonly today = isoDate();
  protected readonly modes = PAY_CHOICES;
  protected readonly money = rupees;
  protected readonly date = shortDate;
  protected readonly modeLabel = payModeLabel;
  protected readonly returned = billReturned;

  private readonly books = computed<Books>(() => {
    const data = this.database.data();
    return { suppliers: data?.suppliers ?? [], purchases: data?.purchases ?? [], supplies: data?.supplies ?? [], items: data?.items ?? [] };
  });
  protected readonly target = computed(() => payTarget(this.recordId(), this.books()));
  protected readonly bill = computed(() => {
    const t = this.target();
    return t?.kind === 'bill' ? t.record : null;
  });
  protected readonly isSupply = computed(() => this.target()?.kind === 'supply');
  /** The supplier owes money back for returned goods. */
  protected readonly refunding = computed(() => !this.isSupply() && (this.target()?.state.excess ?? 0) > 0);
  protected readonly title = computed(() =>
    this.refunding() ? 'Record refund' : (this.target()?.state.due ?? 0) > 0 ? (this.isSupply() ? 'Pay in advance' : 'Pay supplier') : 'Payments made');
  protected readonly intro = computed(() => {
    const t = this.target();
    if (!t) return '';
    if (t.kind === 'supply') return `Supply · challan ${t.no} · ${t.record.supplierName} · not billed yet`;
    return `Bill ${t.no} · ${t.record.supplierName}${t.record.dueDate ? ` · due ${shortDate(t.record.dueDate)}` : ''}`;
  });
  protected readonly firstReturn = computed(() => (this.bill() ? firstReturnDate(this.bill()!) : ''));

  /** Payments, advances from the supplies and money back, oldest first. A final bill's advances are changed on the supply. */
  protected readonly rows = computed<Row[]>(() => {
    const t = this.target();
    if (!t) return [];
    const books = this.books();
    const own: Row[] = t.record.payments.map((x) => ({ ...x, removable: !x.debitNote }));
    const bill = this.bill();
    if (!bill) return own.sort((a, b) => a.date.localeCompare(b.date));
    const advances: Row[] = billSupplies(bill, books.supplies).flatMap((s) => s.payments.map((x) => ({ ...x, from: s.challanNo, removable: false })));
    const back: Row[] = bill.returns.flatMap((r) => [
      ...(r.refund?.amount ? [{ id: `${r.id}-r`, date: r.refund.date, amount: -r.refund.amount, mode: r.refund.mode, reference: r.refund.reference, note: `Refund from the supplier for debit note ${r.no}`, removable: false }] : []),
      ...(r.adjust?.amount ? [{ id: `${r.id}-a`, date: r.date, amount: -r.adjust.amount, mode: 'other', reference: r.no, note: `Adjusted on bill ${books.purchases.find((b) => b.id === r.adjust!.billId)?.billNo || ''}`, removable: false }] : []),
      ...laterRefunds(r).map((x) => ({ ...x, amount: -x.amount, removable: true, isRefund: true, note: `Refund from the supplier for debit note ${r.no}${x.note ? ` · ${x.note}` : ''}` })),
    ]);
    return [...own, ...advances, ...back].sort((a, b) => a.date.localeCompare(b.date));
  });

  /** Raised after a delete, so the boxes start again from what is left. */
  private readonly version = signal(0);
  protected readonly model = linkedSignal<string, PaymentForm>({
    source: () => `${this.recordId()}|${this.version()}`,
    computation: () => untracked(() => {
      const t = this.target();
      const today = isoDate();
      const open = this.refunding() ? t!.state.excess : (t?.state.due ?? 0);
      return {
        amount: open > 0 ? open.toFixed(2) : '',
        date: !this.refunding() && t && t.date > today ? t.date : today,
        mode: defaultPayMode(), reference: '', note: '',
      };
    }),
  });

  protected readonly error = signal('');
  protected readonly wrong = signal('');
  protected readonly busy = signal(false);
  /** The payment asked about before it is deleted. */
  protected readonly deleting = signal('');

  constructor() {
    afterNextRender(() => setTimeout(() => this.amountBox()?.nativeElement.select(), 100));
  }

  protected set(change: Partial<PaymentForm>): void {
    this.model.update((m) => ({ ...m, ...change }));
  }

  protected onAmount(event: Event): void {
    const box = event.target as HTMLInputElement;
    const clean = box.value.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1');
    if (clean !== box.value) box.value = clean;
    this.set({ amount: clean });
  }

  private clearError(): void {
    this.error.set('');
    this.wrong.set('');
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy() || !this.target()) return;
    this.clearError();
    const id = this.recordId();
    const form = this.model();
    const refund = this.refunding();
    const outcome = planPayment(id, form, this.books());
    if (refused(outcome)) {
      this.error.set(outcome.error);
      this.wrong.set(outcome.field ?? '');
      if (outcome.field) this.host.querySelector<HTMLElement>(`[data-field="${outcome.field}"]`)?.focus();
      return;
    }
    this.busy.set(true);
    try {
      const message = await this.database.updateBooks((books) => planPayment(id, form, books));
      rememberPayMode(form.mode);
      this.saved.emit(message);
    } catch (error) {
      this.error.set((error as Error).message || `Could not save the ${refund ? 'refund' : 'payment'}.`);
    } finally {
      this.busy.set(false);
    }
  }

  protected async remove(paymentId: string): Promise<void> {
    this.clearError();
    const id = this.recordId();
    try {
      const message = await this.database.updateBooks((books) => planDeletePayment(id, paymentId, books));
      this.version.update((v) => v + 1);
      this.toasts.show(message, 'info');
    } catch (error) {
      this.error.set((error as Error).message || 'Could not delete the payment.');
    } finally {
      this.deleting.set('');
    }
  }
}
