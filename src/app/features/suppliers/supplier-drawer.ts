import { Component, ElementRef, afterNextRender, inject, input, linkedSignal, output, signal, viewChild } from '@angular/core';
import { FormField, form, maxLength } from '@angular/forms/signals';
import { DatabaseService } from '../../core/database/database.service';
import { addSupplier, importSuppliers, replaceSupplier } from '../../core/database/supplier-changes';
import { Supplier, stateFromGstin } from '../../domain/purchases';
import { importProblems, makeSupplier, readSupplierImport, supplierTemplateCsv } from '../../domain/suppliers';
import { checkGstin, emailProblem, phoneProblem } from '../../domain/validation';
import { STATES } from '../../domain/values';
import { ContactField } from '../../shared/contact-field';
import { CsvImport } from '../../shared/csv-import';
import { downloadCsv } from '../../shared/download';
import { Toasts } from '../../shared/toasts';

type Field = 'name' | 'gstin' | 'phone' | 'email';

/** Adds a supplier, or edits the one given. */
@Component({
  selector: 'app-supplier-drawer',
  imports: [FormField, ContactField, CsvImport],
  templateUrl: './supplier-drawer.html',
  host: { '(document:keydown.escape)': 'closed.emit()' },
})
export class SupplierDrawer {
  readonly supplier = input<Supplier | null>(null);
  readonly closed = output<void>();
  readonly saved = output<string>();
  /** Suppliers were added from a CSV file. */
  readonly imported = output<void>();

  private readonly database = inject(DatabaseService);
  private readonly toasts = inject(Toasts);
  private readonly first = viewChild.required<ElementRef<HTMLInputElement>>('first');

  protected readonly states = STATES;
  private readonly model = linkedSignal(() => {
    const s = this.supplier();
    return { name: s?.name ?? '', gstin: s?.gstin ?? '', phone: s?.phone ?? '', email: s?.email ?? '', address: s?.address ?? '', state: s?.state ?? '' };
  });
  protected readonly fields = form(this.model, (path) => {
    maxLength(path.name, 200);
    maxLength(path.gstin, 15);
    maxLength(path.phone, 20);
    maxLength(path.email, 254);
    maxLength(path.address, 500);
  });

  protected readonly error = signal('');
  /** The box the message is about. */
  protected readonly wrong = signal<Field | null>(null);
  protected readonly busy = signal(false);

  constructor() {
    afterNextRender(() => this.first().nativeElement.focus());
  }

  protected gstinCheck() {
    return checkGstin(this.model().gstin);
  }

  /** The first two digits of a GSTIN are the state: fill it in while the box is empty. */
  protected onGstin(event: Event): void {
    const code = stateFromGstin((event.target as HTMLInputElement).value.toUpperCase());
    if (code && !this.model().state) this.model.update((m) => ({ ...m, state: code }));
  }

  protected template(): void {
    downloadCsv(supplierTemplateCsv(), 'suppliers-template.csv');
  }

  protected async importFile(file: File): Promise<void> {
    try {
      const { suppliers, examples } = readSupplierImport(await file.text());
      let added: Supplier[] = [];
      await this.database.updateSuppliers(importSuppliers(suppliers, (fresh) => (added = fresh)));
      this.imported.emit();
      const bad = importProblems(added);
      this.toasts.show(`${added.length} supplier(s) imported. ${suppliers.length - added.length} already in the list.`
          + (examples ? ' The example row was left out.' : '')
          + (bad.gstin ? ` ${bad.gstin} GSTIN(s) need checking.` : '')
          + (bad.phone ? ` ${bad.phone} phone number(s) look wrong.` : ''),
      bad.gstin || bad.phone ? 'warning' : 'success', { duration: 8000 });
    } catch (error) {
      this.toasts.show((error as Error).message || 'Could not read the CSV file.', 'error');
    }
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy()) return;
    this.error.set('');
    this.wrong.set(null);
    const original = this.supplier();
    const next = makeSupplier(this.model(), original);
    const formElement = event.target as HTMLFormElement;

    const fail = (field: Field, message: string) => {
      this.wrong.set(field);
      this.error.set(message);
      formElement.querySelector<HTMLElement>(`[data-field="${field}"]`)?.focus();
    };
    if (!next.name) return fail('name', 'Enter the supplier name.');
    if (next.gstin && checkGstin(next.gstin).status === 'error') return fail('gstin', 'This GSTIN is not valid. Check it, or leave it blank.');
    if (next.phone && phoneProblem(next.phone)) return fail('phone', phoneProblem(next.phone));
    if (next.email && emailProblem(next.email)) return fail('email', emailProblem(next.email));

    this.busy.set(true);
    try {
      if (original) await this.database.editSupplier(next, replaceSupplier(original, next));
      else await this.database.updateSuppliers(addSupplier(next));
      this.saved.emit(original ? `${next.name} was updated.` : `${next.name} was added to your suppliers.`);
    } catch (error) {
      this.error.set((error as Error).message || 'Could not save the supplier.');
    } finally {
      this.busy.set(false);
    }
  }
}
