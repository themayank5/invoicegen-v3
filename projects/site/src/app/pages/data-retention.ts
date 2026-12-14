import { Component } from '@angular/core';
import { Fill } from '../shared/fill';
import { INFO } from '../site-info';

@Component({ selector: 'app-data-retention', imports: [Fill], templateUrl: './data-retention.html' })
export class DataRetention {
  protected readonly info = INFO;
}
