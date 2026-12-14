import { Injectable, signal } from '@angular/core';

/** A page whose title follows what is on it (invoice, quotation or bill) says so here. */
@Injectable({ providedIn: 'root' })
export class PageHeading {
  readonly override = signal<{ heading: string; intro: string } | null>(null);
}
