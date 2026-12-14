import { NgTemplateOutlet } from '@angular/common';
import { Component, ElementRef, afterNextRender, computed, inject, input, linkedSignal, output, signal, viewChildren } from '@angular/core';
import { DatabaseService } from '../../core/database/database.service';
import { DraftStore } from '../../core/draft.service';
import { Bank, Seller, TermsSet } from '../../domain/profiles';
import {
  COMPOSITION_WORDING, Profile, ProfileKind, TAX_MODES, normalizeBank, normalizeSeller, normalizeTermsSet, profileIdentity, profileProblem,
  profileTemplateCsv, readProfileImport,
} from '../../domain/profile-rules';
import { checkGstin } from '../../domain/validation';
import { STATES } from '../../domain/values';
import { ContactField } from '../../shared/contact-field';
import { CsvImport } from '../../shared/csv-import';
import { downloadCsv } from '../../shared/download';
import { readPicture } from '../../shared/picture-file';
import { Toasts } from '../../shared/toasts';
import { PictureField } from './picture-field';

const WORDS = {
  seller: {
    title: 'seller profile', many: 'seller profiles', button: 'Seller Profile', edit: 'Edit seller info',
    intro: 'Your business name and address appear at the top of every invoice.',
    help: 'Easiest: download the template. It has the same fields as this form and one example row (not imported). Required: Business name, Address. Optional: GSTIN, Show GSTIN on invoices (yes/no), Tax type (gst, none or own), Tax name, Bill title, Mobile, Email, Seller state, Name shown below signature. Add the logo and signature afterwards with Edit.',
  },
  bank: {
    title: 'bank profile', many: 'bank profiles', button: 'Bank Profile', edit: 'Edit bank & UPI details',
    intro: 'Printed on your invoices so customers know how to pay you.',
    help: 'Easiest: download the template. It has the same fields as this form and one example row (not imported). Required: Bank name. Optional: Account number, IFSC, Branch, UPI ID, Include invoice total in QR (yes/no).',
  },
  terms: {
    title: 'terms set', many: 'terms sets', button: 'Set', edit: 'Edit terms & conditions',
    intro: 'Printed at the bottom of your invoices. Write one term per line.',
    help: 'Easiest: download the template. It has one example set (not imported). Columns: Set name, Term. Write one term per row; rows with the same set name become one set.',
  },
};

/** Adds a profile (in a drawer inside the page card, with CSV import), or edits the one given. */
@Component({
  selector: 'app-profile-drawer',
  imports: [NgTemplateOutlet, ContactField, CsvImport, PictureField],
  templateUrl: './profile-drawer.html',
  host: { style: 'display: contents', '(document:keydown.escape)': 'closed.emit()' },
})
export class ProfileDrawer {
  readonly kind = input.required<ProfileKind>();
  readonly profile = input<Profile | null>(null);
  readonly closed = output<void>();
  /** Saved or imported: the message to show. `added` when something new is at the end of the list. */
  readonly saved = output<{ message: string; added: boolean }>();

  private readonly database = inject(DatabaseService);
  protected readonly store = inject(DraftStore);
  private readonly toasts = inject(Toasts);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly pictures = viewChildren(PictureField);

  protected readonly states = STATES;
  protected readonly taxModes = TAX_MODES;
  protected readonly wording = COMPOSITION_WORDING;
  protected readonly words = computed(() => WORDS[this.kind()]);
  protected readonly seller = computed(() => (this.kind() === 'seller' ? (this.profile() as Seller | null) : null));
  protected readonly bank = computed(() => (this.kind() === 'bank' ? (this.profile() as Bank | null) : null));
  protected readonly set = computed(() => (this.kind() === 'terms' ? (this.profile() as TermsSet | null) : null));
  protected readonly taxMode = linkedSignal(() => this.seller()?.taxMode ?? 'gst');
  protected readonly gstin = linkedSignal(() => this.seller()?.gstin ?? '');
  protected readonly gstinCheck = computed(() => checkGstin(this.gstin()));
  /** Shown inside the edit drawer; the add drawer reports with a message. */
  protected readonly error = signal('');
  protected readonly busy = signal(false);

  constructor() {
    afterNextRender(() => {
      const first = () => this.host.nativeElement.querySelector<HTMLElement>('input:not([type=file]):not([type=hidden]), textarea, select')?.focus();
      if (this.profile()) first();
      else setTimeout(first, 260); // after it has slid in
    });
  }

  private fail(message: string): void {
    if (this.profile()) this.error.set(message);
    else this.toasts.show(message, 'error');
  }

  private async read(form: HTMLFormElement): Promise<Profile> {
    const values: Record<string, unknown> = { ...this.profile(), ...Object.fromEntries(new FormData(form).entries()) };
    if (this.kind() === 'bank') values['qrAmt'] = (form.elements.namedItem('qrAmt') as HTMLInputElement).checked;
    for (const field of this.pictures()) {
      const { file, removed } = field.edit();
      values[field.name()] = file ? await readPicture(file) : removed ? '' : (this.seller()?.[field.name()] ?? '');
    }
    return this.kind() === 'seller' ? normalizeSeller(values) : this.kind() === 'bank' ? normalizeBank(values) : normalizeTermsSet(values);
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy()) return;
    this.error.set('');
    const kind = this.kind();
    const original = this.profile();
    this.busy.set(true);
    try {
      const profile = await this.read(event.target as HTMLFormElement);
      const problem = profileProblem(kind, profile);
      if (problem) return this.fail(problem);
      const wasActive = original !== null && this.isActive(original);
      const identity = profileIdentity(kind, profile);
      const was = original && profileIdentity(kind, original);
      await this.database.updateProfiles(kind, (current: Profile[]) => {
        const index = was === null ? -1 : current.findIndex((p) => profileIdentity(kind, p) === was);
        if (was !== null && index < 0) throw new Error(`This ${kind} profile is no longer in ${kind}.csv.`);
        if (current.some((p, i) => i !== index && profileIdentity(kind, p) === identity)) throw new Error(`This ${kind} profile already exists.`);
        return index < 0 ? [...current, profile] : current.map((p, i) => (i === index ? profile : p));
      });
      // the stored profile refers to the picture files, so that is the one put on the invoice
      const stored = this.list().find((p) => profileIdentity(kind, p) === identity) ?? profile;
      if ((!original || wasActive) && !(await this.store.use(kind, stored))) throw new Error('Saved, but the active invoice selection could not be saved.');
      this.saved.emit({ message: original ? 'Profile updated.' : 'Profile added and set as active.', added: !original });
    } catch (error) {
      this.fail((error as Error).message || 'Could not save the profile.');
    } finally {
      this.busy.set(false);
    }
  }

  private list(): Profile[] {
    const data = this.database.data();
    return data ? { seller: data.sellers, bank: data.banks, terms: data.terms }[this.kind()] : [];
  }

  private isActive(profile: Profile): boolean {
    const active = this.store.isActive;
    return this.kind() === 'seller' ? active.seller(profile as Seller) : this.kind() === 'bank' ? active.bank(profile as Bank) : active.terms(profile as TermsSet);
  }

  protected template(): void {
    downloadCsv(profileTemplateCsv(this.kind()), `${this.kind()}-template.csv`);
  }

  protected async importFile(file: File): Promise<void> {
    const kind = this.kind();
    try {
      const additions: Profile[] = readProfileImport(kind, await file.text());
      let added = 0;
      await this.database.updateProfiles(kind, (current: Profile[]) => {
        const seen = new Set(current.map((p) => profileIdentity(kind, p)));
        const fresh = additions.filter((p) => {
          const identity = profileIdentity(kind, p);
          if (seen.has(identity)) return false;
          seen.add(identity);
          return true;
        });
        if (!fresh.length) throw new Error('No new profiles to add. All valid CSV entries already exist.');
        added = fresh.length;
        return [...current, ...fresh];
      });
      this.saved.emit({ message: `${added} ${kind === 'terms' ? 'terms set(s)' : `${kind} profile(s)`} imported and saved.`, added: true });
    } catch (error) {
      this.toasts.show((error as Error).message || `Could not read ${kind}.csv.`, 'error');
    }
  }
}
