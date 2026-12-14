import { Component, ElementRef, afterRenderEffect, computed, inject, input, output, resource, signal, viewChild } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { DatabaseService } from '../../core/database/database.service';
import { DraftStore } from '../../core/draft.service';
import { STATEMENT_RANGES, StatementRange, rangeBounds } from '../../domain/ledger';
import { Books } from '../../domain/purchase-figures';
import { challanSummaryDoc, debitNoteDoc, supplierStatementDoc } from '../../domain/supplier-docs';
import { fitPage, sendPdf } from '../../shared/pdf';
import { Toasts } from '../../shared/toasts';

export type DocumentRequest =
  | { kind: 'summary'; supplierId: string; supplyIds: string[] }
  | { kind: 'statement'; supplierId: string }
  | { kind: 'debit'; billId: string; noteId: string };

/** A supplier's document, to read, download or share. It opens on top of the drawer it was opened from. */
@Component({
  selector: 'app-supplier-document',
  templateUrl: './supplier-document.html',
  host: { '(window:resize)': 'fit()' },
})
export class SupplierDocument {
  readonly request = input.required<DocumentRequest>();
  readonly closed = output<void>();

  private readonly database = inject(DatabaseService);
  private readonly store = inject(DraftStore);
  private readonly toasts = inject(Toasts);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly paper = viewChild.required<ElementRef<HTMLElement>>('paper');

  protected readonly ranges = STATEMENT_RANGES;
  protected readonly range = signal<StatementRange>('this-fy');
  protected readonly from = signal('');
  protected readonly to = signal('');
  protected readonly busy = signal(false);

  private readonly seller = computed(() => this.store.business());
  private readonly logo = resource({
    params: () => this.seller()?.logo ?? '',
    loader: ({ params }) => this.database.picture(params),
    defaultValue: '',
  });

  protected readonly doc = computed(() => {
    const data = this.database.data();
    if (!data) return null;
    const books: Books = { suppliers: data.suppliers, purchases: data.purchases, supplies: data.supplies, items: data.items };
    const from = { seller: this.seller(), logo: this.logo.value() };
    const request = this.request();
    if (request.kind === 'summary') return challanSummaryDoc(books, request.supplierId, request.supplyIds, from);
    if (request.kind === 'debit') return debitNoteDoc(books, request.billId, request.noteId, from);
    return supplierStatementDoc(books, request.supplierId, rangeBounds(this.range(), [this.from(), this.to()]), from);
  });
  // every value in this HTML is escaped where it is built, and it keeps the inline styles the PDF needs
  protected readonly safeHtml = computed(() => this.sanitizer.bypassSecurityTrustHtml(this.doc()?.html ?? ''));

  constructor() {
    afterRenderEffect(() => {
      this.safeHtml();
      this.fit();
    });
  }

  protected fit(): void {
    fitPage(this.paper().nativeElement);
  }

  protected pickRange(value: string): void {
    this.range.set(value as StatementRange);
    if (value === 'custom' && !this.from()) {
      const [from, to] = rangeBounds('this-month', ['', '']);
      this.from.set(from);
      this.to.set(to);
    }
  }

  protected async send(kind: 'download' | 'share'): Promise<void> {
    const doc = this.doc();
    if (!doc) return;
    this.busy.set(true);
    await sendPdf(doc, kind, this.toasts);
    this.busy.set(false);
  }
}
