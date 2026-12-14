import { Injectable, computed, inject, signal } from '@angular/core';
import { DatabaseService } from '../../core/database/database.service';
import { DraftStore } from '../../core/draft.service';
import { returnGstin, returnPeriod } from '../../core/return-view';
import { periodList, returnData } from '../../domain/gstr1';
import type { Codes } from '../../domain/hsn';

/** The periods and the figures of the chosen one, the same for GSTR-1 and GSTR-3B. */
@Injectable()
export class ReturnSource {
  private readonly database = inject(DatabaseService);
  private readonly store = inject(DraftStore);
  /** The official HSN/SAC list is large: codes are checked once it has arrived. */
  private readonly codes = signal<Codes | null>(null);
  private readonly invoices = computed(() => this.database.data()?.invoices ?? []);

  readonly settings = this.store.gstr1;
  readonly periods = computed(() => periodList(this.invoices(), this.settings()));
  readonly data = computed(() => {
    const periods = this.periods();
    // by default the period just finished (that is the one being filed)
    const period = periods.find((p) => p.id === returnPeriod()) ?? periods[1] ?? periods[0];
    return returnData(this.invoices(), period, this.settings(), this.codes(), returnGstin());
  });

  constructor() {
    void import('../../domain/hsn').then((m) => m.loadCodes()).then((codes) => this.codes.set(codes)).catch(() => undefined);
  }
}
