import { Directive, input } from '@angular/core';

/**
 * The smallest (0) and largest number a box accepts, for the browser's own check. Written this way because
 * [formField] does not allow min and max in the template.
 */
@Directive({ selector: 'input[appRange]', host: { '[attr.min]': '0', '[attr.max]': 'appRange() || null' } })
export class NumberRange {
  /** The largest value, or '' for none. */
  readonly appRange = input<string>('');
}
