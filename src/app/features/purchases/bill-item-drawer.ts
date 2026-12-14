import { Component, ElementRef, afterNextRender, computed, inject, input, linkedSignal, output, signal, untracked } from '@angular/core';
import { DatabaseService } from '../../core/database/database.service';
import { DraftStore } from '../../core/draft.service';
import { addItem, replaceItem } from '../../core/database/item-changes';
import { isoDate } from '../../domain/format';
import type { RateRow } from '../../domain/hsn';
import { itemTax } from '../../domain/item-tax';
import { Item, ItemDraft, QUANTITY_UNITS, gstLabel, gstOptions, itemFromDraft, itemKey, itemProblem, nameKey, similarItems } from '../../domain/items';
import { DraftLine } from '../../domain/purchase-plans';
import { Toasts } from '../../shared/toasts';
import { HsnField } from '../items/hsn-field';

export interface ItemSaved { item: Item; added: boolean }

/**
 * The item on a bill line: a new one, filled in from the line, or an edit of one already in Item Details.
 * The bill stays open behind it.
 */
@Component({
  selector: 'app-bill-item-drawer',
  imports: [HsnField],
  templateUrl: './bill-item-drawer.html',
  host: { '(document:keydown.escape)': 'closed.emit()' },
})
export class BillItemDrawer {
  readonly line = input.required<DraftLine>();
  readonly item = input<Item | null>(null); // the one being edited
  readonly billNo = input('');
  readonly closed = output<void>();
  /** The new item's quantity box is the bill line's quantity. */
  readonly quantity = output<string>();
  readonly saved = output<ItemSaved>();

  private readonly database = inject(DatabaseService);
  private readonly store = inject(DraftStore);
  private readonly toasts = inject(Toasts);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  protected readonly units = QUANTITY_UNITS;
  protected readonly label = gstLabel;
  protected readonly tax = computed(() => itemTax(this.database.data()?.sellers ?? [], this.database.data()?.bigTurnover ?? false, this.store.business() ?? undefined));

  protected readonly model = linkedSignal<ItemDraft>(() => {
    const item = this.item();
    return untracked(() => {
      const line = this.line();
      return item
        ? {
          name: item.name, hsn: item.hsn, cost: item.cost > 0 ? String(item.cost) : '', rate: String(item.rate),
          wholesaleRate: item.wholesaleRate > 0 ? String(item.wholesaleRate) : '', unit: item.unit || 'Nos', gst: String(item.gst),
          stock: item.stock === null ? '' : String(item.stock), fee: item.fee > 0 ? String(item.fee) : '',
        }
        : { name: line.name.trim(), hsn: line.hsn, cost: line.rate, rate: '', wholesaleRate: '', unit: line.unit || 'Nos', gst: String(line.gst), stock: '', fee: '' };
    });
  });
  protected readonly gstChoices = computed(() => gstOptions(Number(this.item()?.gst ?? untracked(this.line).gst)));

  protected readonly error = signal('');
  protected readonly wrong = signal<'name' | 'rate' | ''>('');
  protected readonly busy = signal(false);
  /** The item the user has been told looks like another; saving again keeps it. */
  private acknowledged = '';

  constructor() {
    // new: the retail price is the one thing left to fill in
    // an edit starts on the HSN box, with its list of codes open
    afterNextRender(() => {
      const box = this.host.querySelector<HTMLElement>(this.item() ? '#itemHsn' : '[data-field="rate"]');
      box?.focus();
      if (this.item()) box?.dispatchEvent(new Event('input'));
    });
  }

  protected set(change: Partial<ItemDraft>): void {
    this.model.update((m) => ({ ...m, ...change }));
  }

  protected onQuantity(event: Event): void {
    const box = event.target as HTMLInputElement;
    const clean = box.value.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1');
    if (clean !== box.value) box.value = clean;
    this.quantity.emit(clean);
  }

  protected chartRate(row: RateRow): void {
    if (this.gstChoices().includes(row.rate)) {
      this.set({ gst: String(row.rate) });
      this.toasts.show(`GST % set to ${row.rate}% from the rate chart. Please confirm it before you save.`, 'success');
    } else {
      this.toasts.show(`The chart says ${row.sch === 'E' ? 'Nil' : row.rate + '%'}, but ${row.rate}% is not in this app's GST % list. Choose the nearest rate or ask your CA.`, 'info', { duration: 9000 });
    }
  }

  private fail(message: string, field: 'name' | 'rate' | 'hsn' | '' = ''): void {
    this.error.set(message);
    this.wrong.set(field === 'hsn' ? '' : field);
    if (field) this.host.querySelector<HTMLElement>(field === 'hsn' ? '#itemHsn' : `[data-field="${field}"]`)?.focus();
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    event.stopPropagation();
    if (this.busy()) return;
    this.error.set('');
    this.wrong.set('');
    const data = this.database.data();
    if (!data) return;
    const value = this.model();
    const original = this.item();
    const tax = this.tax();
    const rate = Number(value.rate);

    let history = [...(original?.history ?? [])];
    if (!original) history = [{ date: isoDate(), rate }];
    else if (Number.isFinite(rate) && rate !== original.rate) {
      if (!history.length) history.push({ date: '', rate: original.rate });
      history.push({ date: isoDate(), rate });
    }
    // a new item starts at 0 in stock: saving the bill adds the line's quantity
    const next: Item = {
      ...itemFromDraft({ ...value, stock: '0' }, original?.active !== false, history),
      ...(original ? { name: original.name, stock: original.stock } : {}),
    };

    if (!value.rate.trim()) return this.fail('Enter the retail price: the price you sell it at.', 'rate');
    const problem = itemProblem(next, value.rate.trim(), tax);
    if (problem) return this.fail(problem, /HSN/.test(problem) ? 'hsn' : original ? '' : 'name');
    if (!original) {
      if (data.items.some((i) => itemKey(i) === itemKey(next))) return this.fail('This item is already in the item list. Pick it from the list on the bill line instead.', 'name');
      const key = `${nameKey(next.name)}|${next.hsn}`;
      const similar = similarItems(data.items, next);
      if (similar.length && this.acknowledged !== key) {
        this.acknowledged = key;
        return this.fail(`Similar item${similar.length > 1 ? 's' : ''} already in the list: ${similar.slice(0, 3).map((o) => `${o.name} (HSN ${o.hsn})`).join(', ')}. Press the button again to save anyway.`, 'name');
      }
    }

    this.busy.set(true);
    try {
      await this.database.updateItems(original ? replaceItem(original, next) : addItem(next));
      this.saved.emit({ item: next, added: !original });
    } catch (error) {
      this.fail((error as Error).message || 'Could not save the item.');
    } finally {
      this.busy.set(false);
    }
  }
}
