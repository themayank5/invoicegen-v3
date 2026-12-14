import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { importItems, patchItems, removeItems, undoPatches } from '../../core/database/item-changes';
import { DatabaseService } from '../../core/database/database.service';
import { DraftStore } from '../../core/draft.service';
import { ItemChange } from '../../core/database/save-items';
import { Trash, TrashEntry } from '../../core/trash';
import { isoDate, rupees, shortDate } from '../../domain/format';
import { ITEM_FILTERS, ItemFilter, ItemRow, ItemSort, ItemSortKey, itemRows, lowStock, matchesItemFilter, matchesItemSearch, nextItemSort, sortItemRows } from '../../domain/item-rows';
import { itemTax } from '../../domain/item-tax';
import { GST_RATES, Item, QUANTITY_UNITS, hsnFormatOk, isLegacyGst, itemKey, itemProblem, itemTemplateCsv, itemsCsv, marginOf, normalizeUnit, percentText, quantity, readItemImport, stockState } from '../../domain/items';
import { Confirm } from '../../shared/confirm';
import { downloadCsv } from '../../shared/download';
import { MobileCards } from '../../shared/mobile-cards';
import { Pager } from '../../shared/pager';
import { Toasts } from '../../shared/toasts';
import { BulkDialog, BulkDone } from './bulk-dialog';
import { ItemDetail } from './item-detail';
import { ItemDrawer } from './item-drawer';

type Open =
  | { view: 'add' }
  | { view: 'edit' | 'detail'; item: Item }
  | { view: 'price' | 'stock'; items: Item[] };

// kept while the app is open, so Undo is still there after looking at another page
const bulkUndo = signal<{ label: string; previous: Map<string, Partial<Item>> } | null>(null);

const plural = (n: number) => `${n} item${n === 1 ? '' : 's'}`;

@Component({
  selector: 'app-items-page',
  imports: [Pager, MobileCards, ItemDrawer, ItemDetail, BulkDialog],
  templateUrl: './items-page.html',
  host: { style: 'display: contents' },
})
export class ItemsPage {
  protected readonly database = inject(DatabaseService);
  private readonly store = inject(DraftStore);
  private readonly trash = inject(Trash);
  private readonly toasts = inject(Toasts);
  private readonly confirm = inject(Confirm);

  protected readonly money = rupees;
  protected readonly date = shortDate;
  protected readonly qty = quantity;
  protected readonly percent = percentText;
  protected readonly margin = marginOf;
  protected readonly stock = stockState;
  protected readonly oldGst = isLegacyGst;
  protected readonly gstRates = GST_RATES;
  protected readonly units = QUANTITY_UNITS;
  protected readonly bulkUndo = bulkUndo;

  protected readonly search = signal('');
  protected readonly filter = signal<ItemFilter>('all');
  protected readonly sort = signal<ItemSort>({ key: null, dir: 'asc' });
  protected readonly pageSize = signal(10);
  protected readonly open = signal<Open | null>(null);
  protected readonly bulkGst = signal('18');
  protected readonly bulkUnit = signal('Nos');

  private readonly items = computed(() => this.database.data()?.items ?? []);
  protected readonly invoices = computed(() => this.database.data()?.invoices ?? []);
  protected readonly tax = computed(() => itemTax(this.database.data()?.sellers ?? [], this.database.data()?.bigTurnover ?? false, this.store.business() ?? undefined));
  protected readonly rows = computed(() => itemRows(this.items(), this.invoices(), this.tax()));
  protected readonly filtered = computed(() => sortItemRows(
    this.rows().filter((r) => matchesItemFilter[this.filter()](r) && matchesItemSearch(r, this.search())), this.sort(), this.tax()));

  protected readonly filters = computed(() => {
    const gst = this.tax().taxMode === 'gst';
    return ITEM_FILTERS.filter(([value]) => gst || value !== 'oldgst').map(([value, label]) => [value, !gst && value === 'missing' ? 'Missing rate' : label] as const);
  });

  protected readonly columns = computed((): [ItemSortKey, string, string][] => {
    const tax = this.tax();
    const gstColumn: [ItemSortKey, string, string][] = tax.taxMode === 'none' ? [] : [['gst', tax.taxMode === 'own' ? tax.taxName : 'GST', '']];
    return [
      ['name', 'Name', 'item-name-col'], ['cost', 'Purchase Price', 'text-end item-price-col'], ['rate', 'Retail Price', 'text-end item-price-col'],
      ['wholesale', 'Wholesale Price', 'text-end item-price-col'], ['stock', 'Stock', 'text-end'], ['unit', 'Unit', ''], ...gstColumn,
      ['qty', 'Qty Sold', 'text-end item-qty-col'], ['revenue', 'Revenue', 'text-end'], ['last', 'Last Sold', 'item-last-col'], ['status', 'Active', 'text-center'],
    ];
  });

  private readonly lastPage = computed(() => Math.max(1, Math.ceil(this.filtered().length / this.pageSize())));
  protected readonly page = linkedSignal<{ view: string; last: number }, number>({
    source: () => ({ view: `${this.search()}|${this.filter()}|${this.sort().key}|${this.sort().dir}`, last: this.lastPage() }),
    computation: ({ view, last }, previous) => (!previous || previous.source.view !== view ? 1 : Math.min(previous.value, last)),
  });
  protected readonly pageRows = computed(() => {
    const start = (this.page() - 1) * this.pageSize();
    return this.filtered().slice(start, start + this.pageSize());
  });

  /** Positions in the list. Cleared when rows move: after a delete, an add, an import or a bulk change. */
  protected readonly selected = signal<ReadonlySet<number>>(new Set());
  protected readonly allPageSelected = computed(() => this.pageRows().length > 0 && this.pageRows().every((r) => this.selected().has(r.index)));
  private readonly chosen = computed(() => this.items().filter((_, i) => this.selected().has(i)));

  protected readonly cards = computed(() => {
    const rows = this.rows();
    const count = (test: (r: ItemRow) => unknown) => rows.filter(test).length;
    const sold = rows.filter((r) => r.sold);
    const bestQty = [...sold].sort((a, b) => b.qty - a.qty)[0];
    const bestRevenue = [...sold].sort((a, b) => b.revenue - a.revenue)[0];
    type Card = { color: string; label: string; value: string; sub: string; filter?: ItemFilter };
    const cards: Card[] = [
      { color: 'kpi-blue', label: 'Total Items', value: String(rows.length), sub: `${sold.length} sold · ${count((r) => !r.item.active)} inactive`, filter: 'all' },
      { color: 'kpi-green', label: 'Best Seller', value: bestQty?.item.name ?? '—', sub: bestQty ? `${quantity(bestQty.qty)} ${bestQty.item.unit} sold` : 'No sales yet' },
      { color: 'kpi-violet', label: 'Top Revenue Item', value: bestRevenue?.item.name ?? '—', sub: bestRevenue ? `${rupees(bestRevenue.revenue)} billed` : 'No sales yet' },
      { color: 'kpi-amber', label: 'Not Sold (90 days)', value: String(count((r) => !r.recent)), sub: 'No sale in 90 days or never', filter: 'unsold' },
      { color: 'kpi-red', label: 'Low Stock', value: String(count(lowStock)), sub: 'Under 10 in stock (red under 5)', filter: 'lowstock' },
      { color: 'kpi-rose', label: 'Missing Details', value: String(count((r) => r.missing)), sub: this.tax().taxMode === 'gst' ? 'Missing / invalid HSN or ₹0 rate' : '₹0 rate', filter: 'missing' },
    ];
    return cards;
  });

  protected currentItem(): Item | null {
    const open = this.open();
    return open && 'item' in open ? open.item : null;
  }

  protected currentRow(): ItemRow | undefined {
    const item = this.currentItem();
    return this.rows().find((r) => r.item === item);
  }

  protected bulkItems(): Item[] {
    const open = this.open();
    return open && 'items' in open ? open.items : [];
  }

  protected hsnDigits(): string {
    return this.tax().bigTurnover ? '6 or 8' : '4, 6 or 8';
  }

  protected sortBy(key: ItemSortKey): void {
    this.sort.update((s) => nextItemSort(s, key));
  }

  protected select(index: number, on: boolean): void {
    this.selected.update((set) => {
      const next = new Set(set);
      if (on) next.add(index);
      else next.delete(index);
      return next;
    });
  }

  protected selectPage(on: boolean): void {
    for (const row of this.pageRows()) this.select(row.index, on);
  }

  protected clearSelection(): void {
    this.selected.set(new Set());
  }

  private async apply(change: ItemChange, success: string): Promise<boolean> {
    try {
      await this.database.updateItems(change);
      this.toasts.show(success, 'success');
      return true;
    } catch (error) {
      this.toasts.show((error as Error).message, 'error');
      return false;
    }
  }

  /* ---------- bulk actions ---------- */

  private async bulkPatch(label: string, patch: Partial<Item>, done: string): Promise<void> {
    const chosen = this.chosen();
    const previous = new Map(chosen.map((item) => [itemKey(item),
      Object.fromEntries(Object.keys(patch).map((field) => [field, item[field as keyof Item]])) as Partial<Item>]));
    if (await this.apply(patchItems(chosen, () => patch), `${plural(chosen.length)} ${done} and saved to items.csv.`)) {
      bulkUndo.set({ label, previous });
      this.clearSelection();
    }
  }

  protected setGst(): Promise<void> {
    const gst = Number(this.bulkGst());
    return this.bulkPatch('GST change', { gst }, `set to ${gst}% GST`);
  }

  protected setUnit(): Promise<void> {
    const unit = normalizeUnit(this.bulkUnit());
    return this.bulkPatch('unit change', { unit }, `set to unit ${unit}`);
  }

  protected setActive(active: boolean): Promise<void> {
    return active ? this.bulkPatch('mark active', { active }, 'marked active') : this.bulkPatch('mark inactive', { active }, 'marked inactive');
  }

  protected openBulk(view: 'price' | 'stock'): void {
    this.open.set({ view, items: this.chosen() });
  }

  protected bulkDone(done: BulkDone): void {
    bulkUndo.set({ label: done.label, previous: done.previous });
    this.open.set(null);
    this.clearSelection();
    this.toasts.show(done.message, 'success');
  }

  protected async undoBulk(): Promise<void> {
    const undo = bulkUndo();
    if (undo && (await this.apply(undoPatches(undo.previous), `Undone: ${undo.label}.`))) bulkUndo.set(null);
  }

  protected exportSelected(): void {
    const chosen = this.chosen();
    downloadCsv(itemsCsv(chosen), `items-selected-${isoDate()}.csv`);
    this.toasts.show(`${plural(chosen.length)} exported to CSV.`, 'success');
  }

  /* ---------- one item, or deleting ---------- */

  protected async toggle(row: ItemRow, event: Event): Promise<void> {
    const box = event.target as HTMLInputElement;
    const active = box.checked;
    const saved = await this.apply(patchItems([row.item], () => ({ active })),
      `${row.item.name} is now ${active ? 'active' : 'inactive and hidden from the invoice item list'}.`);
    if (!saved) box.checked = !active;
  }

  protected async remove(row: ItemRow): Promise<void> {
    if (await this.confirm.ask('Delete this item?', `${row.item.name} will be deleted from the saved items.csv file.`)) {
      await this.delete([row], `${row.item.name} was deleted.`);
    }
  }

  protected async removeSelected(): Promise<void> {
    const rows = this.rows().filter((r) => this.selected().has(r.index));
    const one = rows.length === 1;
    if (await this.confirm.ask(`Delete ${rows.length} selected item${one ? '' : 's'}?`, `${one ? 'This item' : 'These items'} will be deleted from the saved items.csv file.`)) {
      await this.delete(rows, `${plural(rows.length)} deleted and saved to items.csv.`);
    }
  }

  private async delete(rows: ItemRow[], message: string): Promise<void> {
    let entries: TrashEntry[] = [];
    try {
      await this.database.updateItems(removeItems(rows.map((r) => r.item)));
      entries = this.trash.add('item', rows.map((r) => ({ label: r.item.name || 'Item', data: r.item, index: r.index })));
    } catch (error) {
      this.toasts.show((error as Error).message, 'error');
      return;
    }
    this.clearSelection();
    bulkUndo.set(null);
    this.toasts.show(message, 'info', { action: { label: 'Undo', run: () => void this.undoDelete(entries) } });
  }

  private async undoDelete(entries: TrashEntry[]): Promise<void> {
    try {
      if (entries.length === 1) {
        await this.trash.restoreOne(entries[0]);
        this.toasts.show(`${entries[0].label} was restored.`, 'success');
        return;
      }
      const { restored } = await this.trash.restore(entries);
      this.toasts.show(`${plural(restored)} restored.`, 'success');
    } catch (error) {
      this.toasts.show((error as Error).message, 'error');
    }
  }

  /* ---------- add, edit, import ---------- */

  /** After adding: show the whole list from the top, where new items go. */
  private showNewItems(): void {
    this.clearSelection();
    this.sort.set({ key: null, dir: 'asc' });
    this.filter.set('all');
    this.search.set('');
    this.page.set(1);
  }

  protected onSaved(message: string): void {
    const added = this.open()?.view === 'add';
    this.open.set(null);
    if (added) this.showNewItems();
    this.toasts.show(message, 'success');
  }

  protected template(): void {
    downloadCsv(itemTemplateCsv(), 'items-template.csv');
  }

  protected async importFile(file: File): Promise<void> {
    try {
      if (!/\.csv$/i.test(file.name)) throw new Error('Choose a CSV file.');
      const tax = this.tax();
      const parsed = readItemImport(await file.text(), tax.taxMode === 'gst');
      // imported rows meet the same rules as the Add an item form
      const problems: string[] = [];
      const valid = parsed.items.filter((item) => {
        const problem = itemProblem(item, String(item.rate), tax);
        if (problem) problems.push(problem);
        return !problem;
      });
      const invalidRows = parsed.invalidRows + problems.length;
      if (!valid.length && problems.length) throw new Error(`No rows could be imported. ${problems[0]}`);
      let added = 0;
      await this.database.updateItems(importItems(valid, (n) => (added = n)));
      if (!added) {
        this.toasts.show(`No new items to add. ${invalidRows ? `${invalidRows} invalid row(s) skipped.` : 'All valid rows were already in the catalog.'}`, 'error');
        return;
      }
      this.open.set(null);
      this.showNewItems();
      const n = parsed.notes;
      this.toasts.show(`${added} item(s) imported and saved to items.csv. ${valid.length - added} duplicate(s) skipped.`
        + (invalidRows ? ` ${invalidRows} invalid row(s) skipped.` : '')
        + (problems.length ? ` For example: ${problems[0]}` : '')
        + (n.examples ? ` ${n.examples} example row(s) left out.` : '')
        + (n.unit ? ` ${n.unit} row(s) had a unit that is not in the list, so it was set to Nos.` : '')
        + (n.gst ? ` ${n.gst} row(s) had a GST % that is not used (0, 5, 18 or 40), so it was set to 18%. Check these items.` : ''),
      n.unit || n.gst ? 'info' : 'success');
    } catch (error) {
      this.toasts.show((error as Error).message, 'error');
    }
  }

  protected validHsn(row: ItemRow): boolean {
    return hsnFormatOk(row.item.hsn, this.tax().bigTurnover);
  }
}
