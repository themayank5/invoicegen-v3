import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { Bank, Seller, TermsSet } from '../domain/profiles';
import { sampleMode, setSampleMode } from './backup/sample-mode';
import {
  DRAFT_KEY, Draft, applyBank, applySeller, applyTerms, blankDraft, isActiveBank, isActiveSeller, isActiveTerms, loadDraft, parseDraft, taxModeOf, taxModeRaw,
} from '../domain/draft';
import { NUMBERING_KEY, Numbering, nextNumber, parseNumber, readNumbering } from '../domain/numbering';
import { DatabaseData } from './database/read-folder';
import { DatabaseService } from './database/database.service';
import { resetReturnView } from './return-view';
import { EWAY_KEY, ewayLimit } from '../domain/eway';
import { refreshRowTaxes } from '../domain/row-tax';
import { TEMPLATE_KEY, TemplateSettings, readTemplates } from '../domain/invoice-style';

const GSTR1_KEY = 'gst_invoice_gstr1_v1';
/** '1' or '0', as the original writes it: what new invoices start with. */
const ROUND_DEFAULT_KEY = 'gst_invoice_round_default_v1';

const storedRound = (): boolean => {
  try {
    return localStorage.getItem(ROUND_DEFAULT_KEY) === '1';
  } catch {
    return false;
  }
};
const keepRound = (on: boolean): void => {
  try {
    localStorage.setItem(ROUND_DEFAULT_KEY, on ? '1' : '0');
  } catch {
    /* storage blocked */
  }
};

/** The choices of the GST Return page; Setup asks the two turnover ones too. */
export interface Gstr1 { frequency: string; bigTurnover: boolean; everBig: boolean; [key: string]: unknown }

const readGstr1 = (raw: unknown): Gstr1 => {
  const saved = (raw && typeof raw === 'object' ? raw : {}) as Partial<Gstr1>;
  const zero = Object.entries((saved['zero'] ?? {}) as Record<string, string>).filter(([, v]) => ['nil', 'exempt', 'nongst'].includes(v));
  const filed = Array.isArray(saved['filed']) ? (saved['filed'] as string[]).filter((id) => /^(M:\d{4}-\d{2}|Q:\d{4}-[1-4])$/.test(id)) : [];
  return {
    ...saved,
    zero: Object.fromEntries(zero), filed: [...new Set(filed)],
    bigTurnover: saved.bigTurnover === true, everBig: saved.everBig === true,
    frequency: saved.frequency === 'quarterly' && saved.bigTurnover !== true ? 'quarterly' : 'monthly',
  };
};

const stored = (key: string): unknown => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
};
const keep = (key: string, value: unknown): boolean => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
};

/** The choices kept in this browser: the invoice being made (with the active profiles), numbering and turnover. */
@Injectable({ providedIn: 'root' })
export class DraftStore {
  private readonly database = inject(DatabaseService);
  private readonly current = signal<Draft>(loadDraft());
  private readonly numbers = signal<Numbering>(readNumbering(stored(NUMBERING_KEY)));
  private readonly returns = signal<Gstr1>(readGstr1(stored(GSTR1_KEY)));
  private readonly limit = signal(ewayLimit(stored(EWAY_KEY)));
  private readonly loaded = signal(new Map<string, string>()); // 'asset:…' -> data URL
  private readonly round = signal(storedRound());
  private readonly looks = signal(readTemplates(stored(TEMPLATE_KEY)));

  readonly draft = this.current.asReadonly();
  readonly roundDefault = this.round.asReadonly();
  /** The default template, its paper size and the changes made to each template. */
  readonly templates = this.looks.asReadonly();
  readonly numbering = this.numbers.asReadonly();
  readonly gstr1 = this.returns.asReadonly();
  /** Invoices above this value are offered an e-way bill. */
  readonly ewayLimit = this.limit.asReadonly();

  /** The business using the app: the active one, or the first profile while none is chosen. */
  readonly business = computed<Seller | null>(() => {
    const { seller, sign } = this.current();
    if (!seller.name) return this.database.data()?.sellers[0] ?? null;
    return {
      ...seller, sig: sign.sig, signName: sign.companyName,
      taxMode: taxModeRaw(seller), taxName: seller.taxName ?? '', billTitle: seller.billTitle ?? '',
    };
  });

  constructor() {
    // pictures are needed to tell which profile is active
    effect(() => {
      const missing = (this.database.data()?.sellers ?? []).flatMap((s) => [s.logo, s.sig]).filter((v): v is string => !!v?.startsWith('asset:'));
      untracked(() => void this.loadPictures(missing));
    });
    effect(() => {
      if (!this.database.opened()) return;
      untracked(() => {
        const data = this.database.data();
        if (data) void this.onFolder(data);
      });
    });
    // another tab, or the original app, changed the invoice
    window.addEventListener('storage', (event) => {
      if (event.key === DRAFT_KEY) this.current.set(parseDraft(event.newValue));
    });
  }

  picture = (value: string | null): string => (value?.startsWith('asset:') ? (this.loaded().get(value) ?? '') : (value ?? ''));

  isActive = {
    seller: (profile: Seller) => isActiveSeller(this.current(), profile, this.picture),
    bank: (profile: Bank) => isActiveBank(this.current(), profile),
    terms: (profile: TermsSet) => isActiveTerms(this.current(), profile),
  };

  /** Puts the profile on the invoice. False when the browser could not keep it. */
  async use(kind: 'seller' | 'bank' | 'terms', profile: Seller | Bank | TermsSet): Promise<boolean> {
    if (kind === 'seller') {
      const seller = profile as Seller;
      await this.loadPictures([seller.logo, seller.sig].filter((v): v is string => !!v?.startsWith('asset:')));
      return this.change((d) => {
        const next = applySeller(d, seller, this.picture);
        const previous = taxModeOf(d.seller);
        if (taxModeOf(next.seller) === previous) return next;
        const copy = structuredClone(next);
        refreshRowTaxes(copy, previous, this.database.data()?.items ?? []);
        return copy;
      });
    }
    return this.change((d) => (kind === 'bank' ? applyBank(d, profile as Bank) : applyTerms(d, profile as TermsSet)));
  }

  change(edit: (draft: Draft) => Draft): boolean {
    const next = edit(this.current());
    if (!keep(DRAFT_KEY, next)) return false;
    this.current.set(next);
    return true;
  }

  /** New invoices start with whatever was last chosen under "Round off total". */
  chooseRound(on: boolean): void {
    keepRound(on);
    this.round.set(on);
    void this.database.updateSettings({ roundOffDefault: on });
  }

  saveTemplates(next: TemplateSettings): void {
    keep(TEMPLATE_KEY, next);
    this.looks.set(next);
    void this.database.updateSettings({ templates: next });
  }

  /** Keeps the invoice being typed on screen even when the browser cannot store it; false then. */
  edit(next: Draft): boolean {
    const kept = keep(DRAFT_KEY, next);
    this.current.set(next);
    return kept;
  }

  nextNumber(date: string, current = '', quote = this.current().docType === 'quotation'): string {
    return nextNumber(date, this.numbers(), this.database.data()?.invoices ?? [], { current, quote });
  }

  /** For testing: numbers start again at 001. Saved invoices stay. */
  resetNumbering(): void {
    const used = (this.database.data()?.invoices ?? []).map((i) => i.invoiceNo.toLowerCase());
    this.saveNumbering({ ...this.numbers(), counters: {}, ignored: used });
    const date = this.current().meta.date;
    this.change((d) => ({ ...d, meta: { ...d.meta, no: this.nextNumber(date) } }));
  }

  /** After a restore: the counters follow the highest number in the backup. They only ever go up. */
  raiseCounters(highest: Record<string, number>): void {
    const numbering = this.numbers();
    const counters = { ...numbering.counters };
    for (const [key, seq] of Object.entries(highest)) counters[key] = Math.max(Number(counters[key]) || 0, seq);
    this.saveNumbering({ ...numbering, counters });
  }

  /** Returns true when quarterly filing had to change to monthly. */
  setTurnover(patch: { bigTurnover?: boolean; everBig?: boolean }): boolean {
    const before = this.returns();
    void this.setReturns(patch);
    return before.frequency === 'quarterly' && this.returns().frequency === 'monthly';
  }

  /** Call it from a click: a month marked as filed must reach the folder, so writing may be asked for. */
  setReturns(patch: Partial<Gstr1>): Promise<void> {
    const next = readGstr1({ ...this.returns(), ...patch });
    keep(GSTR1_KEY, next);
    this.returns.set(next);
    return this.database.chooseSettings({ gstr1: next });
  }

  /** Remembers the highest number used, so it is never handed out again even if the document is deleted. */
  noteNumberUsed(no: string): void {
    const numbering = this.numbers();
    const ignored = numbering.ignored.filter((n) => n !== no.toLowerCase());
    const parsed = parseNumber(no);
    let counters = numbering.counters;
    if (parsed) {
      const series = ({ QTN: 'Q:', CN: 'C:', DN: 'D:' } as Record<string, string>)[parsed.prefix.toUpperCase()] ?? '';
      const key = `${series}${parsed.fy}`;
      if (parsed.seq > (Number(counters[key]) || 0)) counters = { ...counters, [key]: parsed.seq };
    }
    if (counters === numbering.counters && ignored.length === numbering.ignored.length) return;
    this.saveNumbering({ ...numbering, counters, ignored });
  }

  setEwayLimit(value: number): void {
    if (value === this.limit()) return;
    keep(EWAY_KEY, { limit: value });
    this.limit.set(value);
    void this.database.updateSettings({ eway: { limit: value } });
  }

  private saveNumbering(next: Numbering): void {
    keep(NUMBERING_KEY, next);
    this.numbers.set(next);
    void this.database.updateSettings({ numbering: next });
  }

  private async loadPictures(refs: string[]): Promise<void> {
    const missing = refs.filter((ref) => !this.loaded().has(ref));
    if (!missing.length) return;
    const found = await Promise.all(missing.map(async (ref) => [ref, await this.database.picture(ref)] as const));
    this.loaded.update((map) => new Map([...map, ...found.filter(([, url]) => url)]));
  }

  /** As the original does when a folder is connected. */
  private async onFolder(data: DatabaseData): Promise<void> {
    // invoice numbers and GSTR-1 choices belong to the folder: those of another one must never carry over
    const own = readNumbering(data.settings?.['numbering']);
    const empty = [data.customers, data.items, data.invoices, data.sellers, data.banks, data.terms].every((list) => !list.length);
    const numbering = empty ? readNumbering(null) : own;
    keep(NUMBERING_KEY, numbering);
    this.numbers.set(numbering);
    const gstr1 = readGstr1(data.settings?.['gstr1']);
    keep(GSTR1_KEY, gstr1);
    this.returns.set(gstr1);
    resetReturnView();
    const limit = ewayLimit(data.settings?.['eway']);
    keep(EWAY_KEY, { limit });
    this.limit.set(limit);

    const settings = data.settings;
    if (settings && this.database.folderIsNewer(settings)) {
      if (settings['templates'] && typeof settings['templates'] === 'object') {
        keep(TEMPLATE_KEY, settings['templates']);
        this.looks.set(readTemplates(settings['templates']));
      }
      const round = settings['roundOffDefault'];
      if (typeof round === 'boolean') {
        keepRound(round);
        this.round.set(round);
      }
    }

    const blank = () => this.change((d) => ({ ...blankDraft(), round: this.round(), lang: d['lang'] }));
    const signed = [...data.invoices].reverse().map((r) => (r.snapshot['sign'] as { sig?: string } | undefined)?.sig).find(Boolean);
    if (empty) {
      blank();
      setSampleMode(false);
    }
    if (data.sample !== sampleMode()) {
      // going into the sample folder shows its business; leaving it takes that business off the invoice
      blank();
      if (data.sample) {
        const [seller] = data.sellers, [bank] = data.banks, [terms] = data.terms;
        if (seller) await this.use('seller', seller);
        if (bank) await this.use('bank', bank);
        if (terms) await this.use('terms', terms);
        if (signed) {
          await this.loadPictures(signed.startsWith('asset:') ? [signed] : []);
          this.change((d) => ({ ...d, sign: { ...d.sign, sig: this.picture(signed) || null, companyName: seller?.name || d.sign.companyName } }));
        }
      }
      setSampleMode(data.sample);
    }
    if (!empty && !data.sample && !this.current().seller.name.trim() && data.sellers.length) {
      // a new browser or computer: use the folder's own business
      await this.use('seller', data.sellers[0]);
      const { bank, terms, sign } = this.current();
      if (data.banks.length && ![bank.bank, bank.acc, bank.upi].some((v) => v.trim())) await this.use('bank', data.banks[0]);
      if (data.terms.length && !terms.list.some((t) => t.trim())) await this.use('terms', data.terms[0]);
      if (!sign.sig && signed) {
        await this.loadPictures(signed.startsWith('asset:') ? [signed] : []);
        this.change((d) => ({ ...d, sign: { ...d.sign, sig: this.picture(signed) || null } }));
      }
    }

    // a new invoice takes the next number of this folder; one being edited keeps its own
    const draft = this.current();
    const untouched = !String(draft.customer.name ?? '').trim() && !draft.items.some((i) => String(i.name ?? '').trim());
    if (untouched || !data.invoices.some((r) => r.status !== 'draft' && r.invoiceNo === draft.meta.no)) {
      const no = this.nextNumber(draft.meta.date);
      if (draft.meta.no !== no) this.change((d) => ({ ...d, meta: { ...d.meta, no } }));
    }
  }
}
