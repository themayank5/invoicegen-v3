import { Injectable, computed, inject, signal } from '@angular/core';
import { Confirm } from '../../shared/confirm';
import { Toasts } from '../../shared/toasts';
import { Item, stockState } from '../../domain/items';
import { Onboarding } from '../onboarding';
import { DATA_FILES, innerDataFolder, missingFiles } from './folder-checks';
import { forgetFolder, rememberFolder, savedFolder } from './folder-store';
import { DatabaseData, readFolder } from './read-folder';
import { BooksPlan, saveBooks } from './save-purchases';
import { ExpenseChange, saveExpenses } from './save-expenses';
import { CustomerChange, saveCustomers } from './save-customers';
import { ItemChange, saveItems } from './save-items';
import { deleteSupplier, saveSupplierEdit, saveSuppliers } from './save-suppliers';
import { SupplierChange } from './supplier-changes';
import { ProfileChange, saveProfiles } from './save-profiles';
import { saveInvoices } from './save-invoices';
import { BooksChange } from '../../domain/invoice-changes';
import { ProfileKind, ProfileOf } from '../../domain/profile-rules';
import { Seller } from '../../domain/profiles';
import { adoptSignature, loadDraft, taxModeOf } from '../../domain/draft';
import { Supplier } from '../../domain/purchases';
import { SETTINGS_FILE, Settings, parseSettings, saveSettings } from './settings-file';
import { WritableFolder } from './writable-folder';

// parts of the File System Access API that TypeScript does not declare yet
type Access = { mode: 'read' | 'readwrite' };
type FolderHandle = FileSystemDirectoryHandle & {
  queryPermission(access: Access): Promise<PermissionState>;
  requestPermission(access: Access): Promise<PermissionState>;
};
type PickerWindow = Window & { showDirectoryPicker?: (options: Access & { id: string; startIn?: string }) => Promise<FolderHandle> };

export type DatabaseStatus = 'disconnected' | 'connecting' | 'needs-permission' | 'connected';

// Everything saved goes into the files, so connecting asks to change them, as the original app does.
const ACCESS: Access = { mode: 'readwrite' };

export interface ConnectOptions {
  /** Chosen by the user just now: a folder inside it may be meant, and missing files may be made. */
  picked?: boolean;
  /** Make the missing files without asking: the welcome window has just made this folder. */
  create?: boolean;
  /** The welcome window carries on by itself afterwards. */
  fromWelcome?: boolean;
}

const megabytes = (bytes: number) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);


/** When the settings last changed in this browser: the same key as the original app. */
const SETTINGS_SAVED_KEY = 'gst_invoice_settings_saved_v1';

/** The data files of a folder. The first six are always there. */
const CSV_FILES = [...DATA_FILES, 'payments', 'suppliers', 'purchases', 'supplies', 'expenses', 'audit-log'];

export interface FolderFiles {
  csv: { name: string; text: string }[];
  images: { name: string; bytes: ArrayBuffer }[];
  settings: Settings | null;
}

@Injectable({ providedIn: 'root' })
export class DatabaseService {
  private readonly state = signal<DatabaseStatus>('disconnected');
  private readonly loaded = signal<DatabaseData | null>(null);
  private readonly problem = signal('');
  private readonly name = signal('');
  private readonly confirm = inject(Confirm);
  private readonly toasts = inject(Toasts);
  private folder: FolderHandle | null = null;
  private saving: Promise<unknown> = Promise.resolve(); // one save at a time
  private waitingSettings: Settings | null = null; // settings not yet written: there was no permission to write

  private readonly opens = signal(0);
  private readonly onboarding = inject(Onboarding);
  private readonly started = signal(false);
  private readonly newVisitor = signal(false);
  /** The folder's settings being used because they were newer than this browser's. */
  private newerSettings: Settings | null = null;

  /** Counts the folders that have been opened, for what has to happen once on each. */
  readonly opened = this.opens.asReadonly();
  readonly status = this.state.asReadonly();
  readonly data = this.loaded.asReadonly();
  readonly error = this.problem.asReadonly();
  readonly folderName = this.name.asReadonly();
  readonly connected = computed(() => this.state() === 'connected');
  /** The last folder has been tried: until then nothing asks for one. */
  readonly ready = this.started.asReadonly();
  /** No data folder is remembered in this browser yet. */
  readonly firstVisit = this.newVisitor.asReadonly();

  /** On start: reconnect the last folder if the browser still allows it. */
  async restore(): Promise<void> {
    try {
      // a stuck browser store must not leave the app waiting for ever
      const folder = (await Promise.race([savedFolder(), new Promise((resolve) => setTimeout(resolve, 4000))])) as FolderHandle | undefined;
      this.newVisitor.set(!folder);
      if (!folder) return;
      this.folder = folder;
      this.name.set(folder.name);
      if ((await folder.queryPermission(ACCESS)) === 'granted') {
        await this.load(folder);
      } else {
        this.problem.set('The saved CSV folder needs permission again. Use “Connect Database” to reconnect.');
        this.state.set('needs-permission');
      }
    } catch (error) {
      console.error('Could not restore the data folder.', error);
      this.problem.set('The saved CSV folder could not be restored. Use “Connect Database” to reconnect.');
    } finally {
      this.started.set(true);
    }
  }

  /** Must be called from a click: the folder used last time, or else one chosen now. Undefined when nothing was chosen. */
  async reconnect(): Promise<boolean | undefined> {
    if (this.folder && (await this.connect(this.folder))) return true;
    return this.choose();
  }

  /** Must be called from a click. Undefined when the folder window was closed. */
  async choose(): Promise<boolean | undefined> {
    const picker = (window as PickerWindow).showDirectoryPicker;
    if (!picker) {
      this.problem.set('This browser cannot open folders. Use Chrome or Edge.');
      return false;
    }
    let folder: FolderHandle;
    try {
      folder = await picker.call(window, { ...ACCESS, id: 'invoicegen-data' });
    } catch (error) {
      if ((error as Error).name === 'AbortError') return undefined;
      this.problem.set((error as Error).message);
      return false;
    }
    return this.connect(folder, { picked: true });
  }

  /** Connects a folder, making its data files when that is wanted. Must be called from a click. */
  async connect(folder: FileSystemDirectoryHandle, options: ConnectOptions = {}): Promise<boolean | undefined> {
    let target = folder as FolderHandle;
    let made: string[] = [];
    try {
      if ((await target.queryPermission(ACCESS)) !== 'granted' && !(await this.allowWriting(target))) {
        throw new Error('Write permission was not granted for the selected csv folder.');
      }
      if (options.picked) {
        const inner = await innerDataFolder(target);
        if (inner) {
          this.toasts.show(`Your data is in the folder “${inner.name}” inside “${target.name}”, so that folder was connected.`, 'info', { duration: 9000 });
          target = inner;
        }
        if ((await missingFiles(target)).length === DATA_FILES.length && !window.confirm(`The folder “${target.name}” has no InvoiceGen data yet.

Set it up as your new data folder? Six empty data files (customers, items, seller, bank, terms, invoices) will be created in it.

Choose Cancel if this is the wrong folder.`)) return undefined;
      }
      if (options.picked || options.create) made = await (await import('./folder-setup')).createMissingFiles(target);
    } catch (error) {
      console.error('Could not prepare the data folder.', error);
      this.problem.set((error as Error).message || 'Could not access all required CSV files in the selected folder.');
      return false;
    }
    if (!(await this.load(target, options.fromWelcome))) return false;
    this.newVisitor.set(false);
    await rememberFolder(target).catch((error) => {
      console.error('The folder could not be remembered.', error);
      this.toasts.show('Connected for this session, but this browser could not remember the folder. It may need to be selected again after refresh.', 'warning');
    });
    if (made.length) this.toasts.show(`New data folder ready: created ${made.join(', ')}. Start with Business & Invoice Setup.`, 'success', { duration: 9000 });
    return true;
  }

  async disconnect(): Promise<void> {
    await forgetFolder().catch((error) => console.warn('Could not forget the data folder.', error));
    this.folder = null;
    this.loaded.set(null);
    this.name.set('');
    this.problem.set('');
    this.state.set('disconnected');
  }

  /** Must be called from a click, so that the browser may ask for permission. */
  updateCustomers(change: CustomerChange): Promise<void> {
    return this.save(async (folder) => ({ customers: await saveCustomers(folder, change) }));
  }

  /** Must be called from a click, like updateCustomers. */
  updateItems(change: ItemChange): Promise<void> {
    const gstSeller = this.gstSeller();
    return this.save(async (folder) => ({ items: await saveItems(folder, gstSeller, change) }));
  }

  /** Bills, supplies and stock together. Gives the message the plan made. Must be called from a click. */
  async updateBooks(plan: BooksPlan): Promise<string> {
    const gstSeller = this.gstSeller();
    let message = '';
    await this.save(async (folder) => {
      const saved = await saveBooks(folder, gstSeller, plan);
      message = saved.message;
      return saved.books;
    });
    return message;
  }

  /** Saved invoices and their payments; stock follows, with a warning when it runs low. Must be called from a click. */
  async updateInvoices(change: BooksChange): Promise<void> {
    const gstSeller = this.gstSeller();
    const before = this.loaded()?.items ?? [];
    let stockFailed = false;
    await this.save(async (folder) => {
      const saved = await saveInvoices(folder, gstSeller, change);
      stockFailed = saved.stockFailed;
      return { ...saved.books, ...(saved.items && { items: saved.items }) };
    });
    if (stockFailed) this.toasts.show('Invoice saved, but item stock could not be updated.', 'error');
    else this.warnLowStock(before);
  }

  private warnLowStock(before: readonly Item[]): void {
    const was = new Map(before.map((i) => [i.name.toLowerCase(), i.stock]));
    const lower = (this.loaded()?.items ?? []).filter((i) => i.stock !== null && i.stock < (was.get(i.name.toLowerCase()) ?? -Infinity));
    const list = (items: Item[]) => `${items.slice(0, 3).map((i) => `${i.name} (${i.stock} left)`).join(', ')}${items.length > 3 ? ` and ${items.length - 3} more` : ''}`;
    const warning = lower.filter((i) => stockState(i) === 'warning');
    const danger = lower.filter((i) => stockState(i) === 'out' || stockState(i) === 'danger');
    if (warning.length) this.toasts.show(`Low stock: ${list(warning)}.`, 'warning');
    if (danger.length) this.toasts.show(`Very low stock: ${list(danger)}. Restock soon.`, 'error', { duration: 10000 });
  }

  /** Business profiles, bank accounts or terms sets. Must be called from a click, like updateCustomers. */
  updateProfiles<K extends ProfileKind>(kind: K, change: ProfileChange<K>): Promise<void> {
    const slot = ({ seller: 'sellers', bank: 'banks', terms: 'terms' } as const)[kind];
    const apply = kind === 'seller' ? (current: ProfileOf[K][]) => change(adoptSignature(current as Seller[], loadDraft()) as ProfileOf[K][]) : change;
    return this.save(async (folder) => ({ [slot]: await saveProfiles(folder, kind, apply) }));
  }

  /** Must be called from a click, like updateCustomers. */
  updateExpenses(change: ExpenseChange): Promise<void> {
    return this.save(async (folder) => ({ expenses: await saveExpenses(folder, change) }));
  }

  /** Must be called from a click, like updateCustomers. */
  updateSuppliers(change: SupplierChange): Promise<void> {
    return this.save(async (folder) => ({ suppliers: await saveSuppliers(folder, change) }));
  }

  /** Also renames the supplier on their purchase bills. */
  editSupplier(supplier: Supplier, change: SupplierChange): Promise<void> {
    return this.save((folder) => saveSupplierEdit(folder, supplier, change));
  }

  /** Refused while they have bills or challans. */
  deleteSupplier(supplier: Supplier, change: SupplierChange): Promise<void> {
    return this.save(async (folder) => ({ suppliers: await deleteSupplier(folder, supplier, change) }));
  }

  /** Like updateSettings, for a choice just clicked that must not be lost: asks to write the folder first. */
  async chooseSettings(patch: Settings): Promise<void> {
    const folder = this.folder;
    const allowed = folder && this.connected() ? this.allowWriting(folder).catch(() => false) : null;
    await this.updateSettings(patch); // kept in this browser at once
    if (allowed && (await allowed)) await this.updateSettings({});
  }

  /**
   * Changes app-settings.json. Never asks for permission: without it the change waits for the next save that has it
   * (this browser remembers it meanwhile).
   */
  async updateSettings(patch: Settings): Promise<void> {
    const now = new Date().toISOString();
    try {
      localStorage.setItem(SETTINGS_SAVED_KEY, now);
    } catch {
      /* storage blocked */
    }
    this.waitingSettings = { ...this.waitingSettings, ...patch };
    const gstr1 = patch['gstr1'] as { bigTurnover?: boolean } | undefined;
    if (gstr1) this.loaded.update((data) => data && { ...data, bigTurnover: gstr1.bigTurnover === true });
    const folder = this.folder;
    if (!folder || !this.connected()) return;
    try {
      if ((await folder.queryPermission({ mode: 'readwrite' })) === 'granted') await this.writeSettings(folder);
    } catch (error) {
      console.warn(`Could not save ${SETTINGS_FILE}.`, error);
    }
  }

  /** True when the folder's settings were saved after anything changed in this browser, so they are the ones to use. */
  folderIsNewer(settings: Settings): boolean {
    if (settings === this.newerSettings) return true;
    let local: string | null = null;
    try {
      local = localStorage.getItem(SETTINGS_SAVED_KEY);
    } catch {
      /* storage blocked */
    }
    return !local || String(settings['savedAt'] ?? '') > local;
  }

  private keepSavedAt(savedAt: unknown): void {
    if (typeof savedAt !== 'string') return;
    try {
      localStorage.setItem(SETTINGS_SAVED_KEY, savedAt);
    } catch {
      /* storage blocked */
    }
  }

  private writeSettings(folder: FolderHandle): Promise<void> {
    const write = this.saving.then(async () => {
      const patch = this.waitingSettings;
      if (!patch || this.folder !== folder) return;
      const settings = await saveSettings(folder as unknown as WritableFolder, patch, new Date().toISOString());
      this.waitingSettings = null;
      try {
        localStorage.setItem(SETTINGS_SAVED_KEY, String(settings['savedAt']));
      } catch {
        /* storage blocked */
      }
      this.loaded.update((data) => (data && this.folder === folder ? { ...data, settings } : data));
    });
    this.saving = write.catch(() => undefined);
    return write;
  }

  /** For a restore, which writes whole files: nothing else saves meanwhile. Must be called from a click. */
  async rewrite<T>(work: (folder: FileSystemDirectoryHandle) => Promise<T>): Promise<T> {
    const folder = this.folder;
    if (!folder || !this.connected()) throw new Error('Connect your data folder first.');
    if (!(await this.allowWriting(folder))) throw new Error('There is no permission to write in your data folder.');
    const run = this.saving.then(() => work(folder));
    this.saving = run.catch(() => undefined);
    return run;
  }

  /** Reads the connected folder again, after its files were replaced. */
  async reload(): Promise<void> {
    const folder = this.folder;
    if (folder && this.connected()) this.loaded.set(await readFolder(folder, loadDraft().seller));
  }

  /** True when `other` is the data folder or lies inside it. */
  async holdsFolder(other: FileSystemDirectoryHandle): Promise<boolean> {
    const folder = this.folder;
    if (!folder) return false;
    return (await other.isSameEntry(folder)) || Boolean(await folder.resolve(other));
  }

  /** Everything a backup holds, read fresh from the folder. */
  async backupFiles(): Promise<FolderFiles> {
    const folder = this.folder;
    if (!folder || !this.connected()) throw new Error('Connect your data folder first.');
    const read = async (name: string) => {
      try {
        return await (await (await folder.getFileHandle(name)).getFile()).text();
      } catch (error) {
        if ((error as Error).name === 'NotFoundError') return null;
        throw error;
      }
    };
    const csv: FolderFiles['csv'] = [];
    for (const [index, file] of CSV_FILES.entries()) {
      const text = await read(`${file}.csv`);
      if (text !== null) csv.push({ name: `${file}.csv`, text });
      else if (index < 6) throw new Error(`The data folder is missing ${file}.csv, so no backup was made.`);
    }
    const images: FolderFiles['images'] = [];
    let pictures: (FileSystemDirectoryHandle & { values?: () => AsyncIterable<FileSystemHandle> }) | null = null;
    try {
      pictures = await folder.getDirectoryHandle('images');
    } catch {
      /* no pictures yet */
    }
    for await (const entry of pictures?.values?.() ?? []) {
      if (entry.kind === 'file') images.push({ name: entry.name, bytes: await (await (entry as FileSystemFileHandle).getFile()).arrayBuffer() });
    }
    return { csv, images, settings: parseSettings(await read(SETTINGS_FILE)) };
  }

  /** Is the active business one that charges GST? */
  private gstSeller(): boolean {
    const draft = loadDraft().seller;
    return taxModeOf(draft.name ? draft : this.loaded()?.sellers[0]) === 'gst';
  }

  private async save(write: (folder: WritableFolder) => Promise<Partial<DatabaseData>>): Promise<void> {
    const folder = this.folder;
    if (!folder || !this.connected()) throw new Error('Connect your data folder first.');
    if (!(await this.allowWriting(folder))) {
      throw new Error('Not saved: the browser was not allowed to change files in your data folder.');
    }
    const save = this.saving.then(async () => {
      const changed = await write(folder as unknown as WritableFolder);
      this.loaded.update((data) => (data && this.folder === folder ? { ...data, ...changed } : data));
    });
    this.saving = save.catch(() => undefined);
    await save;
    // now that writing is allowed, write any settings that were waiting
    if (this.waitingSettings) await this.writeSettings(folder).catch((error) => console.warn(`Could not save ${SETTINGS_FILE}.`, error));
  }

  private async allowWriting(folder: FolderHandle): Promise<boolean> {
    const ask = async () => (await folder.requestPermission({ mode: 'readwrite' })) === 'granted';
    try {
      return await ask();
    } catch (error) {
      if ((error as Error).name !== 'SecurityError') throw error;
      // The browser only shows its permission question right after a click, and that moment has passed
      // (choosing a file for import can take a while), so ask for one more click.
      const yes = await this.confirm.ask('Allow saving', 'Your browser needs your OK before changes can be saved in your data folder.', 'Continue', 'btn-primary');
      return yes && ask();
    }
  }

  /** A stored picture value as something an <img> can show: 'asset:…' is read from the images folder. */
  async picture(value: string | null): Promise<string> {
    if (!value) return '';
    if (!value.startsWith('asset:')) return value;
    const name = value.slice('asset:'.length);
    if (!this.folder || !/^[0-9a-f]{16}\.(png|jpe?g|webp|gif|svg)$/i.test(name)) return '';
    try {
      const images = await this.folder.getDirectoryHandle('images');
      const file = await (await images.getFileHandle(name)).getFile();
      const extension = name.split('.').pop()!.toLowerCase();
      const type = extension === 'svg' ? 'image/svg+xml' : extension === 'jpg' ? 'image/jpeg' : `image/${extension}`;
      return await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => resolve('');
        reader.readAsDataURL(new Blob([file], { type }));
      });
    } catch {
      return '';
    }
  }

  /** Returns a note when pictures were moved out of the CSV files of an older folder. */
  async cleanPictures(folder: FileSystemDirectoryHandle): Promise<string> {
    try {
      const { movePictures } = await import('./picture-cleanup');
      const moved = await movePictures(folder, this.gstSeller());
      if (!moved || moved.before <= moved.after) return '';
      return `Pictures in your saved invoices are now stored once, not in every invoice. invoices.csv and seller.csv went from ${megabytes(moved.before)} to ${megabytes(moved.after)}.`;
    } catch (error) {
      console.warn('Could not move the pictures out of the CSV files.', error);
      return '';
    }
  }

  /** A folder that cannot be read leaves the current connection as it was. */
  private async load(folder: FolderHandle, fromWelcome = false): Promise<boolean> {
    const before = this.state();
    this.state.set('connecting');
    try {
      let data = await readFolder(folder, loadDraft().seller);
      const moved = await this.cleanPictures(folder);
      if (moved) data = await readFolder(folder, loadDraft().seller);
      this.folder = folder;
      const fromFolder = !!data.settings && this.folderIsNewer(data.settings);
      this.newerSettings = fromFolder ? data.settings : null;
      if (fromFolder) this.keepSavedAt(data.settings!['savedAt']);
      this.loaded.set(data);
      this.name.set(folder.name);
      this.problem.set('');
      this.state.set('connected');
      this.opens.update((n) => n + 1);
      if (moved) this.toasts.show(moved, 'info');
      if (fromFolder) this.toasts.show('Your settings were read from the database folder.', 'info');
      // a new, empty folder: ask how to start
      const empty = [data.customers, data.items, data.invoices, data.sellers, data.banks, data.terms].every((list) => !list.length);
      if (empty && !fromWelcome) setTimeout(() => this.onboarding.open('start'), 450);
      return true;
    } catch (error) {
      this.problem.set((error as Error).message);
      this.state.set(before);
      return false;
    }
  }
}
