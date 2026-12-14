import { Component, ElementRef, afterNextRender, inject, input, linkedSignal, output, signal, viewChild } from '@angular/core';
import { FormField, applyEach, form, maxLength, required } from '@angular/forms/signals';
import { addCustomer, replaceCustomer } from '../../core/database/customer-changes';
import { DatabaseService } from '../../core/database/database.service';
import { Confirm } from '../../shared/confirm';
import { Toasts } from '../../shared/toasts';
import { Contact, Customer, ShipAddress, normalizeContacts, normalizeShipAddresses } from '../../domain/customers';
import { checkGstin, emailProblem, phoneProblem } from '../../domain/validation';
import { ContactField } from '../../shared/contact-field';
import { CsvImport } from '../../shared/csv-import';
import { GstinStatus } from '../../shared/gstin';

const MAX_ENTRIES = 10;

const toForm = (c: Customer | null) => ({
  name: c?.name ?? '',
  gstin: c?.gstin ?? '',
  phone: c?.phone ?? '',
  email: c?.email ?? '',
  billing: c?.billing ?? '',
  shipping: '',
  priceList: c?.priceList ?? ('retail' as string),
  contacts: (c?.contacts ?? []).map((x) => ({ ...x })) as Contact[],
  addresses: (c?.shippingAddresses ?? []).map((x) => ({ ...x })) as ShipAddress[],
});

/** The boxes in the order the original checks them. */
const CHECKS = [
  ['Phone', phoneProblem], ['Email', emailProblem],
  ['Other contact phone', phoneProblem], ['Other contact email', emailProblem],
  ['Shipping address phone', phoneProblem], ['Shipping address email', emailProblem],
] as const;

/** Adds a customer, or edits the one given. */
@Component({
  selector: 'app-customer-drawer',
  imports: [FormField, ContactField, GstinStatus, CsvImport],
  templateUrl: './customer-drawer.html',
  host: { '(document:keydown.escape)': 'closed.emit()' },
})
export class CustomerDrawer {
  readonly customer = input<Customer | null>(null);
  readonly closed = output<void>();
  readonly saved = output<string>();
  /** CSV import, offered while adding. */
  readonly template = output<void>();
  readonly importFile = output<File>();

  private readonly database = inject(DatabaseService);
  private readonly confirm = inject(Confirm);
  private readonly toasts = inject(Toasts);
  private readonly first = viewChild.required<ElementRef<HTMLInputElement>>('first');

  private readonly model = linkedSignal(() => toForm(this.customer()));
  protected readonly fields = form(this.model, (path) => {
    required(path.name);
    required(path.billing);
    maxLength(path.name, 200);
    maxLength(path.gstin, 30);
    maxLength(path.phone, 50);
    maxLength(path.email, 254);
    maxLength(path.billing, 500);
    maxLength(path.shipping, 500);
    applyEach(path.contacts, (contact) => {
      maxLength(contact.name, 80);
      maxLength(contact.role, 40);
      maxLength(contact.phone, 50);
      maxLength(contact.email, 254);
    });
    applyEach(path.addresses, (address) => {
      maxLength(address.label, 60);
      maxLength(address.address, 500);
      maxLength(address.phone, 50);
      maxLength(address.email, 254);
    });
  });

  protected readonly busy = signal(false);
  protected readonly error = signal('');

  constructor() {
    afterNextRender(() => this.first().nativeElement.focus());
  }

  protected gstin(): string {
    return this.model().gstin;
  }

  protected gstinCheck() {
    return checkGstin(this.gstin());
  }

  /** As in the original: a new customer's problems pop up, an edited one's show inside the drawer. */
  private report(message: string): void {
    if (this.customer()) this.error.set(message);
    else this.toasts.show(message, 'error');
  }

  protected addContact(): void {
    this.model.update((m) => (m.contacts.length >= MAX_ENTRIES ? m : { ...m, contacts: [...m.contacts, { name: '', role: '', phone: '', email: '' }] }));
  }

  protected removeContact(index: number): void {
    this.model.update((m) => ({ ...m, contacts: m.contacts.filter((_, i) => i !== index) }));
  }

  protected addAddress(): void {
    this.model.update((m) => (m.addresses.length >= MAX_ENTRIES ? m : { ...m, addresses: [...m.addresses, { label: '', address: '', phone: '', email: '' }] }));
  }

  protected removeAddress(index: number): void {
    this.model.update((m) => ({ ...m, addresses: m.addresses.filter((_, i) => i !== index) }));
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    this.error.set('');
    if (this.busy()) return;
    const box = event.target as HTMLFormElement;
    const value = this.model();

    // the browser's own check first: an empty required box says "Please fill out this field"
    if (!box.reportValidity()) return;
    if (value.addresses.some((x) => !x.address.trim() && (x.label.trim() || x.phone.trim() || x.email.trim()))) {
      this.report('Each shipping address row needs the full address. Fill it in or remove the row.');
      return;
    }
    if (!value.name.trim() || !value.billing.trim()) {
      this.report('Customer name and address are required.');
      return;
    }
    for (const [label, check] of CHECKS) {
      for (const input of box.querySelectorAll<HTMLInputElement>(`[data-check="${label}"]`)) {
        const problem = check(input.value);
        if (!problem) continue;
        input.dispatchEvent(new Event('focusout')); // marks it
        input.focus();
        this.report(`${label}: ${problem}`);
        return;
      }
    }
    const checked = checkGstin(value.gstin);
    if (checked.status === 'error') {
      this.report(`GSTIN: ${checked.message}`);
      return;
    }

    const gstin = value.gstin.trim().toUpperCase();
    const original = this.customer();
    if (checked.status === 'warn') {
      const question = original ? 'Save the changes anyway?' : `Save “${value.name.trim()}” anyway?`;
      if (!(await this.confirm.ask('This GSTIN may be mistyped', `${checked.message} ${question}`, 'Save anyway'))) return;
    }
    const next: Customer = {
      name: value.name.trim(),
      billing: value.billing.trim(),
      phone: value.phone.trim(),
      email: value.email.trim(),
      gstin,
      active: original?.active ?? true,
      priceList: value.priceList === 'wholesale' ? 'wholesale' : 'retail',
      contacts: normalizeContacts(value.contacts),
      shippingAddresses: normalizeShipAddresses(
        original ? value.addresses : [{ label: 'Shipping address', address: value.shipping }]),
    };

    this.busy.set(true);
    try {
      await this.database.updateCustomers(original ? replaceCustomer(original, next) : addCustomer(next));
      this.saved.emit(original ? 'Customer details updated in customers.csv.' : 'Customer saved to customers.csv.');
    } catch (error) {
      this.report((error as Error).message);
    } finally {
      this.busy.set(false);
    }
  }
}
