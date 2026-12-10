/**
 * Independent cross-check with the Mustang CLI (opt-in, `MUSTANG_JAR=/path/to/Mustang-CLI-2.26.0.jar
 * npx vitest run test/mustang`): every EXTENDED golden fixture, generated through `generate()`,
 * is valid for Mustang (PDF/A-3B, XML schema, FACTUR-X_EXTENDED Schematron) with no error and no
 * warning. Covers the mixed S + O + E invoices, which the EN 16931 rule set would reject.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { generate } from '../../src/index.js';
import { loadFixtures } from '../golden/fixtures.js';
import { MUSTANG_SKIP_MESSAGE, mustangAvailable, validateWithMustang } from '../helpers/mustang.js';

const available = mustangAvailable();
const dir = available ? fs.mkdtempSync(path.join(os.tmpdir(), 'einvoice-mustang-')) : '';
const fixtures = loadFixtures().filter((f) => f.profile === 'extended');

afterAll(() => {
  if (dir !== '') fs.rmSync(dir, { recursive: true, force: true });
});

describe.skipIf(!available)('Mustang CLI: EXTENDED fixtures are valid without warnings', () => {
  it.each(fixtures.map((f) => [f.name, f] as const))('%s', async (name, f) => {
    const { pdf } = await generate(f.input, { requireAllRuleSets: true });
    const file = path.join(dir, `${name}.pdf`);
    fs.writeFileSync(file, pdf);
    const r = validateWithMustang(file);
    expect({ errors: r.errors, warnings: r.warnings }).toEqual({ errors: [], warnings: [] });
    expect(r.xmlStatus).toBe('valid');
    expect(r.status).toBe('valid');
  });
});

if (!available) {
  describe('Mustang CLI', () => {
    it.skip(MUSTANG_SKIP_MESSAGE, () => undefined);
  });
}
