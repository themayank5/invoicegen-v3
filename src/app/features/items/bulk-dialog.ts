import { Component, computed, inject, input, output, signal } from '@angular/core';
import { patchItems } from '../../core/database/item-changes';
import { DatabaseService } from '../../core/database/database.service';
import { amount } from '../../domain/format';
import { PlanRow, PriceField, PriceMethod, Rounding, planSummary, pricePlan, stockPlan, withRate } from '../../domain/item-rows';
import { Item, itemKey, quantity } from '../../domain/items';

export interface BulkDone {
  label: string;
  message: string;
  previous: Map<string, Partial<Item>>;
}

const METHODS: [PriceMethod, string][] = [
  ['pct-up', 'Increase by %'], ['pct-down', 'Decrease by %'], ['amt-up', 'Increase by ₹'], ['amt-down', 'Decrease by ₹'],
  ['set', 'Set to exact value'], ['margin', 'Set margin % (from purchase price)'],
];
const FIELD_NAMES: Record<PriceField, string> = { rate: 'retail rate', wholesaleRate: 'wholesale rate', cost: 'purchase price' };

@Component({
  selector: 'app-bulk-dialog',
  templateUrl: './bulk-dialog.html',
  host: { '(document:keydown.escape)': 'closed.emit()' },
})
export class BulkDialog {
  readonly kind = input.required<'price' | 'stock'>();
  readonly items = input.required<readonly Item[]>();
  readonly closed = output<void>();
  readonly done = output<BulkDone>();

  private readonly database = inject(DatabaseService);

  protected readonly field = signal<PriceField>('rate');
  private readonly chosenMethod = signal<PriceMethod>('pct-up');
  protected readonly value = signal('');
  protected readonly rounding = signal<Rounding>('none');
  protected readonly stockMethod = signal<'add' | 'sub' | 'set'>('add');
  protected readonly error = signal('');
  protected readonly busy = signal(false);

  // "Set margin" only makes sense for a selling price
  protected readonly methods = computed(() => METHODS.filter(([m]) => this.field() !== 'cost' || m !== 'margin'));
  protected readonly method = computed(() => (this.methods().some(([m]) => m === this.chosenMethod()) ? this.chosenMethod() : 'pct-up'));
  protected readonly valueLabel = computed(() => {
    const m = this.method();
    return m.startsWith('pct') ? 'Percent (%)' : m === 'margin' ? 'Target margin (%)' : m === 'set' ? 'Value (₹)' : 'Amount (₹)';
  });

  protected readonly rows = computed(() => (this.kind() === 'price'
    ? pricePlan(this.items(), this.field(), this.method(), this.value(), this.rounding())
    : stockPlan(this.items(), this.stockMethod(), this.value())));
  protected readonly summary = computed(() => planSummary(this.rows()));

  protected setMethod(method: string): void {
    this.chosenMethod.set(method as PriceMethod);
  }

  protected show(value: number | null): string {
    return value === null ? '—' : this.kind() === 'price' ? `₹${amount(value)}` : quantity(value);
  }

  protected async apply(): Promise<void> {
    const rows: PlanRow[] = this.summary().changing;
    if (!rows.length) {
      this.error.set('Nothing to change. Check the value you entered.');
      return;
    }
    const isPrice = this.kind() === 'price';
    const field = this.field();
    // the save works on the items as just read from the file, so they are matched by content
    const next = new Map(rows.map((r) => [JSON.stringify(r.item), r.next as number]));
    const patch = (item: Item): Partial<Item> => {
      const value = next.get(JSON.stringify(item))!;
      return !isPrice ? { stock: value } : field === 'rate' ? withRate(item, value) : { [field]: value };
    };
    const previous = new Map(rows.map(({ item }) => [
      itemKey(item),
      (!isPrice ? { stock: item.stock } : field === 'rate' ? { rate: item.rate, history: item.history } : { [field]: item[field] }) as Partial<Item>,
    ]));
    const many = rows.length === 1 ? '' : 's';

    this.busy.set(true);
    this.error.set('');
    try {
      await this.database.updateItems(patchItems(rows.map((r) => r.item), patch));
      this.done.emit(isPrice
        ? { label: `${FIELD_NAMES[field]} change`, message: `${rows.length} item${many} updated: ${FIELD_NAMES[field]} changed and saved to items.csv.`, previous }
        : { label: 'stock change', message: `Stock updated for ${rows.length} item${many} and saved to items.csv.`, previous });
    } catch (error) {
      this.error.set((error as Error).message);
    } finally {
      this.busy.set(false);
    }
  }
}
