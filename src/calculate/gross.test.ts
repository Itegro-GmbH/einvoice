/**
 * Gross mode (`prices: 'gross'`): the invoice total equals the sum of the gross inputs exactly.
 * Includes the exhaustive check of every single-line amount 0.01 … 1000.00 at 19 % and at 7 %.
 */
import { describe, expect, it } from 'vitest';
import { loadFixture } from '../../test/helpers/fixtures.js';
import type { InvoiceInput, LineInput } from '../model/input.js';
import type { NormalizedInvoice } from '../model/normalized.js';
import { D, HUNDRED, ONE, round2, sum, type Decimal } from '../money/index.js';
import { normalize } from '../normalize/index.js';
import { validate } from '../validate/index.js';
import { calculate } from './calculate.js';
import { distributeCents } from './gross.js';

const base = loadFixture('01-simple-19-en16931');

function grossInvoice(lines: LineInput[], extra: Partial<InvoiceInput> = {}): InvoiceInput {
  return { ...base, prices: 'gross', lines, ...extra };
}

function line(unitPrice: string, rate: number, quantity: number | string = 1, more: Partial<LineInput> = {}): LineInput {
  return { name: 'Position', quantity, unit: 'C62', unitPrice, vat: { category: 'S', rate }, ...more };
}

const fixed2 = (d: Decimal): string => d.toFixed(2);

describe('distributeCents', () => {
  it('rounds to cents and leaves values alone when they already add up', () => {
    expect(distributeCents([D('1.234'), D('2.345')], D('3.58')).map(fixed2)).toEqual(['1.23', '2.35']);
  });

  it('gives a missing cent to the value rounded down the most', () => {
    // 1.004 -> 1.00 (remainder 0.004), 2.003 -> 2.00 (0.003): the cent goes to the first.
    expect(distributeCents([D('1.004'), D('2.003')], D('3.01')).map(fixed2)).toEqual(['1.01', '2.00']);
  });

  it('takes a surplus cent from the value rounded up the most', () => {
    // 1.005 -> 1.01 (-0.005), 2.006 -> 2.01 (-0.004): the cent comes from the first.
    expect(distributeCents([D('1.005'), D('2.006')], D('3.01')).map(fixed2)).toEqual(['1.00', '2.01']);
  });

  it('breaks ties by size, then by position, and is symmetric for negative values', () => {
    expect(distributeCents([D('1.004'), D('5.004')], D('6.01')).map(fixed2)).toEqual(['1.00', '5.01']);
    expect(distributeCents([D('1.004'), D('1.004')], D('2.01')).map(fixed2)).toEqual(['1.01', '1.00']);
    expect(distributeCents([D('-1.004'), D('-5.004')], D('-6.01')).map(fixed2)).toEqual(['-1.00', '-5.01']);
  });

  it('never moves a cent onto a zero value while others exist', () => {
    expect(distributeCents([D(0), D('0.004')], D('0.01')).map(fixed2)).toEqual(['0.00', '0.01']);
  });
});

describe('calculate – gross mode, single line', () => {
  it('10.00 at 19 %: 8.40 net + 1.60 VAT = 10.00 (the naive way gives 8.40 + 1.60 too, 0.03 is the problem)', () => {
    const c = calculate(normalize(grossInvoice([line('10.00', 19)])));
    expect([c.totals.taxExclusiveAmount, c.totals.taxTotal, c.totals.taxInclusiveAmount, c.totals.payableAmount].map(fixed2)).toEqual(['8.40', '1.60', '10.00', '10.00']);
    expect(c.lines[0]!.unitPrice.toString()).toBe('8.4');
    expect(c.lines[0]!.unitPriceInclVat?.toString()).toBe('10');
  });

  it('0.03 at 19 %: net 0.03, VAT 0.00 (naive: 0.03 + 0.01 = 0.04)', () => {
    const c = calculate(normalize(grossInvoice([line('0.03', 19)])));
    expect([c.vatBreakdown[0]!.taxableAmount, c.vatBreakdown[0]!.taxAmount, c.totals.taxInclusiveAmount].map(fixed2)).toEqual(['0.03', '0.00', '0.03']);
    expect(validate(c).violations).toEqual([]);
  });

  it('0.08 at 7 %: net 0.07, VAT 0.01', () => {
    const c = calculate(normalize(grossInvoice([line('0.08', 7)])));
    expect([c.vatBreakdown[0]!.taxableAmount, c.vatBreakdown[0]!.taxAmount, c.totals.taxInclusiveAmount].map(fixed2)).toEqual(['0.07', '0.01', '0.08']);
  });

  // Exhaustive: every amount from 0.01 to 1000.00, at 19 % and at 7 %. The input is normalized once and
  // only the price is swapped, so the 200,000 calculations take a few seconds.
  for (const rate of [19, 7]) {
    it(`every gross amount 0.01 … 1000.00 at ${String(rate)} %: total exact, VAT = gross − net, own validation passes`, () => {
      const template = normalize(grossInvoice([line('1.00', rate)]));
      const f = ONE.plus(D(rate).div(HUNDRED));
      let naiveMismatches = 0;
      const failures: string[] = [];
      for (let cents = 1; cents <= 100_000; cents++) {
        const gross = D(cents).div(100);
        const inv: NormalizedInvoice = { ...template, lines: [{ ...template.lines[0]!, unitPrice: gross }] };
        const c = calculate(inv);
        const b = c.vatBreakdown[0]!;
        const net = round2(gross.div(f));
        const ok =
          c.totals.taxInclusiveAmount.eq(gross) &&
          c.totals.payableAmount.eq(gross) &&
          c.totals.roundingAmount.isZero() &&
          b.taxableAmount.eq(net) &&
          b.taxAmount.eq(gross.minus(net)) &&
          c.lines[0]!.netAmount.eq(net) &&
          validate(c).violations.length === 0;
        if (!ok) failures.push(gross.toFixed(2));
        if (!net.plus(round2(net.times(rate).div(HUNDRED))).eq(gross)) naiveMismatches++;
      }
      expect(failures).toEqual([]);
      // The cases the gross mode exists for (about 16 % at 19 %, about 6.5 % at 7 %).
      expect(naiveMismatches).toBeGreaterThan(rate === 19 ? 15_000 : 6_000);
    }, 120_000);
  }
});

describe('calculate – gross mode, mixed invoices', () => {
  it('several lines, quantities > 1, 7 % and 19 %, a line allowance, a document allowance and charge: totals exact', () => {
    const input = grossInvoice(
      [
        line('3.33', 19, 3),
        line('12.90', 7, 2),
        line('0.03', 19, 7),
        line('49.99', 19, '1.5', { allowances: [{ percent: 10, reason: 'Treue' }] }),
        line('2.20', 7, 4),
      ],
      {
        allowances: [{ percent: 5, reason: 'Rabatt', vat: { category: 'S', rate: 19 } }],
        charges: [{ amount: '4.90', reason: 'Versand', vat: { category: 'S', rate: 7 } }],
      },
    );
    const c = calculate(normalize(input));
    // 9.99 + 25.80 + 0.21 + (74.985 - 7.50 -> 67.49) + 8.80 ; 19 %: 9.99 + 0.21 + 67.49 = 77.69, 5 % = 3.88
    expect(c.lines.map((l) => fixed2(l.amountInclVat!))).toEqual(['9.99', '25.80', '0.21', '67.49', '8.80']);
    const expectedTotal = D('9.99').plus('25.80').plus('0.21').plus('67.49').plus('8.80').minus('3.88').plus('4.90');
    expect(fixed2(c.totals.taxInclusiveAmount)).toBe(fixed2(expectedTotal));
    expect(fixed2(c.totals.payableAmount)).toBe('113.31');
    for (const b of c.vatBreakdown) {
      expect(b.taxableAmount.plus(b.taxAmount).eq(b.amountInclVat!)).toBe(true);
      expect(b.taxAmount.minus(round2(b.taxableAmount.times(b.rate).div(HUNDRED))).abs().lte('0.01')).toBe(true);
    }
    expect(c.totals.taxExclusiveAmount.eq(sum(c.vatBreakdown.map((b) => b.taxableAmount)))).toBe(true);
    expect(validate(c).violations).toEqual([]);
  });

  it('net unit price (BT-146, 4 decimals) is consistent with the line', () => {
    const c = calculate(normalize(grossInvoice([line('3.33', 19, 3), line('49.99', 19, '1.5', { allowances: [{ percent: 10 }] }), line('0.03', 19, 7)])));
    const [plain, withAllowance, small] = c.lines;
    // Without line allowances: derived from BT-131. 9.99 / 1.19 = 8.39496 rounds to 8.39, but the 19 % group
    // (77.69 gross -> 65.29 net) is one cent short and this line has the largest remainder: 8.40 -> 2.80.
    expect([plain!.netAmount.toFixed(2), plain!.unitPrice.toString()]).toEqual(['8.40', '2.8']);
    expect(plain!.quantity.times(plain!.unitPrice).minus(plain!.netAmount).abs().lte('0.00015')).toBe(true);
    expect(small!.quantity.times(small!.unitPrice).minus(small!.netAmount).abs().lte('0.00035')).toBe(true);
    // With a line allowance: the gross price converted on its own (49.99 / 1.19), within 2 cents of the line.
    expect(withAllowance!.unitPrice.toString()).toBe('42.0084');
    const base = withAllowance!.netAmount.plus(sum(withAllowance!.allowances.map((a) => a.amount)));
    expect(withAllowance!.quantity.times(withAllowance!.unitPrice).minus(base).abs().lte('0.02')).toBe(true);
  });

  it('category E (small business, rate 0): net = gross, no VAT', () => {
    const c = calculate(
      normalize(
        grossInvoice([
          { name: 'Leistung', quantity: 3, unit: 'C62', unitPrice: '33.33', vat: { category: 'E', rate: 0, exemptionReason: 'Kein Ausweis von Umsatzsteuer, da Kleinunternehmer gemäß § 19 UStG' } },
        ]),
      ),
    );
    expect([c.totals.taxExclusiveAmount, c.totals.taxTotal, c.totals.taxInclusiveAmount].map(fixed2)).toEqual(['99.99', '0.00', '99.99']);
    expect(c.lines[0]!.unitPrice.toString()).toBe('33.33');
    expect(validate(c).violations).toEqual([]);
  });

  it('mixed categories S 19 %, S 7 % and Z: each group is exact', () => {
    const c = calculate(normalize(grossInvoice([line('0.03', 19), line('0.08', 7), { name: 'Z', quantity: 1, unit: 'C62', unitPrice: '0.05', vat: { category: 'Z', rate: 0 } }])));
    expect(c.vatBreakdown.map((b) => `${b.category} ${b.rate.toString()} ${fixed2(b.taxableAmount)} ${fixed2(b.taxAmount)}`)).toEqual(['S 7 0.07 0.01', 'S 19 0.03 0.00', 'Z 0 0.05 0.00']);
    expect(fixed2(c.totals.taxInclusiveAmount)).toBe('0.16');
    expect(validate(c).violations).toEqual([]);
  });

  it('credit note with negative quantities mirrors the invoice', () => {
    const lines = [line('3.33', 19, 3), line('0.03', 19, 1), line('12.90', 7, 2)];
    const inv = calculate(normalize(grossInvoice(lines)));
    const credit = calculate(normalize(grossInvoice(lines.map((l) => ({ ...l, quantity: -Number(l.quantity) })))));
    expect(credit.lines.map((l) => fixed2(l.netAmount.neg()))).toEqual(inv.lines.map((l) => fixed2(l.netAmount)));
    expect(fixed2(credit.totals.taxInclusiveAmount.neg())).toBe(fixed2(inv.totals.taxInclusiveAmount));
    expect(credit.lines.map((l) => l.unitPrice.toString())).toEqual(inv.lines.map((l) => l.unitPrice.toString()));
  });

  it('a document level charge in a VAT group without lines carries the group itself', () => {
    const c = calculate(normalize(grossInvoice([line('10.00', 19)], { charges: [{ amount: '0.03', reason: 'Gebühr', vat: { category: 'S', rate: 7 } }, { amount: '0.05', reason: 'Gebühr', vat: { category: 'S', rate: 7 } }] })));
    const g7 = c.vatBreakdown.find((b) => b.rate.eq(7))!;
    expect(fixed2(g7.taxableAmount.plus(g7.taxAmount))).toBe('0.08');
    expect(fixed2(c.totals.taxInclusiveAmount)).toBe('10.08');
    expect(validate(c).violations).toEqual([]);
  });

  it('prepaid amount: BT-115 = gross total − prepaid, without a rounding amount', () => {
    const c = calculate(normalize(grossInvoice([line('10.00', 19)], { prepaidAmount: '2.50' })));
    expect([c.totals.taxInclusiveAmount, c.totals.payableAmount, c.totals.roundingAmount].map(fixed2)).toEqual(['10.00', '7.50', '0.00']);
  });

  it('net mode stays the default: `prices: "net"` and no `prices` give the identical result', () => {
    const fixture = loadFixture('02-mixed-7-19-allowance-en16931');
    const implicit = normalize(fixture);
    expect('prices' in implicit).toBe(false);
    expect(normalize({ ...fixture, prices: 'net' })).toEqual(implicit);
    expect(calculate(normalize({ ...fixture, prices: 'net' }))).toEqual(calculate(implicit));
  });
});

describe('calculate – gross mode, tax as German VAT law computes it', () => {
  // § 10 Abs. 1 UStG: the consideration (Entgelt) is everything the recipient pays minus the VAT, so the
  // tax is taken out of the gross amount: VAT = round_half_up(G x rate / (100 + rate)) (19/119, 7/107),
  // stated to the cent and commercially rounded (UStAE 14.5 Abs. 20); net = G - VAT.
  // The library computes net = round(G / (1 + rate / 100)) and VAT = G - net. Both agree for every
  // amount in whole cents: an exact .5 tie would need G x 19 x 2 (resp. G x 7 x 2) in cents to be an odd
  // multiple of 119 (resp. 107), impossible since 119 and 107 are coprime to 200 (and to 19 / 7), and
  // without a tie round(G - x) = G - round(x). The tests prove it for every amount up to 1000.00.
  const lawTax = (gross: Decimal, rate: Decimal): Decimal => round2(gross.times(rate).div(HUNDRED.plus(rate)));

  for (const rate of [19, 7]) {
    it(`every gross amount 0.01 … 1000.00 at ${String(rate)} %: BT-117 = round_half_up(G x ${String(rate)}/${String(100 + rate)}), BT-116 = G − BT-117`, () => {
      const template = normalize(grossInvoice([line('1.00', rate)]));
      const r = D(rate);
      const failures: string[] = [];
      for (let cents = 1; cents <= 100_000; cents++) {
        const gross = D(cents).div(100);
        const c = calculate({ ...template, lines: [{ ...template.lines[0]!, unitPrice: gross }] });
        const b = c.vatBreakdown[0]!;
        const tax = lawTax(gross, r);
        if (!b.taxAmount.eq(tax) || !b.taxableAmount.eq(gross.minus(tax))) failures.push(gross.toFixed(2));
      }
      expect(failures).toEqual([]);
    }, 120_000);
  }

  it('the groups of a mixed invoice (lines, quantities, line and document allowances/charges, 7 % and 19 %)', () => {
    const c = calculate(
      normalize(
        grossInvoice(
          [line('3.33', 19, 3), line('12.90', 7, 2), line('0.03', 19, 7), line('49.99', 19, '1.5', { allowances: [{ percent: 10 }] }), line('2.20', 7, 4)],
          {
            allowances: [{ percent: 5, reason: 'Rabatt', vat: { category: 'S', rate: 19 } }],
            charges: [{ amount: '4.90', reason: 'Versand', vat: { category: 'S', rate: 7 } }],
          },
        ),
      ),
    );
    expect(c.vatBreakdown).toHaveLength(2);
    for (const b of c.vatBreakdown) {
      const g = b.amountInclVat!;
      expect(fixed2(b.taxAmount)).toBe(fixed2(lawTax(g, b.rate)));
      expect(fixed2(b.taxableAmount)).toBe(fixed2(g.minus(lawTax(g, b.rate))));
    }
  });
});

describe('validate – gross mode', () => {
  it('checks the given gross price (BR-27 negative, IF-DEC-001 more than 4 decimals)', () => {
    const neg = validate(calculate(normalize(grossInvoice([line('-1.00', 19)])))).violations.map((v) => v.rule);
    expect(neg).toContain('BR-27');
    const dec = validate(calculate(normalize(grossInvoice([line('1.00005', 19)])))).violations.map((v) => v.rule);
    expect(dec).toContain('IF-DEC-001');
  });

  it('BR-CO-17 tolerates one cent in gross mode only, and IF-GROSS-001 guards the gross total', () => {
    const c = calculate(normalize(grossInvoice([line('0.03', 19)])));
    expect(validate(c).violations).toEqual([]);
    // The same breakdown in net mode is wrong by one cent.
    const asNet = { ...c };
    delete asNet.prices;
    expect(validate(asNet).violations.map((v) => v.rule)).toContain('BR-CO-17');
    // 0.03 instead of 0.00 is two cents off the formula: wrong in gross mode too; the changed total also breaks IF-GROSS-001.
    const b = c.vatBreakdown[0]!;
    const tampered = { ...c, vatBreakdown: [{ ...b, taxAmount: b.taxAmount.plus('0.03') }] };
    expect(validate(tampered).violations.map((v) => v.rule)).toEqual(expect.arrayContaining(['BR-CO-17', 'IF-GROSS-001']));
  });
});
