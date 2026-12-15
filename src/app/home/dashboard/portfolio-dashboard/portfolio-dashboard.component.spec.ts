/**
 * Copyright since 2025 Mifos Initiative
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */

import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { TranslateModule } from '@ngx-translate/core';
import { PortfolioDashboardComponent } from './portfolio-dashboard.component';
import { compactAmount, percentOf, reportDate, toBuckets, toMonthly, toSummary } from './portfolio-dashboard.model';

jest.mock('chart.js', () => {
  const Chart = jest.fn().mockImplementation(() => ({ destroy: jest.fn() }));
  (Chart as any).register = jest.fn();
  return { Chart, registerables: [] as unknown[] };
});

const summaryRow = {
  as_of_date: [
    2026,
    12,
    15
  ],
  currency_code: 'INR',
  active_loans: 5160,
  aum: 1288605258,
  total_outstanding: 1726886022.18,
  disbursed_loans: 5160,
  disbursed_amount: 1676507941,
  disbursed_mtd_loans: 1,
  disbursed_mtd_amount: 279779,
  overdue_loans: 5157,
  overdue_amount: 582615939,
  par_0: 1287829071,
  par_30: 1287223271,
  par_60: 1287223271,
  par_90: 1287174233,
  npa_loans: 5154,
  written_off_loans: 0,
  written_off_amount: 0
};

const bucketRows = [
  { bucket: 'Current', min_dpd: 0, max_dpd: 0, loans: 3, principal_outstanding: 776187, overdue_amount: 0 },
  { bucket: '1-30', min_dpd: 1, max_dpd: 30, loans: 2, principal_outstanding: 605800, overdue_amount: 24375 },
  { bucket: '180+', min_dpd: 181, max_dpd: null, loans: 5155, principal_outstanding: 1287223271, overdue_amount: 1 }
];

describe('portfolio dashboard model', () => {
  it('reads the summary row and the Fineract date array', () => {
    const summary = toSummary([summaryRow]);
    expect(summary.asOfDate).toBe('2026-12-15');
    expect(summary.aum).toBe(1288605258);
    expect(summary.npaLoans).toBe(5154);
  });

  it('rejects a summary with missing or non-numeric values instead of showing zero', () => {
    expect(() => toSummary([])).toThrow();
    expect(() => toSummary([{ ...summaryRow, aum: null }])).toThrow();
    expect(() => toSummary([{ ...summaryRow, aum: 'n/a' }])).toThrow();
  });

  it('reads the open-ended 180+ bucket', () => {
    const buckets = toBuckets(bucketRows);
    expect(buckets[2]).toEqual({
      bucket: '180+',
      minDpd: 181,
      maxDpd: null,
      loans: 5155,
      principalOutstanding: 1287223271,
      overdueAmount: 1
    });
  });

  it('fills twelve months ending in the as-of month, with zero for months without disbursement', () => {
    const months = toMonthly(
      [
        { month: '2026-01', loans: 95, disbursed_amount: 27393840 },
        { month: '2026-12', loans: 1, disbursed_amount: 279779 }
      ],
      '2026-12-15'
    );
    expect(months).toHaveLength(12);
    expect(months[0]).toEqual({ month: '2026-01', loans: 95, amount: 27393840 });
    expect(months[1]).toEqual({ month: '2026-02', loans: 0, amount: 0 });
    expect(months[11]).toEqual({ month: '2026-12', loans: 1, amount: 279779 });
  });

  it('crosses a year boundary', () => {
    const months = toMonthly([], '2026-03-01');
    expect(months[0].month).toBe('2025-04');
    expect(months[11].month).toBe('2026-03');
  });

  it('formats INR in crore and lakh', () => {
    expect(compactAmount(1288605258, 'INR')).toBe('₹128.86 Cr');
    expect(compactAmount(279779, 'INR')).toBe('₹2.80 L');
    expect(compactAmount(24375, 'INR')).toBe('₹24,375');
    expect(compactAmount(0, 'INR')).toBe('₹0');
  });

  it('gives 0% when there is no portfolio', () => {
    expect(percentOf(5, 0)).toBe(0);
    expect(percentOf(25, 100)).toBe(25);
    expect(reportDate('2026-12-15')).toBe('2026-12-15');
    expect(reportDate(null)).toBeNull();
  });
});

describe('PortfolioDashboardComponent', () => {
  let fixture: ComponentFixture<PortfolioDashboardComponent>;
  let http: HttpTestingController;

  const offices = [
    { id: 7, name: 'Branch', hierarchy: '.1.7.' },
    { id: 1, name: 'Head Office', hierarchy: '.' }
  ];
  const products = [{ id: 3, name: 'Turno Vivriti' }];

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        PortfolioDashboardComponent,
        TranslateModule.forRoot()
      ],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideNoopAnimations()
      ]
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(PortfolioDashboardComponent);
    fixture.componentRef.setInput('offices', offices);
    fixture.componentRef.setInput('products', products);
    fixture.detectChanges();
  });

  afterEach(() => http.verify());

  const reportRequest = (name: string) =>
    http.expectOne((req) => req.url === `/runreports/${encodeURIComponent(name)}`);

  function flushAll(summary: unknown = [summaryRow]) {
    const requests = [
      reportRequest('Turno Portfolio Summary'),
      reportRequest('Turno DPD Buckets'),
      reportRequest('Turno Monthly Disbursement')
    ];
    requests[0].flush(summary);
    requests[1].flush(bucketRows);
    requests[2].flush([{ month: '2026-12', loans: 1, disbursed_amount: 279779 }]);
    fixture.detectChanges();
    return requests;
  }

  it('loads the head office and all products by default', () => {
    const [summary] = flushAll();
    expect(summary.request.params.get('R_officeId')).toBe('1');
    expect(summary.request.params.get('R_loanProductId')).toBe('-1');
    expect(summary.request.params.get('R_currencyId')).toBe('-1');
    expect(summary.request.params.get('genericResultSet')).toBe('false');
  });

  it('shows AUM, PAR and the DPD buckets from the reports', () => {
    flushAll();
    const text: string = fixture.nativeElement.textContent;
    expect(text).toContain('₹128.86 Cr');
    expect(text).toContain('portfolioDashboard.aum');
    expect(fixture.nativeElement.querySelectorAll('.bucket-table tbody tr')).toHaveLength(3);
    // PAR 30 = 1,287,223,271 / 1,288,605,258
    expect(text).toContain('99.89%');
  });

  it('reloads for the selected product', () => {
    flushAll();
    fixture.componentInstance.onProductChange(3);
    const [summary] = flushAll();
    expect(summary.request.params.get('R_loanProductId')).toBe('3');
  });

  it('shows an error and no numbers when a report fails', () => {
    reportRequest('Turno Portfolio Summary').flush({}, { status: 404, statusText: 'Not Found' });
    reportRequest('Turno DPD Buckets');
    reportRequest('Turno Monthly Disbursement');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="alert"]').textContent).toContain(
      'portfolioDashboard.error.missing'
    );
    expect(fixture.nativeElement.querySelector('.kpi-grid')).toBeNull();
  });

  it('shows an error instead of zeros when the summary is malformed', () => {
    flushAll([{ ...summaryRow, aum: null }]);
    expect(fixture.nativeElement.querySelector('[role="alert"]').textContent).toContain(
      'portfolioDashboard.error.failed'
    );
    expect(fixture.nativeElement.querySelector('.kpi-grid')).toBeNull();
  });
});
