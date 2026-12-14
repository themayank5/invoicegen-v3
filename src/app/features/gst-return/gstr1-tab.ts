import { Component, computed, inject, output } from '@angular/core';
import { Router } from '@angular/router';
import { DraftStore } from '../../core/draft.service';
import { openSections, showAllProblems } from '../../core/return-view';
import { shortDate } from '../../domain/format';
import { gstr1CsvZip, gstr1FileStem, gstr1Files, gstr1Sheets, xlsxBook } from '../../domain/gstr-files';
import { Doc, NoteDoc, ReturnData, SECTIONS, SectionKey, SmallRow, RateLine, ZERO_TYPES, dueDate, gst, sectionFigures, signedMoney, stateName } from '../../domain/gstr1';
import { InvoiceRecord } from '../../domain/invoices';
import { money2, normalizeState } from '../../domain/values';
import { downloadBlob } from '../../shared/download';
import { Toasts } from '../../shared/toasts';
import { GstrCell, GstrTable } from './gstr-table';
import { NilNote } from './nil-note';
import { ReturnControls } from './return-controls';
import { ReturnSource } from './return-source';

interface Section {
  key: SectionKey; name: string; table: string; help: string; none: boolean;
  head: [string, boolean?][]; rows: GstrCell[][];
  count: number; unit: string; taxable: string; gst: string; cancelled: number;
}

const text = (value: unknown): GstrCell => ({ text: String(value) });
const money = (value: number): GstrCell => ({ text: signedMoney(value) });
const place = (code: string) => (code ? `${code} · ${stateName(code)}` : '—');
const s = (n: number) => (n === 1 ? '' : 's');

/** The head and rows of one section of the return. */
function sectionTable(data: ReturnData, key: SectionKey): Pick<Section, 'head' | 'rows'> {
  const num = (name: string): [string, boolean] => [name, true];
  const taxes: [string, boolean][] = [num('Taxable'), num('IGST'), num('CGST'), num('SGST')];
  const heads = (r: RateLine | SmallRow | ReturnData['hsnb2b'][number]) => [money(r.taxable), money(r.igst), money(r.cgst), money(r.sgst)];
  if (key === 'b2b' || key === 'b2cl' || key === 'cdnr' || key === 'cdnur') {
    const note = key.startsWith('cdn'), withGstin = key === 'b2b' || key === 'cdnr';
    const docs: (Doc & Partial<NoteDoc>)[] = data[key];
    return {
      head: [[note ? 'Note no.' : 'Invoice no.'], ['Date'], ['Customer'], ...(withGstin ? [['GSTIN'] as [string]] : []), ['Place of supply'], ...(note ? [['Against'] as [string]] : []), num(note ? 'Note value' : 'Invoice value'), num('Rate'), ...taxes],
      // an invoice with two tax rates has two rows, each with the invoice details (as in the GST file)
      rows: docs.flatMap((d) => d.rates.map((r) => [{ text: d.no, record: d.record }, { text: shortDate(d.date), nowrap: true }, text(d.name), ...(withGstin ? [text(d.gstin)] : []), text(place(d.pos)), ...(note ? [text(d.against)] : []), money(d.value), text(`${r.rate}%`), ...heads(r)])),
    };
  }
  if (key === 'b2cs') {
    return {
      head: [['Place of supply'], ['Type'], num('Rate'), ...taxes],
      rows: data.b2cs.map((r) => [text(place(r.pos)), text(r.inter ? 'Inter-state' : 'Intra-state'), text(`${r.rate}%`), ...heads(r)]),
    };
  }
  if (key === 'nil') {
    return {
      head: [['Supply'], ['Sold to'], num('Nil-rated'), num('Exempt'), num('Non-GST'), num('Not marked yet')],
      rows: data.nil.map((r) => [text(r.supply), text(r.to), money(r.nil), money(r.exempt), money(r.nongst), r.unknown ? { ...money(r.unknown), bold: true, danger: true } : money(0)]),
    };
  }
  if (key === 'docs') {
    return {
      head: [['Nature of document'], ['First no.'], ['Last no.'], num('Total'), num('Cancelled'), num('Net issued')],
      rows: data.docs.map((r) => [r.type, r.from, r.to, r.total, r.cancelled, r.net].map(text)),
    };
  }
  return {
    head: [['HSN/SAC'], ['Description'], ['Unit'], num('Quantity'), num('Rate'), num('Total value'), ...taxes],
    rows: data[key].map((r) => [r.hsn ? text(r.hsn) : { text: 'missing', danger: true }, text(r.description), text(r.uqc), text(money2(r.qty)), text(`${r.rate}%`), money(r.value), ...heads(r)]),
  };
}

@Component({
  selector: 'app-gstr1-tab',
  imports: [GstrTable, NilNote, ReturnControls],
  host: { style: 'display: contents' },
  templateUrl: './gstr1-tab.html',
})
export class Gstr1Tab {
  protected readonly source = inject(ReturnSource);
  private readonly store = inject(DraftStore);
  private readonly toasts = inject(Toasts);
  private readonly router = inject(Router);
  readonly view = output<InvoiceRecord>();

  protected readonly zeroTypes = ZERO_TYPES;
  protected readonly open = openSections;
  protected readonly showAll = showAllProblems;
  protected readonly money = signedMoney;
  protected readonly quarterly = computed(() => this.source.settings().frequency === 'quarterly');

  protected readonly summary = computed(() => {
    const data = this.source.data(), t = data.totals;
    const errors = data.problems.filter((p) => p.level === 'error').length, warnings = data.problems.length - errors;
    return {
      errors, warnings,
      cards: [
        { cls: 'kpi-blue', label: 'Taxable Value', value: signedMoney(t.taxable), sub: 'Sales less credit notes, plus debit notes' },
        { cls: 'kpi-violet', label: 'Total GST', value: signedMoney(gst(t)), sub: `IGST ${signedMoney(t.igst)} · CGST ${signedMoney(t.cgst)} · SGST ${signedMoney(t.sgst)}` },
        { cls: 'kpi-green', label: 'Documents', value: String(t.invoices + t.creditNotes + t.debitNotes), sub: `${t.invoices} invoice${s(t.invoices)} · ${t.creditNotes} credit note${s(t.creditNotes)}${t.debitNotes ? ` · ${t.debitNotes} debit note${s(t.debitNotes)}` : ''}${t.cancelled ? ` · ${t.cancelled} cancelled` : ''}` },
        { cls: errors ? 'kpi-rose' : 'kpi-amber', label: 'To Fix', value: String(errors), sub: errors ? `and ${warnings} to check` : `${warnings} to check` },
      ],
    };
  });

  protected readonly problems = computed(() => (this.showAll() ? this.source.data().problems : this.source.data().problems.slice(0, 6)));
  protected readonly files = computed(() => gstr1Files(this.source.data()).length);
  protected readonly due = computed(() => shortDate(dueDate(this.source.data().period, 'GSTR-1', this.source.settings(), normalizeState(this.store.draft().seller.state))));

  protected readonly sections = computed((): Section[] => {
    const data = this.source.data();
    if (data.empty) return [];
    return SECTIONS.map(([key, name, table, help]) => {
      const g = sectionFigures(data, key);
      return { key, name, table, help, none: !data[key].length, ...sectionTable(data, key), count: g.count, unit: g.unit, taxable: signedMoney(g.taxable), gst: signedMoney(g.gst), cancelled: g.cancelled };
    });
  });

  protected toggle(key: SectionKey, event: Event): void {
    const opened = (event.target as HTMLDetailsElement).open;
    if (opened === this.open().has(key)) return;
    const next = new Set(this.open());
    if (opened) next.add(key);
    else next.delete(key);
    this.open.set(next);
  }

  protected setZero(key: string, type: string): void {
    const zero = { ...(this.source.settings()['zero'] as Record<string, string> | undefined) };
    if (type) zero[key] = type;
    else delete zero[key];
    void this.store.setReturns({ zero });
  }

  protected editSeller(): void {
    void this.router.navigate(['/setup'], { queryParams: { tab: 'seller' } });
  }

  protected async download(kind: 'csv' | 'xlsx'): Promise<void> {
    const data = this.source.data();
    if (data.empty) return;
    const errors = this.summary().errors;
    try {
      const name = `${gstr1FileStem(data)}${kind === 'csv' ? '_CSV.zip' : '.xlsx'}`;
      downloadBlob(kind === 'csv' ? await gstr1CsvZip(data) : await xlsxBook(gstr1Sheets(data)), name);
      this.toasts.show(`${name} saved to your Downloads folder.${errors ? ` It still has ${errors} problem${s(errors)} to fix.` : ''}`, errors ? 'info' : 'success', { duration: 7000 });
    } catch (error) {
      console.warn('GSTR-1 download failed.', error);
      this.toasts.show('Could not create the file. Please try again.', 'error');
    }
  }
}
