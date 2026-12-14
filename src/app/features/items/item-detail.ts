import { Component, computed, input, output } from '@angular/core';
import { rupees, shortDate } from '../../domain/format';
import { InvoiceRecord } from '../../domain/invoices';
import { ItemRow, salesByItem, salesOf } from '../../domain/item-rows';
import { ItemTax } from '../../domain/item-tax';
import { hsnFormatOk, itemWarnings, marginOf, percentText, quantity } from '../../domain/items';

@Component({
  selector: 'app-item-detail',
  templateUrl: './item-detail.html',
  host: { '(document:keydown.escape)': 'closed.emit()' },
})
export class ItemDetail {
  readonly row = input.required<ItemRow>();
  readonly tax = input.required<ItemTax>();
  readonly invoices = input.required<readonly InvoiceRecord[]>();
  readonly closed = output<void>();
  readonly edit = output<void>();

  protected readonly money = rupees;
  protected readonly date = shortDate;
  protected readonly qty = quantity;
  protected readonly percent = percentText;
  protected readonly Math = Math;

  protected readonly info = computed(() => {
    const row = this.row();
    const { item } = row;
    const tax = this.tax();
    const notes: string[] = [];
    if (tax.taxMode === 'gst' && !hsnFormatOk(item.hsn, tax.bigTurnover)) {
      notes.push(item.hsn.trim()
        ? (tax.bigTurnover ? 'HSN/SAC should be 6 or 8 digits (your turnover is above ₹5 crore).' : 'HSN/SAC should be 4, 6 or 8 digits.')
        : 'HSN/SAC is missing.');
    }
    if (!(item.rate > 0)) notes.push('The selling rate is ₹0.');
    if (row.duplicate) notes.push('Another item has the same or a very similar name.');
    notes.push(...itemWarnings(item, tax));

    const history = item.history.map((entry, i) => {
      const previous = item.history[i - 1];
      const change = previous && previous.rate > 0 ? ((entry.rate - previous.rate) / previous.rate) * 100 : null;
      return { ...entry, change };
    }).reverse();

    return {
      notes,
      history,
      lines: salesOf(salesByItem(this.invoices()), item),
      margin: marginOf(item.rate, item.cost),
      wholesaleMargin: item.wholesaleRate > 0 && item.cost > 0 ? ((item.wholesaleRate - item.cost) / item.wholesaleRate) * 100 : null,
    };
  });
}
