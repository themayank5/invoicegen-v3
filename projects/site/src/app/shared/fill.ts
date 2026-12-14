import { Component, computed, input } from '@angular/core';

/** Shows a business detail; the parts still in [square brackets] are highlighted so none is missed. */
@Component({
  selector: 'app-fill',
  template: `@for (part of parts(); track $index) {@if (part.todo) {<mark class="fill">{{ part.text }}</mark>} @else {{{ part.text }}}}`,
})
export class Fill {
  readonly v = input.required<string>();
  protected readonly parts = computed(() =>
    this.v().split(/(\[[^\]]*\])/).filter(Boolean).map((text) => ({ text, todo: text.startsWith('[') })),
  );
}
