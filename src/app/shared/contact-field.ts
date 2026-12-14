import { DestroyRef, Directive, ElementRef, inject, input } from '@angular/core';
import { emailProblem, phoneProblem } from '../domain/validation';

/** Only digits, spaces, - ( ) and one + at the start: anything else typed or pasted is dropped at once. */
export const cleanPhone = (value: string): string =>
  value.replace(/[^\d\s()+-]/g, '').replace(/(?!^)\+/g, '').replace(/^\s+/, '').replace(/\s{2,}/g, ' ');

/**
 * A phone or email box, checked the way the original checks them: a bad value is marked when the box is left,
 * and the mark goes as soon as it is put right. Under a labelled drawer field the reason is written out.
 */
@Directive({ selector: 'input[appContact]' })
export class ContactField {
  readonly appContact = input.required<'phone' | 'email'>();

  private readonly box = inject<ElementRef<HTMLInputElement>>(ElementRef).nativeElement;

  constructor() {
    // capture: the typed text is cleaned before the form reads it
    const onInput = () => this.typed();
    const onLeave = () => this.mark(this.problem());
    this.box.addEventListener('input', onInput, true);
    this.box.addEventListener('focusout', onLeave);
    inject(DestroyRef).onDestroy(() => {
      this.box.removeEventListener('input', onInput, true);
      this.box.removeEventListener('focusout', onLeave);
    });
  }

  private typed(): void {
    if (this.appContact() === 'phone') {
      const before = this.box.value;
      const clean = cleanPhone(before);
      if (clean !== before) {
        const caret = this.box.selectionStart ?? clean.length;
        const removed = before.slice(0, caret).length - cleanPhone(before.slice(0, caret)).length;
        this.box.value = clean;
        this.box.setSelectionRange(caret - removed, caret - removed);
      }
    }
    if (this.box.classList.contains('is-invalid') && !this.problem()) this.mark('');
  }

  private problem(): string {
    return (this.appContact() === 'email' ? emailProblem : phoneProblem)(this.box.value);
  }

  private mark(problem: string): void {
    this.box.classList.toggle('is-invalid', !!problem);
    const roomy = !!this.box.closest('label.customer-drawer-field');
    let note = this.box.nextElementSibling?.classList.contains('contact-feedback') ? this.box.nextElementSibling : null;
    if (problem && roomy) {
      if (!note) {
        note = document.createElement('div');
        note.className = 'contact-feedback';
        note.setAttribute('role', 'alert');
        this.box.after(note);
      }
      note.textContent = problem;
    } else {
      note?.remove();
    }
    if (!roomy) this.box.title = problem;
  }
}
