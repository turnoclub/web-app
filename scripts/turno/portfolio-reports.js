/**
 * Copyright since 2025 Mifos Initiative
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */

'use strict';

/*
 * Fineract reports behind the Turno Portfolio dashboard tab (MySQL/MariaDB).
 *
 * Every report takes two parameters:
 *   R_officeId       office whose hierarchy is included (OfficeIdSelectOne, id 5)
 *   R_currencyId     currency code, or -1 for all currencies (currencyIdSelectAll, id 10)
 *   R_loanProductId  loan product, or -1 for all products (loanProductIdSelectAll, id 25)
 *
 * The Reports screen shows Product only below its parent parameter Currency, so both are registered.
 *
 * Definitions:
 *   As-of date  business date when "enable-business-date" is on, else today.
 *   DPD         days from m_loan_arrears_aging.overdue_since_date_derived to the as-of date,
 *               0 when the loan has no overdue installment.
 *   AUM         principal outstanding of active loans (status 300).
 *   PAR n       principal outstanding of active loans with DPD > n.
 */

const AS_OF_DATE = `(SELECT CASE WHEN COALESCE((SELECT cc.enabled FROM c_configuration cc WHERE cc.name = 'enable-business-date'), 0) = 1
      THEN COALESCE((SELECT bd.date FROM m_business_date bd WHERE bd.type = 'BUSINESS_DATE'), CURDATE())
      ELSE CURDATE() END)`;

/** Loans of clients in the selected office hierarchy that the user may see, with DPD per loan. */
const SCOPED_LOANS = `
  SELECT l.*, d.as_of_date,
    CASE WHEN laa.overdue_since_date_derived IS NULL THEN 0
         ELSE GREATEST(DATEDIFF(d.as_of_date, laa.overdue_since_date_derived), 0) END AS dpd,
    COALESCE(laa.total_overdue_derived, 0) AS overdue_amount
  FROM m_loan l
  JOIN m_client c ON c.id = l.client_id
  JOIN m_office o ON o.id = c.office_id
  JOIN m_office sel ON sel.id = \${officeId}
  LEFT JOIN m_loan_arrears_aging laa ON laa.loan_id = l.id
  CROSS JOIN (SELECT ${AS_OF_DATE} AS as_of_date) d
  WHERE o.hierarchy LIKE CONCAT(sel.hierarchy, '%')
    AND o.hierarchy LIKE CONCAT('\${currentUserHierarchy}', '%')
    AND (l.currency_code = '\${currencyId}' OR '-1' = '\${currencyId}')
    AND (l.product_id = \${loanProductId} OR -1 = \${loanProductId})`;

const REPORTS = [
  {
    name: 'Turno Portfolio Summary',
    description: 'Turno dashboard: AUM, disbursement, overdue and portfolio at risk for an office and product',
    sql: `
SELECT
  MAX(x.as_of_date) AS as_of_date,
  MAX(x.currency_code) AS currency_code,
  COUNT(CASE WHEN x.loan_status_id = 300 THEN 1 END) AS active_loans,
  COALESCE(SUM(CASE WHEN x.loan_status_id = 300 THEN x.principal_outstanding_derived END), 0) AS aum,
  COALESCE(SUM(CASE WHEN x.loan_status_id = 300 THEN x.total_outstanding_derived END), 0) AS total_outstanding,
  COUNT(CASE WHEN x.disbursedon_date IS NOT NULL THEN 1 END) AS disbursed_loans,
  COALESCE(SUM(CASE WHEN x.disbursedon_date IS NOT NULL THEN x.principal_disbursed_derived END), 0) AS disbursed_amount,
  COUNT(CASE WHEN x.disbursedon_date BETWEEN DATE_FORMAT(x.as_of_date, '%Y-%m-01') AND x.as_of_date THEN 1 END) AS disbursed_mtd_loans,
  COALESCE(SUM(CASE WHEN x.disbursedon_date BETWEEN DATE_FORMAT(x.as_of_date, '%Y-%m-01') AND x.as_of_date THEN x.principal_disbursed_derived END), 0) AS disbursed_mtd_amount,
  COUNT(CASE WHEN x.loan_status_id = 300 AND x.dpd > 0 THEN 1 END) AS overdue_loans,
  COALESCE(SUM(CASE WHEN x.loan_status_id = 300 THEN x.overdue_amount END), 0) AS overdue_amount,
  COALESCE(SUM(CASE WHEN x.loan_status_id = 300 AND x.dpd > 0 THEN x.principal_outstanding_derived END), 0) AS par_0,
  COALESCE(SUM(CASE WHEN x.loan_status_id = 300 AND x.dpd > 30 THEN x.principal_outstanding_derived END), 0) AS par_30,
  COALESCE(SUM(CASE WHEN x.loan_status_id = 300 AND x.dpd > 60 THEN x.principal_outstanding_derived END), 0) AS par_60,
  COALESCE(SUM(CASE WHEN x.loan_status_id = 300 AND x.dpd > 90 THEN x.principal_outstanding_derived END), 0) AS par_90,
  COUNT(CASE WHEN x.loan_status_id = 300 AND x.dpd > 90 THEN 1 END) AS npa_loans,
  COUNT(CASE WHEN x.loan_status_id = 601 THEN 1 END) AS written_off_loans,
  COALESCE(SUM(CASE WHEN x.loan_status_id = 601 THEN x.principal_writtenoff_derived END), 0) AS written_off_amount
FROM (${SCOPED_LOANS}
) x`
  },
  {
    name: 'Turno DPD Buckets',
    description: 'Turno dashboard: active loans and principal outstanding by days-past-due bucket',
    sql: `
SELECT b.bucket, b.sort_order, b.min_dpd, b.max_dpd,
  COUNT(x.id) AS loans,
  COALESCE(SUM(x.principal_outstanding_derived), 0) AS principal_outstanding,
  COALESCE(SUM(x.overdue_amount), 0) AS overdue_amount
FROM (
  SELECT 'Current' AS bucket, 1 AS sort_order, 0 AS min_dpd, 0 AS max_dpd
  UNION ALL SELECT '1-30', 2, 1, 30
  UNION ALL SELECT '31-60', 3, 31, 60
  UNION ALL SELECT '61-90', 4, 61, 90
  UNION ALL SELECT '91-180', 5, 91, 180
  UNION ALL SELECT '180+', 6, 181, NULL
) b
LEFT JOIN (${SCOPED_LOANS}
    AND l.loan_status_id = 300
) x ON x.dpd >= b.min_dpd AND (b.max_dpd IS NULL OR x.dpd <= b.max_dpd)
GROUP BY b.bucket, b.sort_order, b.min_dpd, b.max_dpd
ORDER BY b.sort_order`
  },
  {
    name: 'Turno Monthly Disbursement',
    description: 'Turno dashboard: loans and principal disbursed per month for the last 12 months',
    sql: `
SELECT DATE_FORMAT(x.disbursedon_date, '%Y-%m') AS month,
  COUNT(x.id) AS loans,
  COALESCE(SUM(x.principal_disbursed_derived), 0) AS disbursed_amount
FROM (${SCOPED_LOANS}
    AND l.disbursedon_date IS NOT NULL
) x
WHERE x.disbursedon_date > DATE_SUB(DATE_FORMAT(x.as_of_date, '%Y-%m-01'), INTERVAL 11 MONTH) - INTERVAL 1 DAY
  AND x.disbursedon_date <= x.as_of_date
GROUP BY DATE_FORMAT(x.disbursedon_date, '%Y-%m')
ORDER BY month`
  }
];

const PARAMETERS = [
  5,
  10,
  25
];

/** Creates or updates the reports through the Fineract API. */
async function install({ baseUrl, username, password, tenant = 'default' }) {
  const headers = {
    'Content-Type': 'application/json',
    'Fineract-Platform-TenantId': tenant,
    Authorization: 'Basic ' + Buffer.from(`${username}:${password}`).toString('base64')
  };
  const call = async (method, path, body) => {
    const res = await fetch(`${baseUrl}/v1/${path}`, { method, headers, body: body && JSON.stringify(body) });
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${text.slice(0, 500)}`);
    return text ? JSON.parse(text) : null;
  };
  const existing = await call('GET', 'reports');
  for (const report of REPORTS) {
    const found = existing.find((r) => r.reportName === report.name);
    const body = {
      reportName: report.name,
      reportType: 'Table',
      reportCategory: 'Loan',
      description: report.description,
      reportSql: report.sql.trim(),
      useReport: true,
      reportParameters: PARAMETERS.map((parameterId) => ({ parameterId }))
    };
    if (found) {
      // Fineract keeps a parameter link by its own id, so updates must reuse the existing link ids.
      const links = (await call('GET', `reports/${found.id}`)).reportParameters ?? [];
      body.reportParameters = PARAMETERS.map((parameterId) => {
        const link = links.find((l) => l.parameterId === parameterId);
        return link ? { id: link.id, parameterId } : { parameterId };
      });
      await call('PUT', `reports/${found.id}`, body);
      console.log(`Updated report "${report.name}" (id ${found.id})`);
    } else {
      const created = await call('POST', 'reports', body);
      console.log(`Created report "${report.name}" (id ${created.resourceId})`);
    }
  }
}

module.exports = { REPORTS, install };

if (require.main === module) {
  const baseUrl = process.env.FINERACT_API_URL;
  const username = process.env.FINERACT_USERNAME;
  const password = process.env.FINERACT_PASSWORD;
  if (!baseUrl || !username || !password) {
    console.error(
      'Usage: FINERACT_API_URL=https://host/fineract-provider/api FINERACT_USERNAME=... FINERACT_PASSWORD=... ' +
        '[FINERACT_TENANT=default] node scripts/turno/portfolio-reports.js'
    );
    process.exit(1);
  }
  install({ baseUrl, username, password, tenant: process.env.FINERACT_TENANT }).catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
