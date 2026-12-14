import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Fill } from '../shared/fill';
import { INFO } from '../site-info';

@Component({ selector: 'app-refund', imports: [RouterLink, Fill], templateUrl: './refund.html' })
export class Refund {
  protected readonly info = INFO;
}
