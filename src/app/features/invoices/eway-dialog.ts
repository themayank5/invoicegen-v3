import { Component, ElementRef, OnInit, afterNextRender, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { DatabaseService } from '../../core/database/database.service';
import { DraftStore } from '../../core/draft.service';
import { EWAY_MODES, EWAY_PORTAL_URL, EwayDetails, ewayBuildSafe, ewayDetails, ewayFileName, ewayFileText, ewaySummary } from '../../domain/eway';
import { isoDate, rupees } from '../../domain/format';
import { position } from '../../domain/invoice-changes';
import { InvoiceRecord } from '../../domain/invoices';
import { downloadBlob } from '../../shared/download';
import { Toasts } from '../../shared/toasts';

type Loose = Record<string, any>;

/** The details the portal asks for, a summary to copy, the file to upload and the number it gave. */
@Component({
  selector: 'app-eway-dialog',
  templateUrl: './eway-dialog.html',
  host: { style: 'display: contents' },
})
export class EwayDialog implements OnInit {
  readonly record = input.required<InvoiceRecord>();
  /** The invoice still being made: the details are kept with it until it is saved. */
  readonly current = input(false);
  readonly closed = output<void>();
  /** The details were written on the invoice. */
  readonly saved = output<InvoiceRecord>();

  private readonly database = inject(DatabaseService);
  private readonly store = inject(DraftStore);
  private readonly toasts = inject(Toasts);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  protected readonly money = rupees;
  protected readonly modes = EWAY_MODES;
  protected readonly portal = EWAY_PORTAL_URL;

  /** The boxes as typed. */
  protected readonly form = signal<EwayDetails>(ewayDetails({}));
  protected readonly limit = signal('');
  protected readonly error = signal('');
  protected readonly busy = signal(false);

  private readonly details = computed<EwayDetails>(() => {
    const f = this.form();
    const trimmed = (value: unknown) => String(value ?? '').trim();
    return {
      fromPincode: trimmed(f.fromPincode), fromPlace: trimmed(f.fromPlace), toPincode: trimmed(f.toPincode), toPlace: trimmed(f.toPlace),
      mode: Number(f.mode) || 1, distance: trimmed(f.distance), vehicleNo: trimmed(f.vehicleNo).toUpperCase().replace(/[^A-Z0-9]/g, ''),
      vehicleType: f.vehicleType === 'O' ? 'O' : 'R', transporterId: trimmed(f.transporterId).toUpperCase(), transporterName: trimmed(f.transporterName),
      transDocNo: trimmed(f.transDocNo), transDocDate: trimmed(f.transDocDate), send4: f.send4, no: trimmed(f.no), date: trimmed(f.date),
    };
  });
  protected readonly built = computed(() => ewayBuildSafe({ ...this.record(), snapshot: { ...this.record().snapshot, eway: this.details() } }));

  constructor() {
    afterNextRender(() => this.dialog().nativeElement.showModal());
  }

  ngOnInit(): void {
    this.form.set(ewayDetails(this.record().snapshot));
    this.limit.set(String(this.store.ewayLimit()));
  }

  protected set(name: keyof EwayDetails, value: unknown): void {
    this.form.update((f) => ({ ...f, [name]: value }));
  }

  protected async copy(): Promise<void> {
    const text = ewaySummary(this.built(), this.record().invoiceNo);
    const done = () => this.toasts.show('The details are copied. Paste them into the portal.', 'success');
    try {
      await navigator.clipboard.writeText(text);
      done();
    } catch {
      const box = document.createElement('textarea');
      box.value = text;
      this.dialog().nativeElement.appendChild(box);
      box.select();
      if (document.execCommand('copy')) done();
      else this.toasts.show('Could not copy. Select the details and copy them by hand.', 'error');
      box.remove();
    }
  }

  protected download(): void {
    const built = this.built();
    if (built.problems.length) return;
    downloadBlob(new Blob([ewayFileText([built.bill])], { type: 'application/json' }), ewayFileName());
    this.toasts.show('The file is downloaded. On the portal: E-way Bill > Generate Bulk, then upload it.', 'success', { duration: 9000 });
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    const details = { ...this.details() };
    if (details.no && !/^\d{12}$/.test(details.no)) return this.error.set('An e-way bill number has 12 digits.');
    if (details.no && !details.date) details.date = isoDate();
    const limit = Number(this.limit().replace(/[^0-9.]/g, ''));
    if (Number.isFinite(limit) && limit > 0) this.store.setEwayLimit(Math.round(limit));
    const record = this.record();
    if (this.current()) {
      this.store.change((d) => ({ ...d, eway: details }));
      this.saved.emit(record);
      this.toasts.show(details.no ? 'E-way bill number saved on the invoice.' : 'E-way bill details saved.', 'success');
      return;
    }
    let written: InvoiceRecord | null = null;
    this.busy.set(true);
    try {
      // only the e-way part changes: the invoice itself is not touched
      await this.database.updateInvoices((books) => {
        const index = position(books.invoices, record);
        const current = books.invoices[index];
        if (current?.status !== 'saved') throw new Error('Only a saved invoice can keep e-way bill details.');
        const before = (current.snapshot as Loose)['eway']?.no || '';
        const snapshot: Loose = { ...current.snapshot, eway: details };
        snapshot['audit'] = [...((current.snapshot as Loose)['audit'] || []), { action: 'E-way bill', date: isoDate(), reason: details.no && details.no !== before ? `Number ${details.no}` : 'Details saved' }];
        written = { ...current, snapshot: snapshot as InvoiceRecord['snapshot'] };
        return { ...books, invoices: books.invoices.map((r, i) => (i === index ? written! : r)) };
      });
    } catch (error) {
      return this.error.set((error as Error).message || 'Could not save the details.');
    } finally {
      this.busy.set(false);
    }
    this.saved.emit(written!);
    this.toasts.show(details.no ? 'E-way bill number saved on the invoice.' : 'E-way bill details saved.', 'success');
  }
}
