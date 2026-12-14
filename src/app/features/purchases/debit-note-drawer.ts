import { Component, ElementRef, computed, inject, input, linkedSignal, output, signal, untracked } from '@angular/core';
import { DatabaseService } from '../../core/database/database.service';
import { isoDate, rupees, shortDate } from '../../domain/format';
import { PAY_CHOICES, defaultPayMode } from '../../domain/payments';
import {
  Books, billPayState, dnRefunded, lineValue, nextDebitNoteNumber, qtyText, returnLines, returnRows, returnTotals,
} from '../../domain/purchase-figures';
import { DN_REASONS, ReturnForm, adjustableBills, planDeleteReturn, planReturn, refused } from '../../domain/purchase-plans';
import { money2 } from '../../domain/values';
import { Toasts } from '../../shared/toasts';
import { DocumentRequest } from './supplier-document';

/** Goods sent back to the supplier against one bill: the debit notes made, and a new one. */
@Component({
  selector: 'app-debit-note-drawer',
  templateUrl: './debit-note-drawer.html',
})
export class DebitNoteDrawer {
  readonly billId = input.required<string>();
  readonly closed = output<void>();
  readonly openDocument = output<DocumentRequest>();

  private readonly database = inject(DatabaseService);
  private readonly toasts = inject(Toasts);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  protected readonly today = isoDate();
  protected readonly reasons = DN_REASONS;
  protected readonly modes = PAY_CHOICES;
  protected readonly money = rupees;
  protected readonly date = shortDate;
  protected readonly qty = qtyText;

  private readonly books = computed<Books>(() => {
    const data = this.database.data();
    return { suppliers: data?.suppliers ?? [], purchases: data?.purchases ?? [], supplies: data?.supplies ?? [], items: data?.items ?? [] };
  });
  protected readonly bill = computed(() => this.books().purchases.find((b) => b.id === this.billId()));

  protected readonly model = linkedSignal<string, ReturnForm>({
    source: this.billId,
    computation: () => untracked(() => {
      const today = isoDate();
      const billDate = this.bill()?.billDate ?? today;
      return {
        date: today < billDate ? billDate : today, reason: DN_REASONS[0], quantities: {}, note: '', settle: 'refund',
        refundDate: today, refundMode: defaultPayMode(), refundRef: '', adjustBillId: '',
      };
    }),
  });

  protected readonly rows = computed(() => {
    const bill = this.bill();
    if (!bill) return [];
    const quantities = this.model().quantities;
    return returnRows(bill).map((r) => ({ ...r, typed: quantities[r.index] ?? '', amount: lineValue({ qty: quantities[r.index], rate: r.line.rate }) }));
  });
  protected readonly anyLeft = computed(() => this.rows().some((r) => r.left > 0));

  protected readonly sums = computed(() => {
    const bill = this.bill()!;
    const totals = returnTotals(bill, returnLines(bill, this.model().quantities));
    const due = billPayState(bill, this.books().supplies).due;
    const extra = money2(Math.max(0, totals.total - due)); // already paid for goods now going back
    const others = adjustableBills(bill, extra, this.books()).map((b) => ({ b, due: billPayState(b, this.books().supplies).due }));
    return { totals, due, extra, others, igst: money2(bill.igst) > 0 };
  });

  /** What will be saved: "another bill" needs a bill that can take it. */
  protected readonly form = computed<ReturnForm>(() => {
    const m = this.model();
    if (!this.bill()) return m;
    const { others } = this.sums();
    const settle = m.settle === 'adjust' && !others.length ? 'refund' : m.settle;
    const adjustBillId = others.some((o) => o.b.id === m.adjustBillId) ? m.adjustBillId : (others[0]?.b.id ?? '');
    return { ...m, settle, adjustBillId };
  });

  protected readonly number = computed(() => nextDebitNoteNumber(this.model().date, this.books().purchases, this.database.data()?.invoices ?? []));

  protected readonly saved = computed(() => [...(this.bill()?.returns ?? [])].sort((a, b) => a.date.localeCompare(b.date)).map((r) => ({
    r,
    lines: r.lines.map((l) => `${l.name} ${qtyText(Number(l.qty))} ${l.unit || ''}`).join(', '),
    settled: dnRefunded(r) ? ` · refund ${rupees(dnRefunded(r))} received`
      : r.adjust?.amount ? ` · ${rupees(r.adjust.amount)} moved to bill ${this.books().purchases.find((b) => b.id === r.adjust!.billId)?.billNo || ''}` : '',
  })));

  protected readonly error = signal('');
  protected readonly wrong = signal('');
  protected readonly busy = signal(false);
  protected readonly deleting = signal('');

  protected set(change: Partial<ReturnForm>): void {
    this.model.update((m) => ({ ...m, ...change }));
  }

  protected onQuantity(index: number, event: Event): void {
    const box = event.target as HTMLInputElement;
    const clean = box.value.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1');
    if (clean !== box.value) box.value = clean;
    this.set({ quantities: { ...this.model().quantities, [index]: clean } });
  }

  private clearError(): void {
    this.error.set('');
    this.wrong.set('');
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy() || !this.bill()) return;
    this.clearError();
    const id = this.billId();
    const form = this.form();
    const invoices = this.database.data()?.invoices ?? [];
    const outcome = planReturn(id, form, this.books(), invoices);
    if (refused(outcome)) {
      this.error.set(outcome.error);
      this.wrong.set(outcome.field ?? '');
      if (outcome.field) this.host.querySelector<HTMLElement>(`[data-field="${outcome.field}"]`)?.focus();
      return;
    }
    this.busy.set(true);
    try {
      const message = await this.database.updateBooks((books) => planReturn(id, form, books, invoices));
      this.closed.emit();
      this.toasts.show(message, 'success', { duration: 9000 });
    } catch (error) {
      this.error.set((error as Error).message || 'Could not save the debit note.');
    } finally {
      this.busy.set(false);
    }
  }

  protected async remove(noteId: string): Promise<void> {
    this.clearError();
    const id = this.billId();
    try {
      const message = await this.database.updateBooks((books) => planDeleteReturn(id, noteId, books));
      this.toasts.show(message, 'info', { duration: 8000 });
    } catch (error) {
      this.error.set((error as Error).message || 'Could not delete the debit note.');
    } finally {
      this.deleting.set('');
    }
  }
}
