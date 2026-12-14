import { Component, computed, input } from '@angular/core';
import { INFO, STATUS } from './return-tabs';

/** What a return is, who files it and what InvoiceGen does about it. */
@Component({
  selector: 'app-gstr-card',
  host: { style: 'display: contents' },
  template: `
    @let t = info();
    <div class="rp-card gstr-more-card"><div class="rp-card-head"><strong>{{ t.name }}</strong><span class="dash-chip" [style.background]="status()[1]" [style.color]="status()[2]">{{ status()[0] }}</span></div>
      <div class="gstr-more-row"><div class="gstr-more-label">What it is</div><div>{{ t.what }}</div></div>
      <div class="gstr-more-row"><div class="gstr-more-label">Who files it</div><div>{{ t.who }}</div></div>
      <div class="gstr-more-row"><div class="gstr-more-label">What InvoiceGen will do</div><div>{{ t.will }}</div></div>
      @if (t.note) {<div class="form-text mt-2">{{ t.note }}</div>} @else if (t.status !== 'built') {<div class="form-text mt-2">This tab is not built yet. Nothing here to fill in.</div>}
    </div>
  `,
})
export class GstrCard {
  readonly form = input.required<string>();
  protected readonly info = computed(() => INFO[this.form()]);
  protected readonly status = computed(() => STATUS[this.info().status]);
}
