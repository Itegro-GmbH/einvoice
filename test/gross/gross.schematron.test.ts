/**
 * Gross mode (`prices: 'gross'`) against the official Schematron rule sets: a representative sample
 * of single-line invoices (every amount the naive net + VAT conversion gets wrong up to 5.00, the
 * known problem cases, and a spread up to 1000.00, at 19 % and at 7 %), mixed invoices, category E,
 * a credit note and XRechnung. Every one: 0 Schematron errors, 0 Schematron warnings, and the
 * amount due equals the gross input.
 */
import { describe, expect, it } from 'vitest';
import { generateXml, type InvoiceInput, type LineInput } from '../../src/index.js';
import { D, HUNDRED, ONE, round2 } from '../../src/money/index.js';
import { loadFixture } from '../helpers/fixtures.js';

const en16931 = loadFixture('01-simple-19-en16931');
const xrechnung = loadFixture('09-xrechnung');

const line = (unitPrice: string, rate: number, quantity: number | string = 1, more: Partial<LineInput> = {}): LineInput => ({
  name: 'Position',
  quantity,
  unit: 'C62',
  unitPrice,
  vat: { category: 'S', rate },
  ...more,
});

/** Amounts (in cents) where net = round(G / f), VAT = round(net x rate) does not give G back. */
function naiveMismatches(rate: number, fromCents: number, toCents: number): number[] {
  const f = ONE.plus(D(rate).div(HUNDRED));
  const out: number[] = [];
  for (let c = fromCents; c <= toCents; c++) {
    const g = D(c).div(100);
    const net = round2(g.div(f));
    if (!net.plus(round2(net.times(rate).div(HUNDRED))).eq(g)) out.push(c);
  }
  return out;
}

function sample(rate: number): string[] {
  const cents = new Set<number>([1, 2, 3, 8, 9, 1000, 100_000, ...naiveMismatches(rate, 1, 500)]);
  // A deterministic spread across the whole range: every 997th cent up to 1000.00.
  for (let c = 501; c <= 100_000; c += 997) cents.add(c);
  return [...cents].sort((a, b) => a - b).map((c) => D(c).div(100).toFixed(2));
}

async function expectClean(input: InvoiceInput, expectedPayable: string): Promise<void> {
  const { xml, warnings } = await generateXml(input); // runs the Schematron and throws on an error
  expect(warnings.filter((w) => w.code.startsWith('SCH-'))).toEqual([]);
  expect(xml).toContain(`<ram:DuePayableAmount>${expectedPayable}</ram:DuePayableAmount>`);
  expect(xml).toContain(`<ram:GrandTotalAmount>${expectedPayable}</ram:GrandTotalAmount>`);
  expect(xml).not.toContain('<ram:RoundingAmount>');
}

describe('gross mode against Schematron (EN 16931 + Factur-X EN16931)', () => {
  for (const rate of [19, 7]) {
    const amounts = sample(rate);
    it(`${String(amounts.length)} single-line invoices at ${String(rate)} % (incl. every naive mismatch up to 5.00): 0 errors, total exact`, async () => {
      expect(amounts).toContain('0.03');
      for (const amount of amounts) {
        await expectClean({ ...en16931, prices: 'gross', lines: [line(amount, rate)] }, amount);
      }
    }, 300_000);
  }

  it('mixed invoice: quantities > 1, 7 % and 19 %, line allowance, document allowance and charge', async () => {
    await expectClean(
      {
        ...en16931,
        prices: 'gross',
        lines: [line('3.33', 19, 3), line('12.90', 7, 2), line('0.03', 19, 7), line('49.99', 19, '1.5', { allowances: [{ percent: 10, reason: 'Treue' }] }), line('2.20', 7, 4)],
        allowances: [{ percent: 5, reason: 'Rabatt', vat: { category: 'S', rate: 19 } }],
        charges: [{ amount: '4.90', reason: 'Versand', vat: { category: 'S', rate: 7 } }],
      },
      '113.31',
    );
  });

  it('category E (small business) and a credit note with negative quantities', async () => {
    const e = loadFixture('05-small-business-e');
    await expectClean({ ...e, prices: 'gross', lines: [{ ...e.lines[0]!, quantity: 3, unitPrice: '33.33' }] }, '99.99');
    await expectClean({ ...en16931, prices: 'gross', lines: [line('3.33', 19, -3), line('0.08', 7, -1)] }, '-10.07');
  });
});

describe('gross mode against Schematron (EN 16931 + XRechnung 3.0.2)', () => {
  it('known problem amounts and a mixed invoice: 0 errors, 0 warnings (incl. PEPPOL-EN16931-R120 line consistency)', async () => {
    for (const [amount, rate] of [['0.03', 19], ['0.09', 19], ['0.08', 7], ['10.00', 19], ['999.99', 7]] as const) {
      await expectClean({ ...xrechnung, prices: 'gross', lines: [line(amount, rate)] }, amount);
    }
    await expectClean(
      {
        ...xrechnung,
        prices: 'gross',
        lines: [line('98.00', 19, '16.5'), line('12.90', 7, 2), line('49.99', 19, 2, { allowances: [{ percent: 10, reason: 'Treue' }] })],
        allowances: [{ percent: 3, reason: 'Rahmenvertrag', vat: { category: 'S', rate: 19 } }],
      },
      // 1617.00 + 25.80 + (99.98 - 10.00 = 89.98) - 3 % of 1706.98 (51.21)
      '1681.57',
    );
  });

  it('known limitation: a large quantity at a small price gets the warning PEPPOL-EN16931-R120, never an error', async () => {
    // 1500 x 0.45 gross = 675.00 -> BT-131 567.23; a 4-decimal net price (0.3782) gives 567.30, 7 cents off
    // (the rule's slack is 0.02). The invoice is valid; a price per 100 units (priceBaseQuantity) avoids it.
    const { warnings } = await generateXml({ ...xrechnung, prices: 'gross', lines: [line('0.45', 19, 1500)] });
    expect(warnings.map((w) => w.code)).toEqual(['SCH-PEPPOL-EN16931-R120']);
    await expectClean({ ...xrechnung, prices: 'gross', lines: [line('45.00', 19, 1500, { priceBaseQuantity: 100 })] }, '675.00');
});
});
