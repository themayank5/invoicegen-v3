import { Component, input, output } from '@angular/core';
import { InvoiceRecord } from '../../domain/invoices';
import { MobileCards } from '../../shared/mobile-cards';

export interface GstrCell {
  text: string;
  /** Shown as a link that opens the document. */
  record?: InvoiceRecord;
  nowrap?: boolean;
  bold?: boolean;
  danger?: boolean;
}

@Component({
  selector: 'app-gstr-table',
  imports: [MobileCards],
  host: { style: 'display: contents' },
  template: `
    <div class="gstr1-table-wrap"><table appMobileCards class="table table-sm table-striped table-hover table-bordered align-middle report-table gstr1-table">
      <thead><tr>@for (h of head(); track $index) {<th [class.text-end]="h[1]">{{ h[0] }}</th>}</tr></thead>
      <tbody>
        @for (row of rows(); track $index) {
          <tr>@for (c of row; track $index) {<td [class.text-end]="head()[$index][1]" [class.text-nowrap]="head()[$index][1]">
            @if (c.record) {<button type="button" class="btn btn-link p-0 gstr1-link" data-invoice-view title="View this document" (click)="view.emit(c.record)">{{ c.text }}</button>}
            @else if (c.bold) {<b [class.text-danger]="c.danger">{{ c.text }}</b>}
            @else if (c.danger) {<span class="text-danger">{{ c.text }}</span>}
            @else if (c.nowrap) {<span class="text-nowrap">{{ c.text }}</span>}
            @else {{{ c.text }}}
          </td>}</tr>
        }
      </tbody>
    </table></div>
  `,
})
export class GstrTable {
  readonly head = input.required<readonly (readonly [string, boolean?])[]>();
  readonly rows = input.required<GstrCell[][]>();
  readonly view = output<InvoiceRecord>();
}
