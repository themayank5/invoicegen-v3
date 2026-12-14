import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Fill } from '../shared/fill';
import { INFO } from '../site-info';

@Component({ selector: 'app-about', imports: [RouterLink, Fill], templateUrl: './about.html' })
export class About {
  protected readonly info = INFO;
}
