/**
 * Copyright since 2025 Mifos Initiative
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */

/** Report names installed by `scripts/turno/portfolio-reports.js`. */
export const PORTFOLIO_REPORTS = {
  summary: 'Turno Portfolio Summary',
  buckets: 'Turno DPD Buckets',
  monthly: 'Turno Monthly Disbursement'
} as const;

/** `R_loanProductId` value that selects every product. */
export const ALL_PRODUCTS = -1;

export interface PortfolioSummary {
  asOfDate: string | null;
  currencyCode: string | null;
  activeLoans: number;
  aum: number;
  totalOutstanding: number;
  disbursedLoans: number;
  disbursedAmount: number;
  disbursedMtdLoans: number;
  disbursedMtdAmount: number;
  overdueLoans: number;
  overdueAmount: number;
  par0: number;
  par30: number;
  par60: number;
  par90: number;
  npaLoans: number;
  writtenOffLoans: number;
  writtenOffAmount: number;
}

export interface DpdBucket {
  bucket: string;
  minDpd: number;
  maxDpd: number | null;
  loans: number;
  principalOutstanding: number;
  overdueAmount: number;
}

export interface MonthlyDisbursement {
  /** `YYYY-MM`. */
  month: string;
  loans: number;
  amount: number;
}

export interface PortfolioDashboard {
  summary: PortfolioSummary;
  buckets: DpdBucket[];
  monthly: MonthlyDisbursement[];
}

/** Reads a report number. MySQL decimals arrive as numbers; anything else is treated as invalid. */
function num(value: unknown): number {
  const parsed = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof parsed !== 'number' || !Number.isFinite(parsed)) throw new Error('Invalid report number');
  return parsed;
}

/** Fineract returns dates as `[yyyy, m, d]`; also accepts `yyyy-mm-dd`. */
export function reportDate(value: unknown): string | null {
  if (Array.isArray(value) && value.length === 3 && value.every((part) => Number.isInteger(part))) {
    const [
      year,
      month,
      day
    ] = value;
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
  return null;
}

export function toSummary(rows: unknown): PortfolioSummary {
  if (!Array.isArray(rows) || rows.length !== 1) throw new Error('Portfolio summary must have one row');
  const row = rows[0] as Record<string, unknown>;
  return {
    asOfDate: reportDate(row['as_of_date']),
    currencyCode: typeof row['currency_code'] === 'string' ? row['currency_code'] : null,
    activeLoans: num(row['active_loans']),
    aum: num(row['aum']),
    totalOutstanding: num(row['total_outstanding']),
    disbursedLoans: num(row['disbursed_loans']),
    disbursedAmount: num(row['disbursed_amount']),
    disbursedMtdLoans: num(row['disbursed_mtd_loans']),
    disbursedMtdAmount: num(row['disbursed_mtd_amount']),
    overdueLoans: num(row['overdue_loans']),
    overdueAmount: num(row['overdue_amount']),
    par0: num(row['par_0']),
    par30: num(row['par_30']),
    par60: num(row['par_60']),
    par90: num(row['par_90']),
    npaLoans: num(row['npa_loans']),
    writtenOffLoans: num(row['written_off_loans']),
    writtenOffAmount: num(row['written_off_amount'])
  };
}

export function toBuckets(rows: unknown): DpdBucket[] {
  if (!Array.isArray(rows) || rows.length === 0) throw new Error('DPD buckets missing');
  return rows.map((row: Record<string, unknown>) => ({
    bucket: String(row['bucket']),
    minDpd: num(row['min_dpd']),
    maxDpd: row['max_dpd'] === null || row['max_dpd'] === undefined ? null : num(row['max_dpd']),
    loans: num(row['loans']),
    principalOutstanding: num(row['principal_outstanding']),
    overdueAmount: num(row['overdue_amount'])
  }));
}

/**
 * Twelve months ending in the as-of month, with months that had no disbursement shown as zero.
 */
export function toMonthly(rows: unknown, asOfDate: string | null): MonthlyDisbursement[] {
  if (!Array.isArray(rows)) throw new Error('Monthly disbursement missing');
  const byMonth = new Map<string, Record<string, unknown>>(
    rows.map((row: Record<string, unknown>) => [
      String(row['month']),
      row
    ])
  );
  const end = asOfDate ? new Date(`${asOfDate.slice(0, 7)}-01T00:00:00Z`) : new Date();
  const months: MonthlyDisbursement[] = [];
  for (let back = 11; back >= 0; back--) {
    const date = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - back, 1));
    const month = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
    const row = byMonth.get(month);
    months.push({ month, loans: row ? num(row['loans']) : 0, amount: row ? num(row['disbursed_amount']) : 0 });
  }
  return months;
}

/** Share of `part` in `whole` as a percentage, 0 when `whole` is 0. */
export function percentOf(part: number, whole: number): number {
  return whole > 0 ? (part * 100) / whole : 0;
}

/**
 * Short amount for cards: Indian crore/lakh units for INR, international compact units otherwise.
 * The exact amount is shown next to it, so rounding here is only for reading at a glance.
 */
export function compactAmount(value: number, currencyCode: string | null): string {
  const code = currencyCode || 'INR';
  const symbol =
    new Intl.NumberFormat('en-IN', { style: 'currency', currency: code, currencyDisplay: 'narrowSymbol' })
      .formatToParts(0)
      .find((part) => part.type === 'currency')?.value ?? code;
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  const fixed = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 2, minimumFractionDigits: 2 });
  if (code === 'INR') {
    if (abs >= 1e7) return `${sign}${symbol}${fixed(abs / 1e7)} Cr`;
    if (abs >= 1e5) return `${sign}${symbol}${fixed(abs / 1e5)} L`;
    return `${sign}${symbol}${abs.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
  }
  return sign + symbol + new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 }).format(abs);
}
