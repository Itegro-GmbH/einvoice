/**
 * Profile EXTENDED with mixed VAT categories through the public `generate()`: a taxable line (S)
 * next to a line not subject to VAT (O, multi-purpose voucher under § 3 Abs. 15 UStG) and/or an
 * exempt line (E). The official Factur-X EXTENDED rule set allows this (it has no BR-O-02/11-14),
 * so the invoices generate with zero errors and zero warnings, including the Schematron run
 * against FACTUR-X_EXTENDED (required here, not skipped). The same invoice as EN 16931 is still
 * rejected.
 */
import { describe, expect, it } from 'vitest';
import { extractXml, generate, InvoiceError, type InvoiceInput } from '../../src/index.js';
import { loadFixtures } from '../golden/fixtures.js';

const fixtures = loadFixtures().filter((f) => /^1[678]-extended-/.test(f.name));

describe('extended: mixed categories S + O + E', () => {
  it('the three fixtures exist', () => {
    expect(fixtures.map((f) => f.name)).toEqual(['16-extended-mixed-s-o-gross', '17-extended-s-e', '18-extended-s-o-e']);
  });

  it.each(fixtures.map((f) => [f.name, f] as const))('%s: generate() with zero warnings', async (_name, f) => {
    const r = await generate(f.input, { requireAllRuleSets: true });
    expect(r.profile).toBe('extended');
    expect(r.warnings).toEqual([]);
    expect((await extractXml(r.pdf))?.xml).toBe(r.xml);
  });

  it('S 7 % + O in gross mode: totals equal the gross amounts, the prepaid amount settles the invoice', async () => {
    const f = fixtures.find((x) => x.name.startsWith('16-'))!;
    const { xml } = await generate(f.input, { requireAllRuleSets: true });
    // 4 x 12.90 (7 %) + 40 x 5.00 (O) = 251.60 gross; 51.60 / 1.07 -> 48.22 net, 3.38 VAT.
    expect(xml).toContain('<ram:GrandTotalAmount>251.60</ram:GrandTotalAmount>');
    expect(xml).toContain('<ram:TotalPrepaidAmount>251.60</ram:TotalPrepaidAmount>');
    expect(xml).toContain('<ram:DuePayableAmount>0.00</ram:DuePayableAmount>');
    expect(xml).toContain('<ram:TaxTotalAmount currencyID="EUR">3.38</ram:TaxTotalAmount>');
  });

  it('the same invoice as en16931 is still rejected with BR-O-11 and BR-O-12', async () => {
    const f = fixtures.find((x) => x.name.startsWith('16-'))!;
    const input: InvoiceInput = { ...f.input, profile: 'en16931' };
    const err = await generate(input).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(InvoiceError);
    const rules = (err as InvoiceError).violations.map((v) => v.rule);
    expect(rules).toEqual(expect.arrayContaining(['BR-O-11', 'BR-O-12']));
  });
});
