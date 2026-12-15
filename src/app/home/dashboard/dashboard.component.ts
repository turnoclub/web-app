/**
 * Copyright since 2025 Mifos Initiative
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */

/** Angular Imports */
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { PortfolioDashboardComponent } from './portfolio-dashboard/portfolio-dashboard.component';

/**
 * Dashboard component: the Turno portfolio view on live loan data.
 */
@Component({
  selector: 'mifosx-dashboard',
  standalone: true,
  templateUrl: './dashboard.component.html',
  styleUrls: ['./dashboard.component.scss'],
  imports: [PortfolioDashboardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class DashboardComponent {
  private route = inject(ActivatedRoute);
  private destroyRef = inject(DestroyRef);

  /** Office options from resolver */
  offices: any[] = [];
  /** Product options */
  products: any[] = [];

  constructor() {
    this.route.data
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((data: { offices: any[]; products?: any[] }) => {
        this.offices = data.offices || [];
        this.products = data.products || [];
      });
  }
}
