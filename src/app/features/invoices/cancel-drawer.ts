import { Component, computed, inject, input, linkedSignal, output, signal } from '@angular/core';
import { DatabaseService } from '../../core/database/database.service';
import { DraftStore } from '../../core/draft.service';
import { rupees, shortDate } from '../../domain/format';
import { CANCEL_REASONS, NOTE_CANCEL_REASONS, cancelRecord } from '../../domain/invoice-changes';
import { isNote, notesAgainst } from '../../domain/invoice-list';
import { InvoiceRecord } from '../../domain/invoices';
import { Books } from '../../domain/ledger';
import { payModeLabel } from '../../domain/payments';
import { money2 } from '../../domain/values';
import { Toasts } from '../../shared/toasts';

/** Cancels a numbered document: the number is kept and nothing else counts. */
@Component({
  selector: 'app-cancel-drawer',
  templateUrl: './cancel-drawer.html',
  host: { '(document:keydown.escape)': 'closed.emit()' },
})
export class CancelDrawer {
  readonly record = input.required<InvoiceRecord>();
  /** The "credit note" link: make one instead of cancelling. */
  readonly toNote = output<InvoiceRecord>();
  readonly closed = output<void>();
  readonly cancelled = output<InvoiceRecord>();

  private readonly database = inject(DatabaseService);
  private readonly store = inject(DraftStore);
  private readonly toasts = inject(Toasts);

  protected readonly money = rupees;
  protected readonly date = shortDate;
  protected readonly modeLabel = payModeLabel;

  private readonly books = computed<Books>(() => ({ invoices: this.database.data()?.invoices ?? [], payments: this.database.data()?.payments ?? [] }));
  protected readonly note = computed(() => (isNote(this.record()) ? (this.record().status === 'debitnote' ? 'debit note' : 'credit note') : ''));
  protected readonly against = computed(() => {
    const s = this.record().snapshot as Record<string, any>;
    return String((s['creditNote'] ?? s['debitNote'])?.['against'] || '');
  });
  /** Credit and debit notes against this invoice: while it has any, it cannot be cancelled. */
  protected readonly notes = computed(() => (this.note() ? [] : [
    ...notesAgainst(this.books(), 'creditnote', this.record().invoiceNo), ...notesAgainst(this.books(), 'debitnote', this.record().invoiceNo),
  ]));
  protected readonly noteNumbers = computed(() => this.notes().map((n) => n.invoiceNo).join(', '));
  private readonly payments = computed(() => {
    const no = this.record().invoiceNo.trim().toLowerCase();
    return this.books().payments.filter((p) => p.invoiceNo.trim().toLowerCase() === no);
  });
  protected readonly paid = computed(() => this.payments().filter((p) => p.mode !== 'credit'));
  protected readonly paidTotal = computed(() => money2(this.paid().reduce((sum, p) => sum + p.amount, 0)));
  protected readonly creditTotal = computed(() => money2(this.payments().filter((p) => p.mode === 'credit').reduce((sum, p) => sum + p.amount, 0)));

  protected readonly reasons = computed(() => (this.note() ? NOTE_CANCEL_REASONS : CANCEL_REASONS));
  protected readonly reason = linkedSignal(() => this.reasons()[0]);
  protected readonly detail = signal('');
  protected readonly error = signal('');
  protected readonly busy = signal(false);

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy() || this.notes().length) return;
    const record = this.record();
    const word = this.note();
    this.busy.set(true);
    this.error.set('');
    try {
      await this.database.updateInvoices(cancelRecord(record, this.store.gstr1()['filed'] as string[] ?? [], { reason: this.reason(), note: this.detail().trim() }));
      this.cancelled.emit(record);
      this.toasts.show(word ? `${word[0].toUpperCase()}${word.slice(1)} ${record.invoiceNo} was cancelled.`
        : `Invoice ${record.invoiceNo} was cancelled. Its items are back in stock.`, 'success', { duration: 7000 });
    } catch (error) {
      this.error.set((error as Error).message || `Could not cancel the ${word || 'invoice'}.`);
    } finally {
      this.busy.set(false);
    }
  }
}
