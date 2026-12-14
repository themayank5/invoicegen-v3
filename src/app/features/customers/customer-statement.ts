import { Component, ElementRef, afterRenderEffect, computed, inject, input, output, resource, signal, viewChild } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { DatabaseService } from '../../core/database/database.service';
import { DraftStore } from '../../core/draft.service';
import { Customer } from '../../domain/customers';
import { isoDate } from '../../domain/format';
import { STATEMENT_RANGES, StatementRange, rangeBounds, statement } from '../../domain/ledger';
import { statementFileName, statementHtml, statementShareText, statementSummary } from '../../domain/statement-doc';
import { fitPage, sendPdf } from '../../shared/pdf';
import { Toasts } from '../../shared/toasts';

@Component({
  selector: 'app-customer-statement',
  templateUrl: './customer-statement.html',
  host: { '(document:keydown.escape)': 'closed.emit()', '(window:resize)': 'fit()' },
})
export class CustomerStatement {
  readonly customer = input.required<Customer>();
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
  private readonly statement = computed(() =>
    statement(this.database.data()!, this.customer().name, rangeBounds(this.range(), [this.from(), this.to()])));
  private readonly html = computed(() => statementHtml(this.statement(), this.customer(), this.seller(), this.logo.value()));
  // every value in this HTML is escaped where it is built, and it keeps the inline styles the PDF needs
  protected readonly safeHtml = computed(() => this.sanitizer.bypassSecurityTrustHtml(this.html()));
  protected readonly summary = computed(() => statementSummary(this.statement()));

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
    const customer = this.customer();
    this.busy.set(true);
    await sendPdf({
      html: this.html(),
      fileName: statementFileName(customer.name, isoDate()),
      shareText: statementShareText(this.statement(), customer, this.seller()),
      phone: customer.phone,
    }, kind, this.toasts);
    this.busy.set(false);
  }
}
