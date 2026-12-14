import { Component, ElementRef, Injector, afterNextRender, computed, inject, input, linkedSignal, output, signal, untracked } from '@angular/core';
import { DatabaseService } from '../../core/database/database.service';
import { DraftStore } from '../../core/draft.service';
import { isoDate, rupees } from '../../domain/format';
import { Item, gstLabel } from '../../domain/items';
import { PAY_CHOICES, defaultPayMode } from '../../domain/payments';
import {
  Books, billPayState, catalogItem, isIntra, lineValue, mergeLines, nextDocNo, purchaseTotals, qtyText, sumPaid, supplierState, supplyPayState,
} from '../../domain/purchase-figures';
import { Draft, DraftLine, blankLine, docKind, filledLines, numberHint, planSave, refused } from '../../domain/purchase-plans';
import { money2, normalizeState } from '../../domain/values';
import { Toasts } from '../../shared/toasts';
import { SupplierDrawer } from '../suppliers/supplier-drawer';
import { BillItemDrawer, ItemSaved } from './bill-item-drawer';

/** What the form was opened for. */
export interface PurchaseForm {
  kind: 'bill' | 'supply';
  id: string; // '' for a new one
  supplierId: string;
  fromSupplies: string[]; // a final bill made from these
}

/** The rates a bill line can have, old ones included: it records what the supplier charged. */
const LINE_RATES = [0, 0.1, 0.25, 1.5, 3, 5, 12, 18, 28, 40];

/** On top of the bill: the item on a line, or a new supplier. */
type Overlay = { kind: 'item'; line: number; item: Item | null } | { kind: 'supplier'; known: ReadonlySet<string> };

function startDraft(form: PurchaseForm, books: Books): Draft {
  const supply = form.kind === 'supply';
  const fresh = { payStatus: 'notpaid' as const, paidAmount: '', payMode: defaultPayMode(), payRef: '', autoNo: false };
  const toDraft = (l: { name: string; hsn?: string; qty: number; unit?: string; rate: number; gst: number }, extra: Partial<DraftLine> = {}): DraftLine =>
    ({ name: l.name, hsn: l.hsn ?? '', qty: String(l.qty), unit: l.unit || 'Nos', rate: String(l.rate), gst: Number(l.gst) || 0, ...extra });
  if (form.id) {
    const s = supply ? books.supplies.find((x) => x.id === form.id) : undefined;
    const b = supply ? undefined : books.purchases.find((x) => x.id === form.id);
    const record = s ?? b;
    if (record) {
      const fromSupplies = b?.fromSupplies ?? [];
      const lines = record.lines.map((l) => toDraft(l, { fromSupply: fromSupplies.length > 0 && l.fromSupply !== false }));
      return {
        ...fresh, kind: form.kind, id: record.id, supplierId: record.supplierId, billNo: s ? s.challanNo : b!.billNo, date: s ? s.date : b!.billDate,
        dueDate: b?.dueDate ?? '', fromSupplies: [...fromSupplies], lines: lines.length ? lines : [blankLine()], updateCost: true,
        blocked: Boolean(b?.blocked), note: record.note,
      };
    }
  }
  const supplierId = form.supplierId || (books.suppliers.length === 1 ? books.suppliers[0].id : '');
  // the final bill: every supply's items, the same item at the same rate and GST together
  const covered = form.fromSupplies.map((id) => books.supplies.find((s) => s.id === id)).filter((s) => !!s);
  const lines = mergeLines(covered.flatMap((s) => s.lines)).map((l) => toDraft(l, { fromSupply: true, linked: true }));
  const billNo = nextDocNo(books, supply ? 'challan' : 'bill', supplierId);
  return {
    ...fresh, kind: form.kind, id: '', supplierId, billNo, autoNo: Boolean(billNo), date: isoDate(), dueDate: '',
    fromSupplies: [...form.fromSupplies], lines: lines.length ? lines : [blankLine()], updateCost: true, blocked: false, note: '',
  };
}

const digits = (text: string) => text.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1');

/** A purchase bill, a challan, or the final bill made from challans. */
@Component({
  selector: 'app-purchase-drawer',
  imports: [BillItemDrawer, SupplierDrawer],
  templateUrl: './purchase-drawer.html',
  host: { '(document:keydown.escape)': 'escape()' },
})
export class PurchaseDrawer {
  readonly form = input.required<PurchaseForm>();
  readonly closed = output<void>();
  readonly saved = output<string>();

  private readonly database = inject(DatabaseService);
  private readonly store = inject(DraftStore);
  private readonly toasts = inject(Toasts);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly injector = inject(Injector);

  protected readonly today = isoDate();
  protected readonly rates = LINE_RATES;
  protected readonly modes = PAY_CHOICES;
  protected readonly money = rupees;
  protected readonly qtyText = qtyText;
  protected readonly gstLabel = gstLabel;
  protected readonly amount = lineValue;

  private readonly books = computed<Books>(() => {
    const data = this.database.data();
    return { suppliers: data?.suppliers ?? [], purchases: data?.purchases ?? [], supplies: data?.supplies ?? [], items: data?.items ?? [] };
  });
  private readonly ownState = computed(() => normalizeState(this.store.business()?.state));

  /** Read once when the form opens: saving an item or a supplier from here must not reset what is typed. */
  protected readonly draft = linkedSignal(() => {
    const form = this.form();
    return untracked(() => startDraft(form, this.books()));
  });

  protected readonly isSupply = computed(() => this.draft().kind === 'supply');
  protected readonly fromSupplies = computed(() => this.draft().fromSupplies.length > 0);
  private readonly covered = computed(() => this.books().supplies.filter((s) => this.draft().fromSupplies.includes(s.id)));
  protected readonly editing = computed(() => Boolean(this.draft().id));
  protected readonly suppliers = computed(() => [...this.books().suppliers].sort((a, b) => a.name.localeCompare(b.name)));
  protected readonly itemNames = computed(() => this.books().items.filter((i) => i.active !== false).map((i) => i.name));
  protected readonly hint = computed(() => numberHint(this.draft(), this.books()));

  protected readonly title = computed(() => {
    const d = this.draft();
    if (this.isSupply()) return this.editing() ? `Supply · challan ${d.billNo}` : 'New supply (challan)';
    if (this.fromSupplies()) return this.editing() ? `Final bill ${d.billNo}` : 'Make the final bill';
    return this.editing() ? `Purchase bill ${d.billNo}` : 'New purchase bill';
  });
  protected readonly intro = computed(() => {
    if (this.isSupply()) return 'One delivery from a supplier, with its challan. Saving it adds the items to stock.';
    if (this.fromSupplies()) {
      const c = this.covered();
      return `For ${c.length} suppl${c.length === 1 ? 'y' : 'ies'}: challan ${c.map((s) => s.challanNo).join(', ')}. Stock was added by the supplies, so this bill does not add it again.`;
    }
    return this.editing() ? 'Change the bill and save. Stock moves by the difference.' : 'A bill for one delivery. Saving it adds the items to stock.';
  });
  protected readonly submitLabel = computed(() =>
    this.editing() ? 'Save changes' : this.isSupply() ? 'Save supply' : this.fromSupplies() ? 'Save final bill' : 'Save purchase bill');

  protected readonly rows = computed(() => {
    const fromSupplies = this.fromSupplies();
    return this.draft().lines.map((line) => {
      const named = Boolean(line.name.trim());
      const item = catalogItem(this.books().items, line.name);
      const extra = fromSupplies && !line.fromSupply && named; // a line on the final bill that is on no challan
      const note = !named ? ''
        : extra ? 'Not on any challan, so stock is not added. If goods came, add a challan for them.'
        : item ? (item.stock === null ? 'Stock is not tracked for this item' : `In stock: ${qtyText(item.stock)} ${item.unit || ''}`)
        : 'Not in Item Details – stock is not changed';
      return { line, item, extra, note, locked: fromSupplies && Boolean(line.fromSupply), isNew: !item && named };
    });
  });

  private readonly supplier = computed(() => this.books().suppliers.find((s) => s.id === this.draft().supplierId));
  protected readonly totals = computed(() => purchaseTotals(filledLines(this.draft()), isIntra(this.supplier(), this.ownState())));
  protected readonly intra = computed(() => isIntra(this.supplier(), this.ownState()));
  protected readonly noGstin = computed(() => Boolean(this.supplier() && !this.supplier()!.gstin));
  protected readonly noState = computed(() => Boolean(this.supplier() && !supplierState(this.supplier())));

  /** A saved record's payments are managed with + Pay in the list. */
  protected readonly paidSoFar = computed(() => {
    const d = this.draft();
    if (!d.id) return 0;
    if (d.kind === 'supply') {
      const supply = this.books().supplies.find((s) => s.id === d.id);
      return supply ? supplyPayState(supply).paid : 0;
    }
    const bill = this.books().purchases.find((b) => b.id === d.id);
    return bill ? billPayState(bill, this.books().supplies).paid : 0;
  });
  protected readonly advance = computed(() => (!this.editing() && this.fromSupplies() ? sumPaid(this.covered().flatMap((s) => s.payments)) : 0));

  protected readonly error = signal('');
  /** The box the message is about. */
  protected readonly wrong = signal('');
  protected readonly busy = signal(false);
  protected readonly overlay = signal<Overlay | null>(null);

  protected readonly overlayLine = computed(() => {
    const open = this.overlay();
    return open?.kind === 'item' ? this.draft().lines[open.line] : undefined;
  });

  constructor() {
    afterNextRender(() => this.host.querySelector<HTMLElement>('.customer-drawer .btn-close')?.focus());
  }

  private focus(selector: string): void {
    afterNextRender(() => this.host.querySelector<HTMLElement>(selector)?.focus(), { injector: this.injector });
  }

  protected escape(): void {
    if (this.overlay() || document.querySelector('#actionConfirmModal')) return; // what is on top closes first
    this.closed.emit();
  }

  private clearError(): void {
    this.error.set('');
    this.wrong.set('');
  }

  protected set(change: Partial<Draft>): void {
    this.draft.update((d) => ({ ...d, ...change }));
  }

  private setLine(index: number, change: Partial<DraftLine>): void {
    this.draft.update((d) => ({ ...d, lines: d.lines.map((l, i) => (i === index ? { ...l, ...change } : l)) }));
  }

  protected chooseSupplier(supplierId: string): void {
    this.set({ supplierId });
    const d = this.draft();
    // a number we filled in follows the supplier
    if (!d.id && (d.autoNo || !d.billNo.trim())) {
      const billNo = nextDocNo(this.books(), docKind(d), supplierId);
      this.set({ billNo, autoNo: Boolean(billNo) });
    }
  }

  protected selectAuto(event: Event): void {
    const box = event.target as HTMLInputElement;
    if (this.draft().autoNo) setTimeout(() => box.select(), 0);
  }

  protected onName(index: number, value: string): void {
    this.clearError();
    const line = this.draft().lines[index];
    const item = catalogItem(this.books().items, value);
    if (item && !line.linked) { // picked from the list: fill in what Item Details knows
      this.setLine(index, { name: item.name, hsn: item.hsn, unit: item.unit || 'Nos', gst: item.gst, rate: line.rate || (item.cost > 0 ? String(item.cost) : ''), linked: true });
      this.focus(`[data-field="line:${index}:qty"]`);
      return;
    }
    this.setLine(index, { name: value, ...(item ? {} : { linked: false }) });
  }

  protected onNumber(index: number, field: 'qty' | 'rate', event: Event): void {
    const box = event.target as HTMLInputElement;
    const clean = digits(box.value);
    if (clean !== box.value) box.value = clean;
    this.setLine(index, { [field]: clean });
  }

  protected onHsn(index: number, hsn: string): void {
    this.setLine(index, { hsn });
  }

  protected onGst(index: number, gst: string): void {
    this.setLine(index, { gst: Number(gst) });
  }

  protected onPaidAmount(event: Event): void {
    const box = event.target as HTMLInputElement;
    const clean = digits(box.value);
    if (clean !== box.value) box.value = clean;
    this.set({ paidAmount: clean });
  }

  protected choosePay(payStatus: Draft['payStatus']): void {
    this.clearError();
    this.set({ payStatus });
  }

  protected addLine(): void {
    this.clearError();
    this.set({ lines: [...this.draft().lines, blankLine()] });
    this.focus(`[data-field="line:${this.draft().lines.length - 1}:name"]`);
  }

  protected removeLine(index: number): void {
    this.clearError();
    const lines = this.draft().lines.filter((_, i) => i !== index);
    this.set({ lines: lines.length ? lines : [blankLine()] });
  }

  /* ---------- on top of the bill ---------- */

  protected newItem(line: number): void {
    this.overlay.set({ kind: 'item', line, item: null });
  }

  protected editItem(line: number, item: Item): void {
    this.overlay.set({ kind: 'item', line, item });
  }

  protected onItemQty(qty: string): void {
    const open = this.overlay();
    if (open?.kind === 'item') this.setLine(open.line, { qty });
  }

  protected onItemSaved({ item, added }: ItemSaved): void {
    const open = this.overlay();
    if (open?.kind !== 'item') return;
    const line = this.draft().lines[open.line];
    this.overlay.set(null);
    this.clearError();
    if (!added) {
      this.setLine(open.line, { hsn: item.hsn, unit: item.unit, gst: item.gst });
      this.toasts.show(`${item.name} was updated in Item Details.`, 'success');
      return;
    }
    this.setLine(open.line, { name: item.name, hsn: item.hsn, unit: item.unit, gst: item.gst, rate: line.rate || (item.cost > 0 ? String(item.cost) : ''), linked: true });
    this.toasts.show(`${item.name} was added to Item Details. Save the bill to put its ${Number(line.qty) > 0 ? `${qtyText(Number(line.qty))} ${item.unit}` : 'quantity'} into stock.`, 'success');
  }

  protected newSupplier(): void {
    this.overlay.set({ kind: 'supplier', known: new Set(this.books().suppliers.map((s) => s.id)) });
  }

  protected onSupplierSaved(message: string): void {
    const open = this.overlay();
    this.overlay.set(null);
    this.toasts.show(message, 'success');
    if (open?.kind !== 'supplier') return;
    const added = this.books().suppliers.find((s) => !open.known.has(s.id));
    if (added) this.chooseSupplier(added.id);
  }

  /* ---------- saving ---------- */

  protected noSubmit(event: Event): void {
    if ((event.target as HTMLElement).tagName === 'INPUT') event.preventDefault(); // Enter does not save the bill by accident
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy()) return;
    this.clearError();
    const draft = this.draft();
    const ownState = this.ownState();
    const outcome = planSave(draft, this.books(), ownState);
    if (refused(outcome)) {
      this.error.set(outcome.error);
      this.wrong.set(outcome.field ?? '');
      if (outcome.field) this.host.querySelector<HTMLElement>(`[data-field="${outcome.field}"]`)?.focus();
      return;
    }
    this.busy.set(true);
    try {
      this.saved.emit(await this.database.updateBooks((books) => planSave(draft, books, ownState)));
    } catch (error) {
      console.error('Could not save.', error);
      this.error.set((error as Error).message || `Could not save the ${draft.kind === 'supply' ? 'supply' : 'purchase bill'}.`);
    } finally {
      this.busy.set(false);
    }
  }

  protected rupeesPaid(value: number): string {
    return rupees(money2(value));
  }
}
