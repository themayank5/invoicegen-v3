import { Component, Injectable, inject, signal } from '@angular/core';

export interface Question {
  title: string;
  message: string;
  confirmLabel: string;
  button: string;
}

@Injectable({ providedIn: 'root' })
export class Confirm {
  private answer: ((yes: boolean) => void) | null = null;
  private readonly open = signal<Question | null>(null);
  readonly question = this.open.asReadonly();

  ask(title: string, message: string, confirmLabel = 'Delete', button = 'btn-danger'): Promise<boolean> {
    this.close(false);
    this.open.set({ title, message, confirmLabel, button });
    return new Promise((resolve) => (this.answer = resolve));
  }

  close(yes: boolean): void {
    this.open.set(null);
    this.answer?.(yes);
    this.answer = null;
  }
}

@Component({
  selector: 'app-confirm-dialog',
  host: { '(document:keydown.escape)': 'confirm.close(false)' },
  template: `
    @if (confirm.question(); as q) {
      <div class="modal-backdrop fade show"></div>
      <div id="actionConfirmModal" class="modal fade show d-block no-print" tabindex="-1" role="alertdialog" aria-modal="true" aria-labelledby="confirmTitle" aria-describedby="confirmMessage">
        <div class="modal-dialog modal-dialog-centered">
          <div class="modal-content">
            <div class="modal-header">
              <h5 class="modal-title" id="confirmTitle">{{ q.title }}</h5>
              <button type="button" class="btn-close" aria-label="Close" (click)="confirm.close(false)"></button>
            </div>
            <div class="modal-body" id="confirmMessage">{{ q.message }}</div>
            <div class="modal-footer">
              <button type="button" class="btn btn-outline-secondary" (click)="confirm.close(false)">Cancel</button>
              <button type="button" class="btn" [class]="q.button" (click)="confirm.close(true)">{{ q.confirmLabel }}</button>
            </div>
          </div>
        </div>
      </div>
    }
  `,
})
export class ConfirmDialog {
  protected readonly confirm = inject(Confirm);
}
