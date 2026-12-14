import { Component, ElementRef, Injector, OnInit, afterNextRender, computed, inject, input, output, signal } from '@angular/core';
import { DatabaseService } from '../../core/database/database.service';
import { DraftStore } from '../../core/draft.service';
import { isoDate, rupees, shortDate } from '../../domain/format';
import { filedMessage } from '../../domain/invoice-changes';
import { InvoiceRecord } from '../../domain/invoices';
import { Books, quantityText } from '../../domain/ledger';
import {
  NOTE_REASONS, NoteForm, NoteKind, creditableInvoices, creditableLines, needsTaxReturned, nextNoteNumber, noteDeadlineText,
  noteFigures, noteIsLate, noteReason, noteSnapshot, noteTaxWord, noteWord,
} from '../../domain/notes';
import { calc } from '../../domain/invoice-calc';
import { PAY_CHOICES, PaymentMode, defaultPayMode, rememberPayMode } from '../../domain/payments';
import { money2 } from '../../domain/values';
import { Confirm } from '../../shared/confirm';
import { Toasts } from '../../shared/toasts';

type Loose = Record<string, any>;
type Problem = { message: string; field: string };

/** Only digits, one point and two decimals stay in a quantity or amount box. */
const cleanNumber = (value: string) => value.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1').replace(/^(\d+\.\d{2}).+$/, '$1');

/** A new credit or debit note, for a chosen invoice or one picked here. */
@Component({
  selector: 'app-note-drawer',
  templateUrl: './note-drawer.html',
  host: { style: 'display: contents', '(window:keydown.escape)': 'closed.emit()' },
})
export class NoteDrawer implements OnInit {
  readonly kind = input.required<NoteKind>();
  /** Set when the note is made from one invoice; empty to choose the customer and invoice here. */
  readonly invoice = input<InvoiceRecord | null>(null);
  readonly closed = output<void>();
  readonly saved = output<NoteKind>();

  private readonly database = inject(DatabaseService);
  private readonly store = inject(DraftStore);
  private readonly toasts = inject(Toasts);
  private readonly confirm = inject(Confirm);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  protected readonly money = rupees;
  protected readonly date = shortDate;
  protected readonly quantity = quantityText;
  protected readonly payChoices = PAY_CHOICES;

  protected readonly customer = signal('');
  private readonly invoiceNo = signal('');
  protected readonly reason = signal('');
  protected readonly noteDate = signal(isoDate());
  private readonly qtyText = signal<Record<number, string>>({});
  private readonly amountText = signal<Record<number, string>>({});
  protected readonly restock = signal(true);
  protected readonly excess = signal<'credit' | 'refund'>('credit');
  protected readonly refundMode = signal<PaymentMode>(defaultPayMode() as PaymentMode);
  protected readonly refundRef = signal('');
  protected readonly note = signal('');
  protected readonly taxReturned = signal('');
  protected readonly problem = signal<Problem | null>(null);
  protected readonly busy = signal(false);
  private lateOK = false; // the user has confirmed saving a credit note past its deadline

  private readonly books = computed<Books>(() => ({ invoices: this.database.data()?.invoices ?? [], payments: this.database.data()?.payments ?? [] }));

  protected readonly word = computed(() => noteWord(this.kind()));
  protected readonly Word = computed(() => (this.kind() === 'debit' ? 'Debit note' : 'Credit note'));
  protected readonly reasons = computed(() => NOTE_REASONS[this.kind()]);
  protected readonly mode = computed(() => noteReason(this.reason(), this.kind())[2]);

  protected readonly record = computed(() => this.invoice() ?? this.invoices().find((r) => r.invoiceNo === this.invoiceNo()) ?? null);
  protected readonly customers = computed(() => [...new Map(creditableInvoices(this.books(), '', this.kind())
    .map((r) => [r.customerName.trim().toLowerCase(), r.customerName])).values()].sort((a, b) => a.localeCompare(b)));
  protected readonly invoices = computed(() => (this.customer() ? creditableInvoices(this.books(), this.customer(), this.kind()) : []));
  protected readonly pickHint = computed(() => {
    if (!this.customer()) return 'Choose the customer first';
    if (this.invoices().length) return 'Choose the invoice…';
    return this.kind() === 'debit' ? 'No saved invoice' : 'No invoice left to credit';
  });

  protected readonly taxWord = computed(() => (this.record() ? noteTaxWord(this.record()!) : ''));
  protected readonly before = computed(() => (this.taxWord() ? ` before ${this.taxWord()}` : ''));
  protected readonly lines = computed(() => {
    const record = this.record();
    if (!record) return [];
    return creditableLines(this.books(), record).map((l) => ({ ...l, qtyText: this.qtyText()[l.i] ?? '', amountText: this.amountText()[l.i] ?? '' }));
  });

  private readonly form = computed<NoteForm>(() => ({
    kind: this.kind(), reason: this.reason(), date: this.noteDate(),
    qty: Object.fromEntries(Object.entries(this.qtyText()).map(([i, v]) => [i, Number(v) || 0])),
    amount: Object.fromEntries(Object.entries(this.amountText()).map(([i, v]) => [i, money2(v)])),
    restock: this.restock(), note: this.note(), taxReturned: this.taxReturned(), refund: null,
  }));
  protected readonly figures = computed(() => (this.record() ? noteFigures(this.books(), this.record()!, this.form()) : null));

  protected readonly deadline = computed(() => {
    const record = this.record();
    const last = record ? noteDeadlineText(record.invoiceDate) : '';
    return !record || this.kind() === 'debit' || !last ? null : { last, late: noteIsLate(record.invoiceDate, this.noteDate()) };
  });
  protected readonly askTax = computed(() => !!this.record() && needsTaxReturned(this.record()!, this.kind()));

  ngOnInit(): void {
    this.reason.set(this.kind() === 'debit' ? 'rate' : 'return');
    const record = this.invoice();
    if (record) {
      this.customer.set(record.customerName);
      this.startDate(record);
    }
    setTimeout(() => this.find('[data-cn-qty]:not([disabled]), [name="cnCustomer"]')?.focus(), 260);
  }

  private find(selector: string): HTMLElement | null {
    return this.host.nativeElement.querySelector<HTMLElement>(selector);
  }

  /** A note cannot be dated before its invoice. */
  private startDate(record: InvoiceRecord): void {
    if (record.invoiceDate > this.noteDate()) this.noteDate.set(record.invoiceDate);
  }

  private clearLines(): void {
    this.qtyText.set({});
    this.amountText.set({});
    this.problem.set(null);
  }

  protected chooseCustomer(name: string): void {
    this.customer.set(name);
    this.invoiceNo.set('');
    this.clearLines();
  }

  protected chooseInvoice(no: string): void {
    this.invoiceNo.set(no);
    this.clearLines();
    const record = this.record();
    if (record) this.startDate(record);
  }

  protected chooseReason(key: string): void {
    if (noteReason(key, this.kind())[2] !== this.mode()) this.clearLines();
    this.reason.set(key);
    this.problem.set(null);
    this.restock.set(key !== 'damaged');
  }

  protected chooseDate(value: string): void {
    this.noteDate.set(value);
    this.lateOK = false;
  }

  protected typed(event: Event, i: number, which: 'qty' | 'amount'): void {
    const box = event.target as HTMLInputElement;
    const clean = cleanNumber(box.value);
    if (clean !== box.value) box.value = clean;
    // the message stays until the form is drawn afresh; only the red mark on this box goes
    if (this.problem()?.field === `${which}-${i}`) this.problem.update((p) => ({ ...p!, field: '' }));
    (which === 'qty' ? this.qtyText : this.amountText).update((all) => ({ ...all, [i]: clean }));
  }

  private fail(message: string, field = ''): void {
    this.problem.set({ message, field });
    const selector = field === 'date' ? '[name="cnDate"]' : field === 'tax' ? '[name="cnTaxReturned"]' : field ? `[data-cn-field="${field}"]` : '';
    if (selector) afterNextRender(() => this.find(selector)?.focus(), { injector: this.injector });
  }

  private firstBox(): string {
    const which = this.mode() === 'return' ? 'qty' : 'amount';
    const line = this.lines().find((l) => this.kind() === 'debit' || (which === 'qty' ? l.qtyLeft > 0 : l.valueLeft > 0));
    return line ? `${which}-${line.i}` : '';
  }

  private check(record: InvoiceRecord): boolean {
    const debit = this.kind() === 'debit';
    const word = this.word();
    const date = this.noteDate();
    const mode = this.mode();
    const form = this.form();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return this.no(`Choose the ${word} date.`, 'date');
    if (record.invoiceDate && date < record.invoiceDate) return this.no(`The ${word} date is before the invoice date (${shortDate(record.invoiceDate)}).`, 'date');
    const locked = filedMessage((this.store.gstr1()['filed'] as string[] | undefined) ?? [], date, `a ${word} dated in it`);
    if (locked) return this.no(locked, 'date');
    for (const l of debit ? [] : this.lines()) {
      if (mode === 'return' && (form.qty[l.i] || 0) > l.qtyLeft + 0.0001) return this.no(`${l.name}: only ${quantityText(l.qtyLeft)} ${l.unit} can be returned.`, `qty-${l.i}`);
      if (mode === 'amount' && (form.amount[l.i] || 0) > l.valueLeft + 0.001) return this.no(`${l.name}: at most ${rupees(l.valueLeft)} can be credited.`, `amount-${l.i}`);
    }
    const figures = this.figures()!;
    if (!(figures.total > 0)) {
      return this.no(mode === 'return' ? 'Enter the quantity returned for at least one item.' : debit ? 'Enter the amount to add for at least one item.' : 'Enter the amount to credit for at least one item.', this.firstBox());
    }
    if (!debit && figures.total > figures.maxCredit + 0.01) return this.no(`The credit note (${rupees(figures.total)}) is more than what is left on the invoice (${rupees(figures.maxCredit)}).`);
    return true;
  }

  private no(message: string, field = ''): false {
    this.fail(message, field);
    return false;
  }

  protected async save(event?: Event): Promise<void> {
    event?.preventDefault();
    const record = this.record();
    if (!record || this.busy()) return;
    this.problem.update((p) => p && { ...p, field: '' }); // red marks from the last try go
    if (!this.check(record)) return;
    const debit = this.kind() === 'debit';
    if (!debit && noteIsLate(record.invoiceDate, this.noteDate()) && !this.lateOK) {
      const message = `It is dated after ${noteDeadlineText(record.invoiceDate)}, the last date for a credit note against invoice ${record.invoiceNo} (section 34(2)). After that date a credit note cannot reduce your tax. Save it anyway?`;
      if (!(await this.confirm.ask('This credit note is past its deadline', message, 'Save anyway'))) return;
      this.lateOK = true;
    }
    if (this.askTax() && !this.taxReturned()) return this.fail('Say whether the GST on this note was given back to the buyer.', 'tax');

    const figures = this.figures()!;
    const date = this.noteDate();
    const refund = figures.excess > 0 && this.excess() === 'refund' ? { amount: figures.excess, mode: this.refundMode(), reference: this.refundRef().trim(), date } : null;
    const form = { ...this.form(), refund };
    const counters = this.store.numbering().counters;
    const supplierNotes = (this.database.data()?.purchases ?? []).flatMap((p) => p.returns.map((r) => r.no));
    let no = '';
    let amount = 0;
    this.busy.set(true);
    try {
      await this.database.updateInvoices((books) => {
        no = nextNoteNumber(this.kind(), date, counters, books, supplierNotes);
        const snapshot = noteSnapshot(books, record, form, no);
        amount = money2(calc(snapshot).total);
        const added: InvoiceRecord = { invoiceNo: no, customerName: record.customerName, total: amount, invoiceDate: date, status: debit ? 'debitnote' : 'creditnote', snapshot };
        return { ...books, invoices: [...books.invoices, added] };
      });
    } catch (error) {
      console.error('Could not save the note.', error);
      return this.fail((error as Error).message || 'Could not save the note.');
    } finally {
      this.busy.set(false);
    }
    this.store.noteNumberUsed(no);
    if (refund) rememberPayMode(refund.mode);
    // the balance after the note, from the books as they are now
    const due = noteFigures(this.books(), record, { ...form, qty: {}, amount: {} }).dueAfter;
    this.saved.emit(this.kind());
    if (debit) {
      this.toasts.show(`Debit note ${no} saved: ${rupees(amount)} added to ${record.invoiceNo}.${due > 0 ? ` Balance due now ${rupees(due)}.` : ''}`, 'success', { duration: 8000 });
      return;
    }
    const rest = refund ? ` Refund of ${rupees(refund.amount)} recorded.`
      : figures.excess > 0 ? ` ${rupees(figures.excess)} kept as ${record.customerName || 'the customer'}'s credit.`
        : due > 0 ? ` Balance due now ${rupees(due)}.` : '';
    this.toasts.show(`Credit note ${no} saved: ${rupees(amount)} against ${record.invoiceNo}.${rest}`, 'success', { duration: 8000 });
  }
}
