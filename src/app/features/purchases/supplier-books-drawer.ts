import { Component, computed, inject, input, linkedSignal, output } from '@angular/core';
import { DatabaseService } from '../../core/database/database.service';
import { dateLanguage, rupees, shortDate } from '../../domain/format';
import { Books, billGst, billPayState, billReturned, lineValue, owedToSupplier, qtyText, sumPaid, supplyBill, supplyPayState } from '../../domain/purchase-figures';
import { HINDI_STATES, STATES, money2 } from '../../domain/values';
import { DocumentRequest } from './supplier-document';

/**
 * A supplier's books (click their name on Purchase Bills): one section per supply, newest first. Unbilled supplies are
 * ticked; "Make final bill" turns them into the month's bill.
 */
@Component({
  selector: 'app-supplier-books-drawer',
  templateUrl: './supplier-books-drawer.html',
})
export class SupplierBooksDrawer {
  readonly supplierId = input.required<string>();
  readonly closed = output<void>();
  readonly newSupply = output<void>();
  readonly finalBill = output<string[]>(); // the supplies it covers, oldest first
  readonly editSupply = output<string>();
  readonly editBill = output<string>();
  readonly deleteSupply = output<string>();
  readonly pay = output<string>();
  readonly giveBack = output<string>();
  readonly openDocument = output<DocumentRequest>();

  private readonly database = inject(DatabaseService);

  protected readonly money = rupees;
  protected readonly date = shortDate;
  protected readonly qty = qtyText;
  protected readonly gstOf = billGst;
  protected readonly amount = lineValue;

  private readonly books = computed<Books>(() => {
    const data = this.database.data();
    return { suppliers: data?.suppliers ?? [], purchases: data?.purchases ?? [], supplies: data?.supplies ?? [], items: data?.items ?? [] };
  });
  protected readonly supplier = computed(() => this.books().suppliers.find((s) => s.id === this.supplierId()));
  protected readonly intro = computed(() => {
    const s = this.supplier();
    if (!s) return '';
    const name = STATES.find(([code]) => code === s.state)?.[1] ?? s.state;
    const state = s.state && dateLanguage() === 'hi' ? (HINDI_STATES[name] ?? name) : name;
    return [s.gstin ? `GSTIN ${s.gstin}` : 'No GSTIN', s.state ? state : '', s.phone].filter(Boolean).join(' · ');
  });

  private readonly list = computed(() => this.books().supplies.filter((s) => s.supplierId === this.supplierId())
    .sort((a, b) => b.date.localeCompare(a.date) || b.created.localeCompare(a.created)));
  protected readonly unbilled = computed(() => this.list().filter((s) => !supplyBill(s, this.books().purchases)));
  /** All are ticked by default, new ones too: what the user unticked is remembered. */
  private readonly unticked = linkedSignal<string, ReadonlySet<string>>({ source: this.supplierId, computation: () => new Set<string>() });
  protected readonly chosen = computed(() => this.unbilled().filter((s) => !this.unticked().has(s.id)));

  protected readonly sections = computed(() => {
    const list = this.list();
    const first = this.unbilled()[0]?.id;
    return list.map((s, n) => ({
      s, number: list.length - n, billed: supplyBill(s, this.books().purchases), advance: sumPaid(s.payments), due: supplyPayState(s).due,
      open: s.id === first, ticked: !this.unticked().has(s.id),
    }));
  });
  protected readonly bills = computed(() => this.books().purchases.filter((b) => b.supplierId === this.supplierId())
    .sort((a, b) => b.billDate.localeCompare(a.billDate))
    .map((b) => ({ b, pay: billPayState(b, this.books().supplies), returned: billReturned(b) })));

  protected readonly figures = computed(() => {
    const unbilled = this.unbilled();
    const list = this.list();
    return {
      unbilledCount: unbilled.length,
      unbilledValue: money2(unbilled.reduce((a, s) => a + s.total, 0)),
      advance: money2(unbilled.reduce((a, s) => a + sumPaid(s.payments), 0)),
      owed: owedToSupplier(this.books(), this.supplierId()),
      last: list[0]?.date ?? '',
      all: list.length,
    };
  });

  protected readonly makeLabel = computed(() => {
    const chosen = this.chosen();
    if (!chosen.length) return this.unbilled().length ? 'Tick the supplies for the final bill' : 'All supplies are billed';
    return `Make final bill from ${chosen.length} suppl${chosen.length === 1 ? 'y' : 'ies'} · ${rupees(money2(chosen.reduce((a, s) => a + s.total, 0)))}`;
  });

  protected tick(id: string, ticked: boolean): void {
    this.unticked.update((set) => {
      const next = new Set(set);
      if (ticked) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  protected make(): void {
    this.finalBill.emit([...this.chosen()].sort((a, b) => a.date.localeCompare(b.date)).map((s) => s.id));
  }

  protected statement(): void {
    this.openDocument.emit({ kind: 'statement', supplierId: this.supplierId() });
  }

  protected summary(): void {
    const supplyIds = this.chosen().map((s) => s.id);
    if (supplyIds.length) this.openDocument.emit({ kind: 'summary', supplierId: this.supplierId(), supplyIds });
  }
}
