import { Component, computed, inject, input, linkedSignal, signal } from '@angular/core';
import { Router } from '@angular/router';
import { DatabaseService } from '../../core/database/database.service';
import { DraftStore } from '../../core/draft.service';
import { taxModeOf, taxModeRaw } from '../../domain/draft';
import { Bank, Seller, TermsSet } from '../../domain/profiles';
import { Profile, ProfileKind, profileIdentity, profileTitle } from '../../domain/profile-rules';
import { Confirm } from '../../shared/confirm';
import { MobileCards } from '../../shared/mobile-cards';
import { Pager } from '../../shared/pager';
import { Toasts } from '../../shared/toasts';
import { InvoiceDetails } from './invoice-details';
import { ProfileDrawer } from './profile-drawer';
import { SETUP_TABS, SetupTab } from './setup-tabs';

/** key and heading of each sortable column. */
const COLUMNS: Record<ProfileKind, [string, string][]> = {
  seller: [['name', 'Business name'], ['gstin', 'GSTIN'], ['addr', 'Address'], ['mobile', 'Mobile'], ['email', 'Email'], ['state', 'State'], ['logo', 'Logo'], ['sig', 'Signature']],
  bank: [['bank', 'Bank'], ['acc', 'Account'], ['ifsc', 'IFSC'], ['branch', 'Branch'], ['upi', 'UPI ID'], ['qrAmt', 'QR total']],
  terms: [['profileName', 'Set name']],
};

type Row = Seller & Bank & TermsSet;
interface Sort { key: string | null; dir: 'asc' | 'desc' }

/** Business & Invoice Setup: one page with four tabs. */
@Component({
  selector: 'app-setup-page',
  imports: [Pager, MobileCards, ProfileDrawer, InvoiceDetails],
  templateUrl: './setup-page.html',
  host: { style: 'display: contents' },
})
export class SetupPage {
  /** From the address: ?tab=bank */
  readonly tab = input<string | undefined>();

  protected readonly database = inject(DatabaseService);
  protected readonly store = inject(DraftStore);
  private readonly router = inject(Router);
  private readonly confirm = inject(Confirm);
  private readonly toasts = inject(Toasts);

  protected readonly tabs = SETUP_TABS;
  protected readonly current = computed<SetupTab>(() => SETUP_TABS.find(([key]) => key === this.tab())?.[0] ?? 'seller');
  protected readonly kind = computed<ProfileKind | null>(() => {
    const tab = this.current();
    return tab === 'meta' ? null : tab;
  });
  protected readonly columns = computed(() => COLUMNS[this.kind() ?? 'seller']);
  protected readonly plural = computed(() => ({ seller: 'seller profiles', bank: 'bank profiles', terms: 'terms sets' })[this.kind() ?? 'seller']);
  protected readonly single = computed(() => ({ seller: 'seller profile', bank: 'bank profile', terms: 'terms set' })[this.kind() ?? 'seller']);

  // each tab keeps its own order, as long as the page is open
  private readonly sorts = signal<Record<ProfileKind, Sort>>({ seller: { key: null, dir: 'asc' }, bank: { key: null, dir: 'asc' }, terms: { key: null, dir: 'asc' } });
  protected readonly sort = computed(() => this.sorts()[this.kind() ?? 'seller']);
  protected readonly pageSize = signal(10);
  /** The drawer: adding (profile null), or editing one. */
  protected readonly open = linkedSignal<SetupTab, { profile: Profile | null } | null>({ source: () => this.current(), computation: () => null });

  protected readonly list = computed<Profile[]>(() => {
    const data = this.database.data();
    const kind = this.kind();
    return data && kind ? { seller: data.sellers, bank: data.banks, terms: data.terms }[kind] : [];
  });
  private readonly sorted = computed(() => {
    const { key, dir } = this.sort();
    const rows = this.list().map((profile, index) => ({ profile: profile as Row, index }));
    if (!key) return rows;
    const value = (p: Row): string | number => {
      const v = p[key as keyof Row];
      return key === 'logo' || key === 'sig' || key === 'qrAmt' ? (v ? 1 : 0) : String(v || '').toLowerCase();
    };
    const direction = dir === 'asc' ? 1 : -1;
    return rows.sort((a, b) => {
      const x = value(a.profile), y = value(b.profile);
      const result = typeof x === 'string' ? x.localeCompare(y as string, undefined, { numeric: true, sensitivity: 'base' }) : x - (y as number);
      return result * direction || a.index - b.index;
    });
  });

  private readonly lastPage = computed(() => Math.max(1, Math.ceil(this.list().length / this.pageSize())));
  protected readonly page = linkedSignal<{ tab: SetupTab; last: number }, number>({
    source: () => ({ tab: this.current(), last: this.lastPage() }),
    computation: ({ tab, last }, previous) => (!previous || previous.source.tab !== tab ? 1 : Math.min(previous.value, last)),
  });
  protected readonly pageRows = computed(() => {
    const start = (this.page() - 1) * this.pageSize();
    return this.sorted().slice(start, start + this.pageSize());
  });
  /** Only one row can be the active one: the first that matches. */
  protected readonly active = computed(() => {
    const kind = this.kind();
    if (!kind) return -1;
    return this.list().findIndex((p) => this.store.isActive[kind](p as Row));
  });

  protected show(tab: SetupTab): void {
    void this.router.navigate(['/setup'], { queryParams: { tab } });
  }

  protected sortBy(key: string): void {
    const kind = this.kind()!;
    const { key: was, dir } = this.sort();
    const next: Sort = was !== key ? { key, dir: 'asc' } : dir === 'asc' ? { key, dir: 'desc' } : { key: null, dir: 'asc' };
    this.sorts.update((all) => ({ ...all, [kind]: next }));
  }

  protected badge(profile: Row): { mode: string; text: string } {
    const mode = taxModeOf(profile);
    const text = mode === 'gst' ? 'GST' : taxModeRaw(profile) === 'composition' ? 'Composition scheme' : mode === 'none' ? 'No tax (plain bill)' : `Own tax: ${profile.taxName}`;
    return { mode, text };
  }

  protected async use(profile: Row): Promise<void> {
    const kind = this.kind()!;
    if (!(await this.store.use(kind, profile))) return this.toasts.show('The active profile could not be saved in browser storage.', 'error');
    this.toasts.show(`${profileTitle(kind, profile)} is now active for this invoice.`, 'success');
  }

  protected async remove(profile: Row): Promise<void> {
    const kind = this.kind()!;
    const what = kind === 'terms' ? 'terms set' : `${kind} profile`;
    const yes = await this.confirm.ask(
      `Delete this ${what}?`,
      `${profileTitle(kind, profile)} will be deleted from the saved ${kind === 'terms' ? 'terms sets' : `${kind} profiles`} CSV. Current invoice details will not change.`,
    );
    if (!yes) return;
    const identity = profileIdentity(kind, profile);
    try {
      await this.database.updateProfiles(kind, (current: Profile[]) => {
        const index = current.findIndex((p) => profileIdentity(kind, p) === identity);
        return current.filter((_, i) => i !== index);
      });
      this.toasts.show('Profile deleted. Current invoice details are unchanged.', 'success');
    } catch (error) {
      this.toasts.show((error as Error).message, 'error');
    }
  }

  protected onSaved({ message, added }: { message: string; added: boolean }): void {
    this.open.set(null);
    if (added) this.page.set(this.lastPage());
    this.toasts.show(message, 'success');
  }
}
