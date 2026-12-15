/**
 * Copyright since 2025 Mifos Initiative
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */

import {
  AfterViewInit,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  DestroyRef,
  ElementRef,
  Input,
  OnChanges,
  ViewChild,
  inject
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpErrorResponse } from '@angular/common/http';
import { MatIcon } from '@angular/material/icon';
import { MatProgressSpinner } from '@angular/material/progress-spinner';
import { TranslateService } from '@ngx-translate/core';
import { Subject, switchMap, catchError, of, map } from 'rxjs';
import { Chart, registerables } from 'chart.js';
import { STANDALONE_SHARED_IMPORTS } from 'app/standalone-shared.module';
import { PortfolioDashboardService } from './portfolio-dashboard.service';
import { ALL_PRODUCTS, PortfolioDashboard, compactAmount, percentOf } from './portfolio-dashboard.model';

Chart.register(...registerables);

type LoadError = 'forbidden' | 'missing' | 'failed';

/** Portfolio health on live loan data: AUM, disbursement, risk and DPD buckets. */
@Component({
  selector: 'mifosx-portfolio-dashboard',
  standalone: true,
  imports: [
    ...STANDALONE_SHARED_IMPORTS,
    MatIcon,
    MatProgressSpinner
  ],
  templateUrl: './portfolio-dashboard.component.html',
  styleUrls: ['./portfolio-dashboard.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class PortfolioDashboardComponent implements OnChanges, AfterViewInit {
  private readonly service = inject(PortfolioDashboardService);
  private readonly translate = inject(TranslateService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly reload = new Subject<void>();

  @Input() offices: any[] = [];
  @Input() products: any[] = [];

  @ViewChild('trendCanvas') trendCanvas?: ElementRef<HTMLCanvasElement>;
  private chart?: { destroy(): void };

  readonly allProducts = ALL_PRODUCTS;
  officeId: number | null = null;
  productId: number = ALL_PRODUCTS;

  loading = false;
  error: LoadError | null = null;
  data: PortfolioDashboard | null = null;

  constructor() {
    this.reload
      .pipe(
        switchMap(() => {
          this.loading = true;
          this.error = null;
          this.cdr.markForCheck();
          return this.service.load(this.officeId as number, this.productId).pipe(
            map((data) => ({ data, error: null as LoadError | null })),
            catchError((error) => of({ data: null, error: this.errorKind(error) }))
          );
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(({ data, error }) => {
        this.loading = false;
        this.data = data;
        this.error = error;
        this.cdr.markForCheck();
        this.renderChart();
      });
    this.destroyRef.onDestroy(() => this.chart?.destroy());
  }

  ngOnChanges(): void {
    if (this.officeId === null && this.offices?.length) {
      this.officeId = this.defaultOffice()?.id ?? null;
      this.refresh();
    }
  }

  ngAfterViewInit(): void {
    this.renderChart();
  }

  refresh(): void {
    if (this.officeId !== null) this.reload.next();
  }

  onOfficeChange(officeId: number): void {
    this.officeId = officeId;
    this.refresh();
  }

  onProductChange(productId: number): void {
    this.productId = productId;
    this.refresh();
  }

  get currency(): string | null {
    return this.data?.summary.currencyCode ?? null;
  }

  compact(value: number): string {
    return compactAmount(value, this.currency);
  }

  loansKey(count: number): string {
    return count === 1 ? 'portfolioDashboard.loanCountOne' : 'portfolioDashboard.loansCount';
  }

  pct(part: number, whole: number): number {
    return percentOf(part, whole);
  }

  /** PAR rows: principal outstanding of active loans past each DPD threshold, as a share of AUM. */
  get parRows(): { key: string; amount: number; percent: number }[] {
    const s = this.data?.summary;
    if (!s) return [];
    return [
      { key: 'portfolioDashboard.par1', amount: s.par0 },
      { key: 'portfolioDashboard.par30', amount: s.par30 },
      { key: 'portfolioDashboard.par60', amount: s.par60 },
      { key: 'portfolioDashboard.par90', amount: s.par90 }
    ].map((row) => ({ ...row, percent: percentOf(row.amount, s.aum) }));
  }

  get bucketLoanTotal(): number {
    return (this.data?.buckets ?? []).reduce((sum, bucket) => sum + bucket.loans, 0);
  }

  /** Head office (shortest hierarchy) is the default, so the first view covers the whole portfolio. */
  private defaultOffice(): any {
    return [...this.offices].sort((a, b) => (a.hierarchy ?? '').length - (b.hierarchy ?? '').length)[0];
  }

  private errorKind(error: unknown): LoadError {
    const status = error instanceof HttpErrorResponse ? error.status : 0;
    if (status === 401 || status === 403) return 'forbidden';
    if (status === 404) return 'missing';
    return 'failed';
  }

  private renderChart(): void {
    const canvas = this.trendCanvas?.nativeElement;
    const monthly = this.data?.monthly;
    if (!canvas || !monthly) return;
    const labels = monthly.map(({ month }) =>
      new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-IN', {
        month: 'short',
        year: '2-digit',
        timeZone: 'UTC'
      })
    );
    const amounts = monthly.map(({ amount }) => amount);
    const loans = monthly.map(({ loans: count }) => count);
    const amountLabel = this.translate.instant('portfolioDashboard.disbursedAmount');
    const loansLabel = this.translate.instant('portfolioDashboard.loans');
    this.chart?.destroy();
    this.chart = new Chart(canvas, {
      type: 'bar',
      data: {
        labels,
        datasets: [
          { label: amountLabel, data: amounts, backgroundColor: '#1074b9', yAxisID: 'amount' },
          {
            label: loansLabel,
            data: loans,
            type: 'line',
            borderColor: '#f57c00',
            backgroundColor: '#f57c00',
            yAxisID: 'loans',
            tension: 0.3
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        scales: {
          amount: {
            position: 'left',
            beginAtZero: true,
            ticks: { callback: (value: string | number) => this.compact(Number(value)) }
          },
          loans: { position: 'right', beginAtZero: true, grid: { drawOnChartArea: false }, ticks: { precision: 0 } }
        },
        plugins: {
          tooltip: {
            callbacks: {
              label: (item: { dataset: { label?: string; yAxisID?: string }; raw: unknown }) =>
                item.dataset.yAxisID === 'amount'
                  ? `${item.dataset.label}: ${this.compact(Number(item.raw))}`
                  : `${item.dataset.label}: ${item.raw}`
            }
          }
        }
      }
    });
  }
}
