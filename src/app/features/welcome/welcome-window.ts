import { Component, computed, inject, signal, untracked } from '@angular/core';
import { Router } from '@angular/router';
import { Confirm } from '../../shared/confirm';
import { DatabaseService } from '../../core/database/database.service';
import { folderState, isSampleFolder, Folder } from '../../core/database/folder-checks';
import { DraftStore } from '../../core/draft.service';
import { OnboardStep, Onboarding } from '../../core/onboarding';
import { Draft } from '../../domain/draft';
import { ProfileKind, ProfileOf, normalizeBank, normalizeSeller, normalizeTermsSet, profileIdentity } from '../../domain/profile-rules';
import { TermsSet } from '../../domain/profiles';
import { GSTIN_PATTERN, IFSC_PATTERN, accountProblem, emailProblem, gstinStateProblem, phoneProblem, upiProblem } from '../../domain/validation';
import { STATES } from '../../domain/values';
import { GstinStatus } from '../../shared/gstin';
import { readPicture } from '../../shared/picture-file';
import { Toasts } from '../../shared/toasts';

const SAMPLE_ZIP_FOLDER = 'InvoiceGen-sample-data';
const DATA_FOLDER_NAME = 'InvoiceGen Data';
const STEPS: [OnboardStep, string][] = [['folder', 'Data folder'], ['business', 'Your business'], ['payment', 'Payment details'], ['done', 'All set']];

type PickedFolder = FileSystemDirectoryHandle & Folder;
type PickerWindow = Window & {
  showDirectoryPicker?: (options: { id: string; mode: 'readwrite'; startIn: string }) => Promise<PickedFolder>;
};

const filled = (values: unknown[]) => values.some((v) => String(v ?? '').trim());

/** The first-time welcome: sets up the business step by step, or connects the sample data. */
@Component({
  selector: 'app-welcome-window',
  imports: [GstinStatus],
  templateUrl: './welcome-window.html',
  host: { '(document:keydown.escape)': 'escape()' },
})
export class WelcomeWindow {
  protected readonly onboarding = inject(Onboarding);
  private readonly database = inject(DatabaseService);
  private readonly store = inject(DraftStore);
  private readonly confirm = inject(Confirm);
  private readonly router = inject(Router);
  private readonly toasts = inject(Toasts);

  protected readonly states = STATES;
  protected readonly folderName = DATA_FOLDER_NAME;
  protected readonly zipFolder = SAMPLE_ZIP_FOLDER;
  protected readonly canPick = typeof (window as PickerWindow).showDirectoryPicker === 'function';
  protected readonly draft = this.store.draft;
  protected readonly connected = this.database.connected;
  protected readonly error = signal('');
  protected readonly busy = signal(false);
  /** Something was typed here, so closing half-way saves it. */
  private typed = false;

  protected readonly steps = computed(() => {
    const list = this.onboarding.folderStep() ? STEPS : STEPS.filter(([key]) => key !== 'folder');
    const index = list.findIndex(([key]) => key === this.onboarding.step());
    return list.map(([, label], i) => ({ label, done: i < index, current: i === index, number: i + 1 }));
  });
  protected readonly title = computed(() => {
    switch (this.onboarding.step()) {
      case 'sample': return 'Try InvoiceGen with sample data';
      case 'folder': return 'Create your data folder';
      case 'start': return 'Welcome to InvoiceGen';
      default: return 'Set up your business';
    }
  });
  protected readonly subtitle = computed(() => {
    switch (this.onboarding.step()) {
      case 'sample': return 'A ready-made folder with a sample business, customers, items, invoices and reports. Your own data is not touched.';
      case 'folder': return 'Your invoices, customers and items are saved in a folder on this computer.';
      case 'start': return this.connected() ? 'How would you like to start?' : 'Make GST invoices on your own computer. How would you like to start?';
      case 'business': return 'This appears at the top of every invoice. Fields marked * are needed.';
      case 'payment': return 'So customers know how to pay you. You can skip this and add it later.';
      default: return 'Your business is ready.';
    }
  });
  /** Filled once when a step is shown, so what is being typed in the box is never rewritten. */
  protected readonly termsText = computed(() => {
    this.onboarding.step();
    return untracked(() => (this.draft().terms.list || []).join('\n'));
  });
  protected readonly checks = computed(() => {
    const d = this.draft();
    return [
      { done: filled([d.seller.name]), text: d.seller.name || 'Business details', note: '' },
      { done: !!d.seller.logo, text: 'Logo', note: d.seller.logo ? '' : '(not added)' },
      { done: filled([d.bank.bank, d.bank.acc, d.bank.upi]), text: 'Bank & UPI', note: '(optional)' },
      { done: filled(d.terms.list), text: 'Terms & conditions', note: '(optional)' },
    ];
  });

  protected go(step: OnboardStep): void {
    this.error.set('');
    this.onboarding.step.set(step);
  }

  protected chooseBusiness(): void {
    if (this.connected()) return this.go('business');
    this.onboarding.folderStep.set(true); // no data folder yet: make one first
    this.go('folder');
  }

  protected close(): void {
    if (!this.connected()) this.onboarding.dismissed.set(true);
    this.hide();
    // closing half-way keeps what was typed; complete business details are saved to the folder too
    const { seller } = this.draft();
    if (this.typed && this.connected() && filled([seller.name]) && filled([seller.addr]) && filled([seller.state])) {
      this.saveProfiles().catch((error) => console.warn('Could not save the setup details.', error));
    }
    this.typed = false;
  }

  private hide(): void {
    this.error.set('');
    this.onboarding.step.set(null);
  }

  protected escape(): void {
    if (this.onboarding.step() && !this.confirm.question()) this.close();
  }

  /* ---------- the folder ---------- */

  private async pick(id: string, startIn: string): Promise<PickedFolder | null> {
    try {
      return await (window as PickerWindow).showDirectoryPicker!({ id, mode: 'readwrite', startIn });
    } catch (error) {
      if ((error as Error).name !== 'AbortError') throw error;
      return null;
    }
  }

  protected async connectSample(): Promise<void> {
    let chosen: PickedFolder | null;
    try {
      chosen = await this.pick('invoicegen-sample', 'downloads');
    } catch (error) {
      this.error.set((error as Error).message || 'The folder could not be opened.');
      return;
    }
    if (!chosen) return;
    try {
      // Windows "Extract All" can put the files one folder deeper: look inside too.
      let folder = (await isSampleFolder(chosen)) ? chosen : null;
      if (!folder) {
        for await (const entry of chosen.values!()) {
          if (entry.kind === 'directory' && (await isSampleFolder(entry as unknown as PickedFolder))) {
            folder = entry as unknown as PickedFolder;
            break;
          }
        }
      }
      if (!folder) {
        this.error.set(`That is not the sample folder. Choose the unzipped “${SAMPLE_ZIP_FOLDER}” folder: it holds README.txt and the CSV files.`);
        return;
      }
      this.busy.set(true);
      if (!(await this.database.connect(folder, { fromWelcome: true }))) {
        this.error.set(this.database.error() || 'The sample folder could not be connected. Unzip it again and try once more.');
        return;
      }
      this.hide();
      this.toasts.show('Sample data connected. Everything here is made up, so try any feature. When you are done, press Disconnect sample data on the yellow bar.', 'success', { duration: 9000 });
    } catch (error) {
      console.error('Could not connect the sample folder.', error);
      this.error.set((error as Error).message || 'The sample folder could not be connected.');
    } finally {
      this.busy.set(false);
    }
  }

  /**
   * The user picks where the data goes; the named folder is made (or found) there and connected.
   * A place that already is, or already holds, a data folder is used as it is, so nothing is ever doubled.
   */
  protected async chooseLocation(): Promise<void> {
    this.busy.set(true);
    try {
      const place = await this.pick('invoicegen-data-location', 'documents');
      if (!place) return; // the folder window was closed: stay here
      let folder: PickedFolder | null = (await folderState(place)).complete ? place : null;
      let existing = !!folder;
      if (!folder) {
        try {
          const inside = (await place.getDirectoryHandle(DATA_FOLDER_NAME)) as PickedFolder;
          if ((await folderState(inside)).complete) {
            folder = inside;
            existing = true;
          }
        } catch (error) {
          if (!['NotFoundError', 'TypeMismatchError'].includes((error as Error).name)) throw error;
        }
      }
      if (!folder) {
        // An empty folder is used as it is. One that already holds other things gets the data in a folder of its own.
        let empty = true;
        for await (const _ of place.values!()) {
          empty = false;
          break;
        }
        folder = empty || place.name === DATA_FOLDER_NAME ? place : ((await place.getDirectoryHandle(DATA_FOLDER_NAME, { create: true })) as PickedFolder);
      }
      if (await isSampleFolder(folder)) {
        throw new Error('That is the sample data folder. For your own business, make a new, empty folder and choose that.');
      }
      if (!(await this.database.connect(folder, { create: true, fromWelcome: true }))) {
        throw new Error(this.database.error() || 'The data folder could not be set up. Try another location.');
      }
      const where = place.name === folder.name ? folder.name : `${place.name}\\${folder.name}`;
      const note = existing ? `Found your existing data in “${where}”.` : `Data folder ready: ${where}`;
      this.onboarding.folderNote.set(note);
      // a returning user has nothing to set up
      if (existing && (filled([this.draft().seller.name]) || this.database.data()?.sellers.length)) {
        this.hide();
        this.toasts.show(note, 'success');
        return;
      }
      this.go('business');
    } catch (error) {
      console.error('Could not create the data folder.', error);
      this.error.set((error as Error).message || 'The data folder could not be created. Try another location.');
    } finally {
      this.busy.set(false);
    }
  }

  /** A returning user: chooses the folder that already holds the data. */
  protected async existing(): Promise<void> {
    const ok = await this.database.choose();
    if (ok) this.hide();
    else if (ok === false) this.error.set(this.database.error() || 'That folder could not be opened. Choose the folder that holds your InvoiceGen data.');
  }

  /* ---------- the business ---------- */

  private edit(change: (draft: Draft) => Draft): void {
    this.typed = true;
    this.error.set('');
    this.store.edit(change(this.draft()));
  }

  protected seller(field: 'name' | 'addr' | 'state' | 'gstin' | 'mobile' | 'email', event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.edit((d) => ({ ...d, seller: { ...d.seller, [field]: value } }));
  }

  protected bank(field: 'bank' | 'acc' | 'ifsc' | 'branch' | 'upi', event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.edit((d) => ({ ...d, bank: { ...d.bank, [field]: value } }));
  }

  protected terms(event: Event): void {
    const list = (event.target as HTMLTextAreaElement).value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    this.edit((d) => ({ ...d, terms: { list } }));
  }

  protected async logo(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const logo = await readPicture(file);
      this.edit((d) => ({ ...d, seller: { ...d.seller, logo } }));
    } catch (error) {
      input.value = '';
      this.error.set((error as Error).message || 'Could not use that image.');
    }
  }

  protected removeLogo(): void {
    this.edit((d) => ({ ...d, seller: { ...d.seller, logo: '' } }));
  }

  private problem(): string {
    const { seller, bank } = this.draft();
    if (this.onboarding.step() === 'business') {
      if (!filled([seller.name])) return 'Enter your business name.';
      if (!filled([seller.addr])) return 'Enter your business address.';
      if (!filled([seller.state])) return 'Choose your state.';
      const gstin = String(seller.gstin || '').trim();
      if (gstin && !GSTIN_PATTERN.test(gstin.toUpperCase())) return 'The GSTIN does not look right. Check it, or clear the box and add it later.';
      return phoneProblem(seller.mobile) || emailProblem(seller.email) || gstinStateProblem(seller.gstin, seller.state);
    }
    const ifsc = String(bank.ifsc || '').trim();
    if (ifsc && !IFSC_PATTERN.test(ifsc.toUpperCase())) return 'The IFSC code does not look right. It has 11 characters, for example SBIN0001234.';
    return accountProblem(bank.acc) || upiProblem(bank.upi);
  }

  protected next(): void {
    const problem = this.problem();
    if (problem) return this.error.set(problem);
    this.go(this.onboarding.step() === 'business' ? 'payment' : 'done');
  }

  /** Puts what was typed into the folder: the active profile is updated, else one is added. */
  private async saveProfiles(): Promise<void> {
    const d = this.draft();
    const seller = normalizeSeller({
      ...d.seller, sig: d.sign.sig || '', signName: d.sign.companyName && d.sign.companyName !== d.seller.name ? d.sign.companyName : '',
    });
    // the active profile is replaced, else the one with the same name, else it is added
    const put = <K extends ProfileKind>(kind: K, list: ProfileOf[K][], value: ProfileOf[K], active: (p: ProfileOf[K]) => boolean) => {
      let at = list.findIndex(active);
      if (at < 0) at = list.findIndex((p) => profileIdentity(kind, p) === profileIdentity(kind, value));
      return at < 0 ? [...list, value] : list.map((p, i) => (i === at ? value : p));
    };
    await this.database.updateProfiles('seller', (list) => put('seller', list, seller, this.store.isActive.seller));
    const bank = normalizeBank(d.bank);
    if (bank.bank) await this.database.updateProfiles('bank', (list) => put('bank', list, bank, this.store.isActive.bank));
    const terms = normalizeTermsSet({ profileName: 'Default terms', terms: d.terms.list });
    if (!terms.terms.length) return;
    const unchanged = (p: TermsSet) => JSON.stringify(p.terms) === JSON.stringify(terms.terms);
    await this.database.updateProfiles('terms', (list) =>
      // a set with these very lines is already saved: it keeps the name the user gave it
      list.some(unchanged) ? list : put('terms', list, terms, this.store.isActive.terms));
  }

  protected async finish(): Promise<void> {
    this.busy.set(true);
    try {
      await this.saveProfiles();
    } catch (error) {
      console.error('Could not save the setup.', error);
      this.error.set((error as Error).message || 'Could not save your setup. Check that the database folder is connected.');
      return;
    } finally {
      this.busy.set(false);
    }
    this.typed = false;
    this.hide();
    await this.router.navigate(['/generate']);
    this.toasts.show('Your business is set up. Create your first invoice below.', 'success');
  }
}
