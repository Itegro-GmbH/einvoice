/**
 * Property-based tests (fast-check) for the gross mode: for arbitrary line lists, categories, rates,
 * quantities (also negative) and allowances/charges, the total with VAT is the sum of the gross
 * inputs exactly, and the EN 16931 consistency rules hold (BR-CO-17 within the one cent the
 * official rule tolerates, see the rule).
 */
import fc from 'fast-check';
import { describe, it } from 'vitest';
import { invoiceArb } from '../../test/arbitraries.js';
import { HUNDRED, ONE, round2, roundHalfAwayFromZero, sum, type Decimal } from '../money/index.js';
import type { NormalizedInvoice, NormalizedVat } from '../model/normalized.js';
import { validate } from '../validate/index.js';
import { calculate } from './calculate.js';

const NUM_RUNS = 500;
const grossArb: fc.Arbitrary<NormalizedInvoice> = invoiceArb.map((inv) => ({ ...inv, prices: 'gross' }));
const has2dp = (d: Decimal): boolean => d.decimalPlaces() <= 2 && d.isFinite();
const round4 = (d: Decimal): Decimal => roundHalfAwayFromZero(d, 4);
const f = (v: NormalizedVat): Decimal => ONE.plus(v.rate.div(HUNDRED));

describe('calculate – gross mode, properties (fast-check)', () => {
  it('BT-112 = Σ line gross − Σ allowance gross + Σ charge gross, BT-115 = BT-112 − BT-113 + BT-114', () => {
    fc.assert(
      fc.property(grossArb, (inv) => {
        const c = calculate(inv);
        const expected = sum(c.lines.map((l) => l.amountInclVat!))
          .minus(sum(c.allowances.map((a) => a.amountInclVat!)))
          .plus(sum(c.charges.map((a) => a.amountInclVat!)));
        const t = c.totals;
        return t.taxInclusiveAmount.eq(expected) && t.payableAmount.eq(expected.minus(t.prepaidAmount).plus(t.roundingAmount));
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('per group: BT-116 = round2(gross / (1 + rate)), BT-117 = gross − BT-116, |BT-117 − round2(BT-116 × rate)| ≤ 0.01', () => {
    fc.assert(
      fc.property(grossArb, (inv) => {
        const c = calculate(inv);
        return c.vatBreakdown.every((b) => {
          const g = b.amountInclVat!;
          return (
            b.taxableAmount.eq(round2(g.div(ONE.plus(b.rate.div(HUNDRED))))) &&
            b.taxAmount.eq(g.minus(b.taxableAmount)) &&
            b.taxAmount.minus(round2(b.taxableAmount.times(b.rate).div(HUNDRED))).abs().lte('0.01')
          );
        });
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('BR-S-08 etc.: BT-116 = Σ BT-131 − Σ BT-92 + Σ BT-99 of the group; BR-CO-10…16 hold exactly', () => {
    fc.assert(
      fc.property(grossArb, (inv) => {
        const c = calculate(inv);
        const t = c.totals;
        const groupsOk = c.vatBreakdown.every((b) => {
          const same = (v: NormalizedVat): boolean => v.category === b.category && v.rate.eq(b.rate);
          const expected = sum(c.lines.filter((l) => same(l.vat)).map((l) => l.netAmount))
            .minus(sum(c.allowances.filter((a) => same(a.vat)).map((a) => a.amount)))
            .plus(sum(c.charges.filter((a) => same(a.vat)).map((a) => a.amount)));
          return b.taxableAmount.eq(expected);
        });
        return (
          groupsOk &&
          t.lineTotal.eq(sum(c.lines.map((l) => l.netAmount))) &&
          t.taxExclusiveAmount.eq(t.lineTotal.minus(t.allowanceTotal).plus(t.chargeTotal)) &&
          t.taxTotal.eq(sum(c.vatBreakdown.map((b) => b.taxAmount))) &&
          t.taxInclusiveAmount.eq(t.taxExclusiveAmount.plus(t.taxTotal))
        );
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('line net amounts stay close to gross / (1 + rate); BT-146 has at most 4 decimals, is not negative and (without line allowances/charges) consistent with BT-131', () => {
    fc.assert(
      fc.property(grossArb, (inv) => {
        const c = calculate(inv);
        // Each line moves by at most one cent per cent of difference; the difference of a group is at most
        // half a cent per item (lines and document level allowances/charges) plus half a cent.
        const items = c.lines.length + c.allowances.length + c.charges.length;
        const maxShift = Math.ceil((items + 1) / 2) * 0.01 + 0.005;
        return c.lines.every((l) => {
          const exact = l.amountInclVat!.div(f(l.vat));
          // 0.0000501 instead of 0.00005: an exact tie of the price rounding sits on the bound, and the
          // 40-digit division can land a hair above it.
          const plain = l.allowances.length === 0 && l.charges.length === 0 && !l.quantity.isZero();
          const priceOk = !plain || l.quantity.times(l.unitPrice).div(l.priceBaseQuantity).minus(l.netAmount).abs().lte(l.quantity.abs().div(l.priceBaseQuantity).times('0.0000501')) || l.unitPrice.eq(round4(l.unitPriceInclVat!.div(f(l.vat))));
          return l.netAmount.minus(exact).abs().lte(maxShift) && l.unitPrice.decimalPlaces() <= 4 && !l.unitPrice.isNegative() && priceOk;
        });
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('all output amounts have at most 2 decimal places', () => {
    fc.assert(
      fc.property(grossArb, (inv) => {
        const c = calculate(inv);
        return (
          Object.values(c.totals).every(has2dp) &&
          c.vatBreakdown.every((b) => has2dp(b.taxableAmount) && has2dp(b.taxAmount)) &&
          c.lines.every((l) => has2dp(l.netAmount) && has2dp(l.amountInclVat!) && [...l.allowances, ...l.charges].every((a) => has2dp(a.amount))) &&
          [...c.allowances, ...c.charges].every((a) => has2dp(a.amount) && has2dp(a.baseAmount))
        );
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('validate() reports no totals or breakdown rule (BR-CO-*, BR-*-08, IF-GROSS-001)', () => {
    fc.assert(
      fc.property(grossArb, (inv) => {
        const rules = validate(calculate(inv)).violations.map((v) => v.rule);
        return !rules.some((r) => /^BR-CO-|^BR-[A-Z]+-08$|^IF-GROSS-/.test(r));
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
