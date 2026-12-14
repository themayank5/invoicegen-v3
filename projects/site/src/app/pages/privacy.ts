import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Fill } from '../shared/fill';
import { INFO } from '../site-info';

@Component({ selector: 'app-privacy', imports: [RouterLink, Fill], templateUrl: './privacy.html' })
export class Privacy {
  protected readonly info = INFO;
}
