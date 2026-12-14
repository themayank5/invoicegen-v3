import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Fill } from '../shared/fill';
import { INFO } from '../site-info';

@Component({ selector: 'app-terms', imports: [RouterLink, Fill], templateUrl: './terms.html' })
export class Terms {
  protected readonly info = INFO;
}
