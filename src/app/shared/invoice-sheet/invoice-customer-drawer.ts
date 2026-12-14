import { Component, DestroyRef, ElementRef, OnInit, afterNextRender, inject, input, output, signal, viewChild } from '@angular/core';
import { Customer } from '../../domain/customers';
import { savedShipping } from '../../domain/editor';
import { checkGstin, emailProblem, phoneProblem } from '../../domain/validation';
import { Confirm } from '../confirm';
import { ContactField } from '../contact-field';
import { GstinStatus } from '../gstin';

type Loose = Record<string, any>;

const CHECKS = [
  ['phone', 'Billing phone', phoneProblem], ['email', 'Billing email', emailProblem],
  ['shippingPhone', 'Shipping phone', phoneProblem], ['shippingEmail', 'Shipping email', emailProblem],
] as const;

/** The customer as written on one invoice. The customer list is never changed from here. */
@Component({
  selector: 'app-invoice-customer-drawer',
  imports: [ContactField, GstinStatus],
  templateUrl: './invoice-customer-drawer.html',
  host: { style: 'display: contents', '(document:keydown.escape)': 'closed.emit()' },
})
export class InvoiceCustomerDrawer implements OnInit {
  readonly mode = input.required<'add' | 'edit'>();
  /** The customer on the invoice now. */
  readonly customer = input.required<Loose>();
  readonly customers = input.required<readonly Customer[]>();
  /** Opened from "Ship to: another address". */
  readonly otherAddress = input(false);
  readonly closed = output<void>();
  readonly saved = output<Loose>();

  private readonly confirm = inject(Confirm);
  private readonly form = viewChild.required<ElementRef<HTMLFormElement>>('form');

  protected start: Loose = {};
  protected readonly shipSame = signal(true);
  protected readonly gstin = signal('');
  protected readonly check = () => checkGstin(this.gstin());
  protected readonly error = signal('');

  constructor() {
    const trigger = document.activeElement as HTMLElement | null;
    inject(DestroyRef).onDestroy(() => {
      if (trigger?.isConnected) requestAnimationFrame(() => trigger.focus());
    });
    afterNextRender(() => requestAnimationFrame(() => this.box(this.otherAddress() ? 'shipping' : 'name')?.focus()));
  }

  ngOnInit(): void {
    const c: Loose = this.mode() === 'add' ? { shipSame: true } : this.customer();
    // with no shipping details on the invoice yet, the customer's saved shipping address is offered
    const saved = savedShipping(this.customers(), c);
    this.start = {
      ...c,
      shipping: c['shipping'] || saved?.address || '',
      shippingPhone: (c['shipping'] ? c['shippingPhone'] : saved?.phone || c['shippingPhone']) || '',
      shippingEmail: (c['shipping'] ? c['shippingEmail'] : saved?.email || c['shippingEmail']) || '',
    };
    this.shipSame.set(!this.otherAddress() && c['shipSame'] !== false);
    this.gstin.set(String(c['gstin'] || ''));
  }

  private box(name: string): HTMLInputElement | undefined {
    return (this.form().nativeElement.elements.namedItem(name) as HTMLInputElement) ?? undefined;
  }

  /** Unticked: an empty shipping address is filled from the saved one; typed text is never replaced. */
  protected same(on: boolean): void {
    this.shipSame.set(on);
    if (on || this.box('shipping')?.value.trim()) return;
    const saved = savedShipping(this.customers(), {
      name: this.box('name')?.value, gstin: this.box('gstin')?.value, shippingAddresses: this.customer()['shippingAddresses'],
    });
    if (!saved) return;
    this.box('shipping')!.value = saved.address || '';
    for (const [name, value] of [['shippingPhone', saved.phone], ['shippingEmail', saved.email]] as const) {
      const box = this.box(name)!;
      if (!box.value.trim()) box.value = value || '';
    }
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    this.error.set('');
    const form = this.form().nativeElement;
    if (!form.reportValidity()) return;
    for (const [name, label, check] of CHECKS) {
      const box = this.box(name)!;
      if (box.closest('[hidden]')) continue;
      const problem = check(box.value);
      if (!problem) continue;
      box.dispatchEvent(new Event('focusout')); // marks it
      box.focus();
      return this.error.set(`${label}: ${problem}`);
    }
    const value = (name: string) => this.box(name)!.value.trim();
    const checked = checkGstin(value('gstin'));
    if (checked.status === 'error') return this.error.set(`GSTIN: ${checked.message}`);
    if (checked.status === 'warn'
      && !(await this.confirm.ask('This GSTIN may be mistyped', `${checked.message} Use it on this invoice anyway?`, 'Use anyway'))) return;
    this.saved.emit({
      name: value('name'), gstin: value('gstin').toUpperCase(), phone: value('phone'), email: value('email'), billing: value('billing'),
      shipSame: this.shipSame(), shipping: value('shipping'), shippingPhone: value('shippingPhone'), shippingEmail: value('shippingEmail'),
    });
  }
}
