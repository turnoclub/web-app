/**
 * Copyright since 2025 Mifos Initiative
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */

import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, forkJoin, map } from 'rxjs';
import { PORTFOLIO_REPORTS, PortfolioDashboard, toBuckets, toMonthly, toSummary } from './portfolio-dashboard.model';

/** Reads the Turno portfolio reports. Errors propagate; nothing is ever filled in with sample data. */
@Injectable({ providedIn: 'root' })
export class PortfolioDashboardService {
  private readonly http = inject(HttpClient);

  load(officeId: number, productId: number): Observable<PortfolioDashboard> {
    const params = new HttpParams()
      .set('R_officeId', String(officeId))
      .set('R_currencyId', '-1')
      .set('R_loanProductId', String(productId))
      .set('genericResultSet', 'false');
    const run = (name: string) => this.http.get<unknown>(`/runreports/${encodeURIComponent(name)}`, { params });
    return forkJoin({
      summary: run(PORTFOLIO_REPORTS.summary),
      buckets: run(PORTFOLIO_REPORTS.buckets),
      monthly: run(PORTFOLIO_REPORTS.monthly)
    }).pipe(
      map((rows) => {
        const summary = toSummary(rows.summary);
        return { summary, buckets: toBuckets(rows.buckets), monthly: toMonthly(rows.monthly, summary.asOfDate) };
      })
    );
  }
}
