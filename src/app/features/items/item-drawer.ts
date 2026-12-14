import { Component, ElementRef, afterNextRender, computed, inject, input, linkedSignal, output, signal, viewChild } from '@angular/core';
import { FormField, form, maxLength, required } from '@angular/forms/signals';
import { addItem, replaceItem } from '../../core/database/item-changes';
import { DatabaseService } from '../../core/database/database.service';
import type { RateRow } from '../../domain/hsn';
import { ItemTax } from '../../domain/item-tax';
import { isoDate } from '../../domain/format';
import { Item, ItemDraft, QUANTITY_UNITS, gstLabel, gstOptions, itemFromDraft, itemKey, itemProblem, itemWarnings, nameKey, similarItems } from '../../domain/items';
import { CsvImport } from '../../shared/csv-import';
import { NumberRange } from '../../shared/number-range';
import { Toasts } from '../../shared/toasts';
import { HsnField } from './hsn-field';

const toForm = (i: Item | null): ItemDraft => ({
  name: i?.name ?? '',
  hsn: i?.hsn ?? '',
  cost: i && i.cost > 0 ? String(i.cost) : '',
  rate: i ? String(i.rate) : '',
  wholesaleRate: i && i.wholesaleRate > 0 ? String(i.wholesaleRate) : '',
  stock: i && i.stock !== null ? String(i.stock) : '',
  unit: i?.unit ?? 'Nos',
  gst: String(i?.gst ?? 18),
  fee: i && i.fee > 0 ? String(i.fee) : '',
});

const notNumber = (text: string) => text.trim() !== '' && !Number.isFinite(Number(text));

/** Adds an item, or edits the one given. */
@Component({
  selector: 'app-item-drawer',
  imports: [FormField, HsnField, CsvImport, NumberRange],
  templateUrl: './item-drawer.html',
  host: { '(document:keydown.escape)': 'closed.emit()' },
})
export class ItemDrawer {
  readonly item = input<Item | null>(null);
  readonly tax = input.required<ItemTax>();
  readonly closed = output<void>();
  readonly saved = output<string>();
  /** CSV import, offered while adding. */
  readonly template = output<void>();
  readonly importFile = output<File>();

  private readonly database = inject(DatabaseService);
  private readonly toasts = inject(Toasts);
  private readonly first = viewChild.required<ElementRef<HTMLInputElement>>('first');

  protected readonly units = QUANTITY_UNITS;
  protected readonly importHelp = computed(() => 'Easiest: download the template. It has the same columns as the item list and one example row (it is not imported). '
    + (this.tax().taxMode === 'gst'
      ? 'Required: Item name, HSN/SAC, Retail price. Optional: Purchase price, Wholesale price, Stock (blank = not tracked), Unit (defaults to Nos), GST % (0, 5, 18 or 40; defaults to 18), Active (yes/no). Items already in the list are skipped.'
      : 'Required: Item name, Retail price. Optional: HSN/SAC, Fee % (your own tax or fee), Purchase price, Wholesale price, Stock (blank = not tracked), Unit (defaults to Nos), Active (yes/no). Items already in the list are skipped.'));
  protected readonly label = gstLabel;
  private readonly model = linkedSignal(() => toForm(this.item()));
  protected readonly fields = form(this.model, (path) => {
    required(path.name);
    required(path.rate);
    maxLength(path.name, 200);
  });
  protected readonly gstChoices = computed(() => gstOptions(this.item()?.gst ?? 18));
  protected readonly hsn = computed(() => this.model().hsn);

  protected readonly busy = signal(false);
  protected readonly error = signal('');
  /** The item the user has been told looks like another; saving again keeps it. */
  private acknowledged = '';

  constructor() {
    afterNextRender(() => this.first().nativeElement.focus());
  }

  protected setHsn(hsn: string): void {
    this.model.update((m) => ({ ...m, hsn }));
  }

  protected chartRate(row: RateRow): void {
    if (this.gstChoices().includes(row.rate)) {
      this.model.update((m) => ({ ...m, gst: String(row.rate) }));
      this.toasts.show(`GST % set to ${row.rate}% from the rate chart. Please confirm it before you save.`, 'success');
    } else {
      this.toasts.show(`The chart says ${row.sch === 'E' ? 'Nil' : row.rate + '%'}, but ${row.rate}% is not in this app's GST % list. Choose the nearest rate or ask your CA.`, 'info', { duration: 9000 });
    }
  }

  /** As in the original: a new item's problems pop up, an edited one's show inside the drawer. */
  private report(message: string): void {
    if (this.item()) this.error.set(message);
    else this.toasts.show(message, 'error');
  }

  private problem(value: ItemDraft, next: Item): string {
    if (notNumber(value.cost) || notNumber(value.rate) || notNumber(value.wholesaleRate) || notNumber(value.stock)) return 'Prices and stock must be numbers.';
    if (Number(value.cost) < 0) return 'Purchase price cannot be negative.';
    if (Number(value.wholesaleRate) < 0) return 'Wholesale price cannot be negative.';
    const fee = value.fee.trim();
    if (fee && !(Number(fee) >= 0 && Number(fee) <= 100)) return 'The fee % must be between 0 and 100.';
    return itemProblem(next, value.rate.trim(), this.tax());
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    this.error.set('');
    // the browser's own check first: empty required boxes, negative prices
    if (this.busy() || !(event.target as HTMLFormElement).reportValidity()) return;

    const value = this.model();
    const original = this.item();
    const tax = this.tax();
    const draft: ItemDraft = {
      ...value,
      // a field that is not shown keeps what the item had
      hsn: tax.askHsn ? value.hsn : original?.hsn ?? '',
      gst: tax.askGst ? value.gst : String(original?.gst ?? 0),
      fee: tax.askFee ? value.fee : String(original?.fee ?? ''),
    };
    const rate = Number(draft.rate);
    let history = [...(original?.history ?? [])];
    if (!original) history = [{ date: isoDate(), rate }];
    else if (Number.isFinite(rate) && rate !== original.rate) {
      if (!history.length) history.push({ date: '', rate: original.rate });
      history.push({ date: isoDate(), rate });
    }
    const next = itemFromDraft(draft, original?.active !== false, history);

    const problem = this.problem(draft, next);
    if (problem) {
      this.report(problem);
      return;
    }
    const others = this.database.data()!.items.filter((i) => i !== original);
    if (others.some((i) => itemKey(i) === itemKey(next))) {
      this.report(original ? 'An item with the same name and HSN/SAC already exists.' : 'This item is already in the item list.');
      return;
    }
    const key = `${nameKey(next.name)}|${next.hsn}`;
    const similar = similarItems(others, next);
    if (similar.length && this.acknowledged !== key) {
      this.acknowledged = key;
      this.report(`Similar item${similar.length > 1 ? 's' : ''} already in the list: ${similar.slice(0, 3).map((o) => `${o.name} (HSN ${o.hsn})`).join(', ')}. `
        + `Press ${original ? 'Save changes' : 'the button'} again to save anyway.`);
      return;
    }

    this.busy.set(true);
    try {
      await this.database.updateItems(original ? replaceItem(original, next) : addItem(next));
      this.saved.emit([original ? 'Item details updated in items.csv.' : 'Item saved to items.csv.', ...itemWarnings(next, tax)].join(' '));
    } catch (error) {
      this.report((error as Error).message);
    } finally {
      this.busy.set(false);
    }
  }
}
