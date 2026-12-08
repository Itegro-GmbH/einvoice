/**
 * Calculation in gross mode (`prices: 'gross'`): unit prices and allowance/charge amounts include
 * VAT. EN 16931 itself only knows net amounts, so the net amounts are derived here, in a way that
 * keeps the invoice total equal to the sum of the gross amounts, to the cent.
 *
 * Why not simply convert each price to net and add VAT on top: with net = round(G / 1.19) and
 * VAT = round(net x 0.19), about 16 % of the gross amounts between 0.01 and 1000.00 do not come back
 * (0.03 becomes 0.04). An invoice for 10.00 must say 10.00.
 *
 * Line (BG-25), all gross amounts rounded to cents:
 *   base(gross)        = quantity x unitPrice / priceBaseQuantity                      (unrounded)
 *   allowance(gross)   = amount | round2(base(gross) x percent / 100)
 *   line(gross)        = round2(base(gross) - sum(allowance(gross)) + sum(charge(gross)))
 *   BT-136 / BT-141    = round2(allowance(gross) / (1 + rate / 100))                   (net, per entry)
 *
 * Document level allowances/charges (BG-20/BG-21): as in net mode, each names its VAT category and
 * rate; a percentage applies to the gross line sum of the same (category, rate).
 *   amount(gross)      = amount | round2(sum(line(gross)) x percent / 100)
 *   BT-92 / BT-99      = round2(amount(gross) / (1 + rate / 100))
 *   BT-93 / BT-100     = round2(sum(line(gross)) / (1 + rate / 100))
 *
 * VAT breakdown (BG-23) per (category, rate), the decisive step:
 *   G      = sum(line(gross)) - sum(allowance(gross)) + sum(charge(gross))
 *   BT-116 = round2(G / (1 + rate / 100))
 *   BT-117 = G - BT-116
 *
 * Line net amounts (BT-131): the group's lines must add up to
 *   T = BT-116 + sum(BT-92) - sum(BT-99)     (so that BR-S-08 and BR-CO-13 hold exactly).
 * Each line starts at round2(line(gross) / (1 + rate / 100)); the difference to T (a few cents at
 * most) is distributed one cent at a time by the largest remainder: a missing cent goes to the line
 * that was rounded down the most, a surplus cent is taken from the line that was rounded up the most.
 * Ties go to the larger amount, then to the earlier line. Deterministic, and symmetric for negative
 * amounts (credit lines). A group without lines (only a document level charge, say) distributes
 * across its allowances/charges instead.
 *
 * Net unit price (BT-146), 4 decimal places (details at `netUnitPrice`):
 *   line without line allowances/charges and |quantity| >= priceBaseQuantity:
 *     round(BT-131 x priceBaseQuantity / quantity, 4 decimals), consistent with BT-131;
 *   otherwise: round(unitPrice / (1 + rate / 100), 4 decimals).
 *
 * Totals: as in net mode; by construction BT-112 = sum(G) = the sum of the gross inputs exactly, and
 * BT-117 differs from round2(BT-116 x rate / 100) by at most 0.01 (BR-CO-17, see the rule).
 */
import { HUNDRED, ONE, ZERO, round2, roundHalfAwayFromZero, sum, D, type Decimal } from '../money/index.js';
import type { VatCategory } from '../model/input.js';
import type {
  CalculatedDocumentAllowanceCharge,
  CalculatedInvoice,
  CalculatedLine,
  CalculatedLineAllowanceCharge,
  InvoiceTotals,
  VatBreakdownEntry,
} from '../model/calculated.js';
import type { NormalizedDocumentAllowanceCharge, NormalizedInvoice, NormalizedLine, NormalizedLineAllowanceCharge, NormalizedVat } from '../model/normalized.js';
import { Groups, resolveAmount } from './shared.js';

const CENT = D('0.01');

/** 1 + rate / 100 */
function factor(vat: NormalizedVat): Decimal {
  return ONE.plus(vat.rate.div(HUNDRED));
}

/**
 * Rounds every value to cents and then moves single cents so that the result adds up to `target`
 * exactly (largest remainder). `target` must have at most 2 decimal places. The adjustment per item
 * is at most one cent as long as the difference does not exceed the number of items (always the case
 * for the inputs of `calculateGross`); otherwise the cents go round again.
 *
 * Exported for tests.
 */
export function distributeCents(values: readonly Decimal[], target: Decimal): Decimal[] {
  const rounded = values.map((v) => round2(v));
  let diff = target.minus(sum(rounded)).div(CENT).round().toNumber();
  if (diff === 0 || values.length === 0) return rounded;
  // Zero values are only touched if nothing else is there (a 0.00 line must not become -0.01).
  const nonZero = values.map((v, i) => i).filter((i) => !values[i]!.isZero());
  const candidates = nonZero.length > 0 ? nonZero : values.map((_, i) => i);
  const remainder = (i: number): Decimal => values[i]!.minus(rounded[i]!);
  const up = diff > 0;
  const order = [...candidates].sort((a, b) => {
    // up: the most rounded-down first (largest remainder); down: the most rounded-up first.
    const byRemainder = up ? remainder(b).comparedTo(remainder(a)) : remainder(a).comparedTo(remainder(b));
    if (byRemainder !== 0) return byRemainder;
    const bySize = values[b]!.abs().comparedTo(values[a]!.abs());
    return bySize !== 0 ? bySize : a - b;
  });
  const step = up ? CENT : CENT.neg();
  for (let k = 0; diff !== 0; k++) {
    const i = order[k % order.length]!;
    rounded[i] = rounded[i]!.plus(step);
    diff += up ? -1 : 1;
  }
  return rounded;
}

interface GrossLine {
  line: NormalizedLine;
  f: Decimal;
  allowances: CalculatedLineAllowanceCharge[];
  charges: CalculatedLineAllowanceCharge[];
  /** Line amount including VAT, 2 decimal places. */
  amountInclVat: Decimal;
}

function lineAllowanceCharge(ac: NormalizedLineAllowanceCharge, baseInclVat: Decimal, f: Decimal): CalculatedLineAllowanceCharge {
  const amountInclVat = resolveAmount(ac.value, baseInclVat);
  return { ...ac, amount: round2(amountInclVat.div(f)), amountInclVat };
}

function grossLine(line: NormalizedLine): GrossLine {
  if (!line.priceBaseQuantity.gt(0)) {
    // Prevented by normalize() (IF-NORM-011); this is only a safety net against NaN/Infinity.
    throw new RangeError(`priceBaseQuantity of line ${line.id} must be > 0.`);
  }
  const f = factor(line.vat);
  const base = line.quantity.times(line.unitPrice).div(line.priceBaseQuantity);
  const allowances = line.allowances.map((ac) => lineAllowanceCharge(ac, base, f));
  const charges = line.charges.map((ac) => lineAllowanceCharge(ac, base, f));
  const amountInclVat = round2(base.minus(sum(allowances.map((a) => a.amountInclVat!))).plus(sum(charges.map((c) => c.amountInclVat!))));
  return { line, f, allowances, charges, amountInclVat };
}

interface GrossGroup {
  category: VatCategory;
  rate: Decimal;
  f: Decimal;
  /** Indexes into the line list. */
  lines: number[];
  lineInclVat: Decimal;
  allowances: CalculatedDocumentAllowanceCharge[];
  charges: CalculatedDocumentAllowanceCharge[];
}

function documentAllowanceCharge(ac: NormalizedDocumentAllowanceCharge, g: GrossGroup): CalculatedDocumentAllowanceCharge {
  const amountInclVat = resolveAmount(ac.value, g.lineInclVat);
  return { ...ac, amount: round2(amountInclVat.div(g.f)), baseAmount: round2(g.lineInclVat.div(g.f)), amountInclVat };
}

/**
 * Net unit price BT-146 (4 decimal places).
 *
 * Derived from BT-131 where that is safe, so that quantity x BT-146 / BT-149 matches BT-131 up to the
 * 4th decimal place of the price (PEPPOL-EN16931-R120 in the XRechnung rule set recomputes it): for a
 * line without line allowances/charges whose quantity is at least the price base quantity (then the
 * cent rounding of BT-131 changes the price by at most that cent).
 *
 * Otherwise the gross price converted on its own, round(unitPrice / (1 + rate / 100), 4 decimals):
 * with line allowances/charges, deriving it would mix their rounding into the price (a 0.00 price
 * could turn negative), and with quantity < price base quantity the cent of BT-131 would be magnified
 * (quantity 6 at a price per 81.55 units). The same fallback catches a derived price whose sign
 * differs from the gross price. quantity x BT-146 / BT-149 then matches BT-131 to within about 2 cents.
 */
function netUnitPrice(gl: GrossLine, netAmount: Decimal): Decimal {
  const { line } = gl;
  const converted = roundHalfAwayFromZero(line.unitPrice.div(gl.f), 4);
  const fallback = converted.isZero() ? ZERO : converted;
  if (gl.allowances.length > 0 || gl.charges.length > 0 || line.quantity.abs().lt(line.priceBaseQuantity) || line.unitPrice.isZero()) return fallback;
  const derived = roundHalfAwayFromZero(netAmount.times(line.priceBaseQuantity).div(line.quantity), 4);
  return !derived.isZero() && derived.isNegative() === line.unitPrice.isNegative() ? derived : fallback;
}

export function calculateGross(invoice: NormalizedInvoice): CalculatedInvoice {
  const grossLines = invoice.lines.map(grossLine);

  const groups = new Groups<GrossGroup>((category, rate) => ({
    category,
    rate,
    f: ONE.plus(rate.div(HUNDRED)),
    lines: [],
    lineInclVat: ZERO,
    allowances: [],
    charges: [],
  }));
  grossLines.forEach((gl, i) => {
    const g = groups.get(gl.line.vat.category, gl.line.vat.rate);
    g.lines.push(i);
    g.lineInclVat = g.lineInclVat.plus(gl.amountInclVat);
  });

  const allowances = invoice.allowances.map((ac) => {
    const g = groups.get(ac.vat.category, ac.vat.rate);
    const out = documentAllowanceCharge(ac, g);
    g.allowances.push(out);
    return out;
  });
  const charges = invoice.charges.map((ac) => {
    const g = groups.get(ac.vat.category, ac.vat.rate);
    const out = documentAllowanceCharge(ac, g);
    g.charges.push(out);
    return out;
  });

  const netAmounts: Decimal[] = grossLines.map(() => ZERO);
  const vatBreakdown: VatBreakdownEntry[] = groups.sorted().map((g) => {
    const allowancesInclVat = sum(g.allowances.map((a) => a.amountInclVat!));
    const chargesInclVat = sum(g.charges.map((c) => c.amountInclVat!));
    const amountInclVat = g.lineInclVat.minus(allowancesInclVat).plus(chargesInclVat);
    const taxableAmount = round2(amountInclVat.div(g.f));
    if (g.lines.length > 0) {
      const target = taxableAmount.plus(sum(g.allowances.map((a) => a.amount))).minus(sum(g.charges.map((c) => c.amount)));
      const nets = distributeCents(
        g.lines.map((i) => grossLines[i]!.amountInclVat.div(g.f)),
        target,
      );
      g.lines.forEach((lineIndex, k) => {
        netAmounts[lineIndex] = nets[k]!;
      });
    } else {
      // Only document level allowances/charges in this group: they carry the rounding themselves.
      const items = [...g.allowances.map((a) => a.amountInclVat!.neg()), ...g.charges.map((c) => c.amountInclVat!)];
      const nets = distributeCents(
        items.map((v) => v.div(g.f)),
        taxableAmount,
      );
      g.allowances.forEach((a, k) => {
        a.amount = nets[k]!.neg();
      });
      g.charges.forEach((c, k) => {
        c.amount = nets[g.allowances.length + k]!;
      });
    }
    return { category: g.category, rate: g.rate, taxableAmount, taxAmount: amountInclVat.minus(taxableAmount), amountInclVat };
  });

  const lines: CalculatedLine[] = grossLines.map((gl, i) => {
    const netAmount = netAmounts[i]!;
    const unitPrice = netUnitPrice(gl, netAmount);
    return {
      ...gl.line,
      unitPrice,
      allowances: gl.allowances,
      charges: gl.charges,
      grossAmount: gl.line.quantity.times(unitPrice).div(gl.line.priceBaseQuantity),
      netAmount,
      unitPriceInclVat: gl.line.unitPrice,
      amountInclVat: gl.amountInclVat,
    };
  });

  const lineTotal = sum(lines.map((l) => l.netAmount));
  const allowanceTotal = sum(allowances.map((a) => a.amount));
  const chargeTotal = sum(charges.map((c) => c.amount));
  const taxExclusiveAmount = lineTotal.minus(allowanceTotal).plus(chargeTotal);
  const taxTotal = sum(vatBreakdown.map((b) => b.taxAmount));
  const taxInclusiveAmount = taxExclusiveAmount.plus(taxTotal);
  const prepaidAmount = round2(invoice.prepaidAmount);
  const roundingAmount = round2(invoice.roundingAmount);
  const payableAmount = taxInclusiveAmount.minus(prepaidAmount).plus(roundingAmount);

  const totals: InvoiceTotals = {
    lineTotal,
    allowanceTotal,
    chargeTotal,
    taxExclusiveAmount,
    taxTotal,
    taxInclusiveAmount,
    prepaidAmount,
    roundingAmount,
    payableAmount,
  };

  return { ...invoice, lines, allowances, charges, vatBreakdown, totals };
}
