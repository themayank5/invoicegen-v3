import { Component, computed, inject } from '@angular/core';
import { portalTyped, returnTab } from '../../core/return-view';
import { gstr3bFileName, gstr3bSheets, placeOfSupply, xlsxBook } from '../../domain/gstr-files';
import { filedPeriods, signedMoney } from '../../domain/gstr1';
import { Gstr3b, NOT_COVERED, RULES_CHECKED, TOLERANCE, gstr3bFigures, portalNumber, taxOf } from '../../domain/gstr3b';
import { money2 } from '../../domain/values';
import { downloadBlob } from '../../shared/download';
import { MobileCards } from '../../shared/mobile-cards';
import { Toasts } from '../../shared/toasts';
import { GstrCell, GstrTable } from './gstr-table';
import { NilNote } from './nil-note';
import { ReturnControls } from './return-controls';
import { ReturnSource } from './return-source';

interface Check { text: string; ok: boolean }

@Component({
  selector: 'app-gstr3b-tab',
  imports: [GstrTable, MobileCards, NilNote, ReturnControls],
  host: { style: 'display: contents' },
  templateUrl: './gstr3b-tab.html',
})
export class Gstr3bTab {
  protected readonly source = inject(ReturnSource);
  private readonly toasts = inject(Toasts);

  protected readonly tab = returnTab;
  protected readonly money = signedMoney;
  protected readonly tolerance = TOLERANCE;
  protected readonly rulesChecked = RULES_CHECKED;
  protected readonly quarterly = computed(() => this.source.settings().frequency === 'quarterly');
  protected readonly filed = computed(() => filedPeriods(this.source.settings()).includes(this.source.data().period.id));
  protected readonly errors = computed(() => this.source.data().problems.filter((p) => p.level === 'error').length);
  protected readonly figures = computed(() => gstr3bFigures(this.source.data()));

  private key(row: string, field: string): string {
    return `${this.source.data().period.id}|${row}|${field}`;
  }

  protected typed(row: string, field: string): string {
    return portalTyped()[this.key(row, field)] ?? '';
  }

  protected type(row: string, field: string, value: string): void {
    const key = this.key(row, field);
    portalTyped.update((all) => ({ ...all, [key]: value }));
  }

  /** "matches", or how far apart the figure typed from the portal is. */
  private compare(label: string, row: string, field: string, app: number | null): Check[] {
    if (app === null) return [];
    const typed = portalNumber(this.typed(row, field));
    if (typed === null) return [];
    if (Number.isNaN(typed)) return [{ text: `${label}: not a number`, ok: false }];
    const d = money2(typed - app);
    return [d === 0 ? { text: `${label}: matches`, ok: true } : { text: `${label}: portal is ${signedMoney(Math.abs(d))} ${d > 0 ? 'more' : 'less'}`, ok: false }];
  }

  protected readonly rows = computed(() => {
    const g = this.figures();
    const row = (id: string, code: string, name: string, taxable: number, tax: Gstr3b['a'] | null) => ({
      id, code, name, taxable: signedMoney(taxable),
      igst: tax ? signedMoney(tax.igst) : '–', cgst: tax ? signedMoney(tax.cgst) : '–', sgst: tax ? signedMoney(tax.sgst) : '–',
      withTax: Boolean(tax),
      checks: [...this.compare('Taxable', id, 'taxable', taxable), ...this.compare('Tax', id, 'tax', tax ? taxOf(tax) : null)],
    });
    return [
      row('a', '3.1(a)', 'Outward taxable supplies (other than zero rated, nil rated and exempted)', g.a.taxable, g.a),
      row('c', '3.1(c)', 'Other outward supplies (nil rated, exempted)', g.c, null),
      row('e', '3.1(e)', 'Non-GST outward supplies', g.nongst, null),
    ];
  });

  protected readonly states = computed((): GstrCell[][] => {
    const g = this.figures();
    const bold = (text: string): GstrCell => ({ text, bold: true });
    return [
      ...g.states.map((r) => [{ text: placeOfSupply(r.pos) || String(r.pos) }, { text: signedMoney(r.taxable) }, { text: signedMoney(r.igst) }]),
      [bold('Total'), bold(signedMoney(g.statesTaxable)), bold(signedMoney(g.statesIgst))],
    ];
  });

  protected readonly notCovered: GstrCell[][] = NOT_COVERED.map((r) => r.map((text) => ({ text })));

  protected async download(): Promise<void> {
    const data = this.source.data();
    if (data.empty) return;
    try {
      const name = gstr3bFileName(data);
      downloadBlob(await xlsxBook(gstr3bSheets(data, this.figures(), (row, field) => this.typed(row, field))), name);
      this.toasts.show(`${name} saved to your Downloads folder. It has business and tax information, so keep it private.`, 'success', { duration: 7000 });
    } catch (error) {
      console.warn('GSTR-3B download failed.', error);
      this.toasts.show('Could not create the file. Please try again.', 'error');
    }
  }
}
