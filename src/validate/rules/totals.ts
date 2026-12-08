/**
 * Totals consistency BR-CO-10 … BR-CO-16 (BG-22). `calculate()` guarantees them by construction;
 * these rules are the safety net against later changes to the calculated object.
 * BR-CO-17 (tax amount per breakdown group) lives with the category rules. IF-GROSS-001 is the
 * gross-mode safety net: the total with VAT is the sum of the gross inputs.
 */
import type { CalculatedInvoice } from '../../model/calculated.js';
import { ZERO, sum, type Decimal } from '../../money/index.js';
import { fmtAmount } from '../format.js';
import type { Rule } from '../types.js';

type TotalsField = keyof CalculatedInvoice['totals'];

function totalRule(id: string, businessTerm: string, field: TotalsField, description: string, formula: string, expected: (inv: CalculatedInvoice) => Decimal): Rule {
  return {
    id,
    businessTerm,
    severity: 'error',
    source: 'EN16931',
    description,
    check({ invoice, report }) {
      const actual = invoice.totals[field];
      const exp = expected(invoice);
      if (!actual.eq(exp)) {
        report({
          path: `totals.${field}`,
          message: `${description.replace(/\.$/, '')}: ${fmtAmount(actual)} does not match ${formula} (expected: ${fmtAmount(exp)}).`,
          hint: 'Totals are computed by the library itself; this state suggests the calculated object was changed afterwards.',
        });
      }
    },
  };
}

export const TOTALS_RULES: readonly Rule[] = [
  totalRule('BR-CO-10', 'BT-106', 'lineTotal', 'Sum of the invoice line net amounts.', 'sum of line net amounts', (i) => sum(i.lines.map((l) => l.netAmount))),
  totalRule('BR-CO-11', 'BT-107', 'allowanceTotal', 'Sum of the document level allowances.', 'sum of document level allowances', (i) => sum(i.allowances.map((a) => a.amount))),
  totalRule('BR-CO-12', 'BT-108', 'chargeTotal', 'Sum of the document level charges.', 'sum of document level charges', (i) => sum(i.charges.map((c) => c.amount))),
  totalRule('BR-CO-13', 'BT-109', 'taxExclusiveAmount', 'Total amount without VAT.', 'line total minus allowances plus charges', (i) => i.totals.lineTotal.minus(i.totals.allowanceTotal).plus(i.totals.chargeTotal)),
  totalRule('BR-CO-14', 'BT-110', 'taxTotal', 'Total VAT amount.', 'sum of the tax amounts in the breakdown', (i) => sum(i.vatBreakdown.map((b) => b.taxAmount))),
  totalRule('BR-CO-15', 'BT-112', 'taxInclusiveAmount', 'Total amount with VAT.', 'tax exclusive amount plus VAT', (i) => i.totals.taxExclusiveAmount.plus(i.totals.taxTotal)),
  totalRule('BR-CO-16', 'BT-115', 'payableAmount', 'Amount due for payment.', 'tax inclusive amount minus paid amount plus rounding', (i) => i.totals.taxInclusiveAmount.minus(i.totals.prepaidAmount).plus(i.totals.roundingAmount)),
  {
    id: 'IF-GROSS-001',
    businessTerm: 'BT-112',
    severity: 'error',
    source: 'einvoice',
    description: 'Gross mode: the total amount with VAT equals the sum of the gross line amounts minus gross allowances plus gross charges, and every VAT breakdown group adds up to its gross amount.',
    check({ invoice, report }) {
      if (invoice.prices !== 'gross') return;
      const gross = (v: Decimal | undefined): Decimal => v ?? ZERO;
      const expected = sum(invoice.lines.map((l) => gross(l.amountInclVat)))
        .minus(sum(invoice.allowances.map((a) => gross(a.amountInclVat))))
        .plus(sum(invoice.charges.map((c) => gross(c.amountInclVat))));
      if (!invoice.totals.taxInclusiveAmount.eq(expected)) {
        report({
          path: 'totals.taxInclusiveAmount',
          message: `Total amount with VAT ${fmtAmount(invoice.totals.taxInclusiveAmount)} does not match the sum of the gross amounts (expected: ${fmtAmount(expected)}).`,
          hint: 'Totals are computed by the library itself; this state suggests the calculated object was changed afterwards.',
        });
      }
      invoice.vatBreakdown.forEach((b, i) => {
        if (b.amountInclVat !== undefined && !b.taxableAmount.plus(b.taxAmount).eq(b.amountInclVat)) {
          report({
            path: `vatBreakdown[${String(i)}].taxAmount`,
            businessTerm: 'BT-117',
            message: `Taxable amount ${fmtAmount(b.taxableAmount)} plus tax amount ${fmtAmount(b.taxAmount)} does not match the gross amount ${fmtAmount(b.amountInclVat)} of the group.`,
            hint: 'Totals are computed by the library itself; this state suggests the calculated object was changed afterwards.',
          });
        }
      });
    },
  },
];
