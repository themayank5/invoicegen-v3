import { Component, Injectable, inject, signal } from '@angular/core';

export interface Toast {
  id: number;
  text: string;
  type: 'success' | 'error' | 'info' | 'warning';
  action?: { label: string; run: () => void };
  duration: number;
  /** A later message with the same key takes this one's place. */
  key?: string;
}

const MAX = 4;

@Injectable({ providedIn: 'root' })
export class Toasts {
  private readonly list = signal<Toast[]>([]);
  private readonly timers = new Map<number, ReturnType<typeof setTimeout>>();
  private next = 0;
  readonly all = this.list.asReadonly();

  show(text: string, type: Toast['type'] = 'info', options: { action?: Toast['action']; duration?: number; key?: string } = {}): void {
    const old = options.key ? this.list().find((t) => t.key === options.key) : undefined;
    const toast: Toast = { id: old?.id ?? ++this.next, text, type, action: options.action, duration: options.duration ?? (options.action ? 9000 : 5000), key: options.key };
    this.list.update((all) => (old ? all.map((t) => (t === old ? toast : t)) : [...all, toast].slice(-MAX)));
    this.start(toast);
  }

  /** Takes away the message with this key, such as "Preparing…" when that step is over. */
  clear(key: string): void {
    const toast = this.list().find((t) => t.key === key);
    if (toast) this.dismiss(toast);
  }

  start(toast: Toast): void {
    this.pause(toast);
    this.timers.set(toast.id, setTimeout(() => this.dismiss(toast), toast.duration));
  }

  pause(toast: Toast): void {
    clearTimeout(this.timers.get(toast.id));
  }

  dismiss(toast: Toast): void {
    this.pause(toast);
    this.timers.delete(toast.id);
    this.list.update((all) => all.filter((t) => t.id !== toast.id));
  }
}

@Component({
  selector: 'app-toasts',
  template: `
    <div class="toast-layer no-print" role="status" aria-live="polite">
      @for (toast of toasts.all(); track toast.id) {
        <div class="app-toast" [attr.data-type]="toast.type" (mouseenter)="toasts.pause(toast)" (mouseleave)="toasts.start(toast)">
          <span class="app-toast-text">{{ toast.text }}</span>
          @if (toast.action; as action) {
            <button type="button" class="app-toast-action" (click)="toasts.dismiss(toast); action.run()">{{ action.label }}</button>
          }
          <button type="button" class="app-toast-close" aria-label="Close" (click)="toasts.dismiss(toast)">
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/></svg>
          </button>
        </div>
      }
    </div>
  `,
})
export class ToastLayer {
  protected readonly toasts = inject(Toasts);
}
