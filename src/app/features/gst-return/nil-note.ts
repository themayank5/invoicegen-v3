import { Component, computed, inject, input } from '@angular/core';
import { isoDate } from '../../domain/format';
import { ReturnSource } from './return-source';

/** A period with nothing in it still needs a "nil return", once it has ended. */
@Component({
  selector: 'app-nil-note',
  host: { style: 'display: contents' },
  template: `
    @if (ended()) {
      <div class="gstr1-status is-warning gstr-nil-note"><b>If you had no sales in {{ source.data().period.label }}, a nil {{ form() }} must still be filed.</b> The law needs the return even when there is no business (due {{ due() }}). On the GST portal, create the summary and file it with no entries. Nothing needs to be entered here. Dates can change by notification, so check the portal.</div>
    }
  `,
})
export class NilNote {
  protected readonly source = inject(ReturnSource);
  readonly form = input.required<'GSTR-1' | 'GSTR-3B'>();
  protected readonly ended = computed(() => this.source.data().period.to <= isoDate());
  protected readonly due = computed(() => (this.form() === 'GSTR-1'
    ? (this.source.settings().frequency === 'quarterly' ? 'the 13th of the month after the quarter' : 'the 11th of the next month')
    : 'its due date: the 20th of the next month for most sellers, the 22nd or 24th for quarterly filers'));
}
