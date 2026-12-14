import { signal } from '@angular/core';

/** Set while the sample folder is connected (the same key as the original app): no reminders for made-up data. */
const SAMPLE_MODE_KEY = 'invoicegen_sample_mode_v1';

function storedSample(): boolean {
  try {
    return localStorage.getItem(SAMPLE_MODE_KEY) === '1';
  } catch {
    return false;
  }
}

const sample = signal(storedSample());
export const sampleMode = sample.asReadonly();

export function setSampleMode(on: boolean): void {
  try {
    if (on) localStorage.setItem(SAMPLE_MODE_KEY, '1');
    else localStorage.removeItem(SAMPLE_MODE_KEY);
  } catch {
    /* storage blocked */
  }
  sample.set(on);
}
