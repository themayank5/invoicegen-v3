import { Injectable, signal } from '@angular/core';

export type OnboardStep = 'start' | 'sample' | 'folder' | 'business' | 'payment' | 'done';

/** Whether the welcome window is open, and where in it. */
@Injectable({ providedIn: 'root' })
export class Onboarding {
  readonly step = signal<OnboardStep | null>(null);
  /** The setup started without a data folder, so making one is its first step. */
  readonly folderStep = signal(false);
  /** "Data folder ready: …", shown on the step after it was made. */
  readonly folderNote = signal('');
  /** Closed without a data folder: it stays closed, and the Welcome bar opens it again. */
  readonly dismissed = signal(false);

  open(step: OnboardStep = 'start'): void {
    this.folderStep.set(false);
    this.folderNote.set('');
    this.step.set(step);
  }
}
