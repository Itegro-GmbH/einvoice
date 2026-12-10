# @itegro/einvoice

Generate and validate EN 16931 e-invoices in Node.js: **ZUGFeRD / Factur-X** (PDF/A-3B with embedded XML) and **XRechnung** (CII XML). One call turns structured invoice data into a ready-to-send PDF and the matching XML.

```
InvoiceInput -> normalize -> calculate -> validate -> serializeCii -> validateXml (Schematron, SaxonJS)  -> xml
                                                          \-> toViewModel -> renderInvoice (react-pdf) -> toPdfA3 (pdf-lib) -> pdf
```

- Cent-exact calculation (integer/decimal arithmetic, commercial rounding), every sum is computed by the library itself, never trusted from the caller.
- More than 100 validation rules reported in terms of your input (`lines[2].vat.rate`), not as XPath.
- The generated XML is checked against the official Schematron rule sets (EN 16931, XRechnung 3.0.2, Factur-X 1.09.2) with SaxonJS, in-process.
- PDF/A-3B output (verified with veraPDF in the test suite), four templates, optional logo.
- Reproducible: the same input and options give a byte-identical PDF.
- Runs in plain Node.js: no Chromium, no Ghostscript, no JVM, no network access at runtime.

Originally developed for RechnuFix. It is now maintained as a standalone open source library by Itegro GmbH.

## Disclaimer

**This software is not tax or legal advice and gives no guarantee that an invoice is accepted by a tax authority, a recipient or a validation service.** The library implements published standards and checks its output against the official validation rules, but conformance in an individual case is not assured: standards, rule sets and legal requirements change, input data can be wrong in ways no rule detects, and national requirements (for example German VAT law, the GoBD, Peppol or recipient-specific rules) go beyond what is checked here. **You use it at your own risk and are responsible for checking the invoices you create** (content, amounts, VAT treatment, mandatory fields) and for meeting your legal obligations. The software is provided "as is", without warranty of any kind; see sections 7 and 8 of the [Apache License 2.0](LICENSE).

## Contents

- [Installation](#installation) (and [which way should I pick?](#which-way-should-i-pick))
- [Factur-X rule sets](#factur-x-rule-sets)
- [Profiles](#profiles) (and [mixed VAT categories in EXTENDED](#mixed-vat-categories-in-extended))
- [Quick start](#quick-start)
- [API](#api)
- [Input model](#input-model) (and [gross prices](#gross-prices))
- [Templates and options](#templates-and-options)
- [XRechnung](#xrechnung)
- [Errors and warnings](#errors-and-warnings)
- [Reproducibility](#reproducibility)
- [Bundlers and serverless platforms](#bundlers-and-serverless-platforms)
- [Development](#development) | [Contributing](#contributing) | [License](#license) | [Support](#support)

## Installation

Requirements: Node.js 20 or newer (tested on 20, 22 and 24), and React 18 or 19 as a peer dependency (react-pdf needs it; it is installed automatically by npm 7+). The package is ESM only and ships TypeScript declarations.

### 1. From npm (recommended, no login)

```sh
npm install @itegro/einvoice
```

TypeScript users who do not use React elsewhere also need `@types/react` (an optional peer dependency, only for the template types).

### 2. As a Git dependency on the public repository (no login, no registry)

```jsonc
// package.json
{ "dependencies": { "@itegro/einvoice": "github:Itegro-GmbH/einvoice#semver:^0.3.1" } }
```

npm resolves the newest matching `v0.x.y` tag, clones the repository and builds the package on your machine (the `prepare` script runs `tsc`; it needs no network access of its own and no extra tools). The downside: installation takes longer (the repository's dev dependencies are installed to build it, typically 10 to 60 seconds) and needs a complete Node environment with a writable temp directory. Your lockfile pins the exact commit.

### 3. From the release file (no login, no registry, no build)

Every release has the exact tarball from `npm pack` attached:

```jsonc
// package.json
{ "dependencies": { "@itegro/einvoice": "https://github.com/Itegro-GmbH/einvoice/releases/download/v0.3.1/itegro-einvoice-0.3.1.tgz" } }
```

Nothing is built at install time, so this suits slim container images. Your lockfile records the file's integrity hash. Updates are manual: change the URL to the new version.

### Which way should I pick?

| Situation | Recommended | Why |
|---|---|---|
| Local development | npm registry (1) | Normal semver updates, fastest install |
| GitHub Actions (build, test, deploy) | npm registry (1) | Cached by `actions/setup-node` (`cache: npm`); no token needed |
| Vercel with a prebuilt deployment (`vercel build` / `vercel deploy --prebuilt` after installing in CI) | npm registry (1), installed in the CI job | Vercel installs nothing; the traced files come from the CI `node_modules` (see [Next.js on Vercel](#nextjs-and-vercel)) |
| Slim container image, offline or pinned builds | Release file (3) | No build step in the image, an immutable file with a recorded hash |
| You want to test an unreleased commit or branch | Git dependency (2), `github:Itegro-GmbH/einvoice#<branch or sha>` | Builds from source |

## Factur-X rule sets

The package ships the Schematron rule sets for **EN 16931**, **XRechnung** and, since 0.3.1, **Factur-X / ZUGFeRD EXTENDED** (FeRD publishes the ZUGFeRD Schemata and Schematron under the Apache License 2.0; see `NOTICE`). The `extended` profile is therefore always checked against its official rule set, with no setup. The rule sets for the profiles **BASIC and EN 16931** are not shipped, to keep the package small. Install them once with:

```sh
npx einvoice-setup-facturx
```

The command downloads the original stylesheets from a pinned commit of a public mirror, verifies their SHA-256 checksums, applies two documented patches and compiles them with SaxonJS into `schematron/facturx/` inside the installed package (about 20 seconds, needs network access and writes about 9.5 MB). Options: `--dir <path>` (or the environment variable `EINVOICE_FACTURX_DIR`) to choose another directory, `--force` to rebuild. From code: `await installFacturxRuleSets({ dir })`.

### Set it up automatically

If you use the Factur-X profiles `basic` or `en16931`, make the step part of your own install instead of
remembering it. One line in the consuming project's `package.json`:

```json
{
  "scripts": {
    "postinstall": "einvoice-setup-facturx"
  }
}
```

From then on every `npm install` and `npm ci` sets the rule sets up, locally and in CI.
The trade-off is that installing now needs network access: in an offline or sandboxed
install this fails. Pick a directory outside `node_modules` if you reinstall often, so
the files survive and can be cached:

```json
{
  "scripts": {
    "postinstall": "einvoice-setup-facturx --dir .facturx"
  }
}
```

Then set `EINVOICE_FACTURX_DIR=.facturx` in the environment your application runs in.

For CI and images, run it in the build step after `npm ci` (and cache `node_modules/@itegro/einvoice/schematron/facturx`). It is not run automatically on install, because a package should not download and execute things behind your back.

If the rule sets are missing, nothing breaks: the XML is still validated against EN 16931 (the XRechnung profile is complete, it does not use the Factur-X rules, and `extended` uses the shipped EXTENDED rule set). Profiles `basic` and `en16931` add the warning `IF-WARN-100` ("The Schematron rule set FACTURX-... is not installed") to `warnings`. Pass `requireAllRuleSets: true` to `generate()`, `generateXml()` or `validateXml()` to throw a `RuleSetUnavailableError` instead. `validateXml()` reports what it skipped in `result.skipped`.

## Profiles

| Profile | Specification identifier (BT-24) | Schematron run by `generate()` / `validateXml()` |
|---|---|---|
| `basic` | `urn:cen.eu:en16931:2017#compliant#urn:factur-x.eu:1p0:basic` | EN 16931 + Factur-X BASIC (download) |
| `en16931` (default) | `urn:cen.eu:en16931:2017` | EN 16931 + Factur-X EN 16931 (download) |
| `extended` | `urn:cen.eu:en16931:2017#conformant#urn:factur-x.eu:1p0:extended` | Factur-X EXTENDED only (shipped) |
| `xrechnung` | `urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0` | EN 16931 + KoSIT XRechnung |

Schematron errors always block generation; Schematron warnings are returned as `SCH-<rule id>` warnings.

### Mixed VAT categories in EXTENDED

EXTENDED is "EN 16931 **conformant**", not "compliant": the official Factur-X / ZUGFeRD EXTENDED rule set deliberately leaves out some EN 16931 rules. The library applies those rules in `basic`, `en16931` and `xrechnung` only. Compared rule by rule with FACTUR-X_EXTENDED (Factur-X 1.09.2), these are:

| Rule | EN 16931 says | In `extended` |
|---|---|---|
| BR-O-11, BR-O-12, BR-O-13, BR-O-14 | An invoice with category O (not subject to VAT) contains no other category | O may be mixed with S, Z, E, ... |
| BR-O-02, BR-O-03, BR-O-04 | With category O, no seller or buyer VAT identifier | VAT identifiers allowed |
| BR-S-10, BR-Z-10, BR-AF-10, BR-AG-10 | S, Z, L and M carry no VAT exemption reason | not checked |
| BR-27 | The item net price is not negative | negative net prices allowed |

So a German host can issue **one** ZUGFeRD EXTENDED invoice with a taxable line (S, 7 %), a line not subject to VAT (O, for example a multi-purpose voucher under § 3 Abs. 15 UStG) and an exempt line (E, with the legal basis in `exemptionReason`), with the seller's VAT identifier:

```js
const { pdf, warnings } = await generate({
  profile: 'extended',
  prices: 'gross',
  // number, issueDate, deliveryDate, seller (with vatId), buyer, ...
  lines: [
    { name: 'Brotzeitbrettl', quantity: 4, unit: 'piece', unitPrice: '12.90', vat: { category: 'S', rate: 7 } },
    { name: 'Wertmarke', quantity: 40, unit: 'piece', unitPrice: '5.00', vat: { category: 'O' } },
    { name: 'Überlassung Stellfläche', quantity: 1, unit: 'LS', unitPrice: '120.00',
      vat: { category: 'E', exemptionReason: 'Steuerfreie Vermietung von Grundstücken (§ 4 Nr. 12 Satz 1 Buchst. a UStG)' } },
  ],
});
```

In `extended` the line and allowance/charge level tax elements also carry the exemption reason of their VAT breakdown group (rules BR-FXEXT-*-08rev). The PDF shows "n. st." (nicht steuerbar) for O lines and "stfr." (steuerfrei) for E lines in the VAT column.

**Caveat:** such an invoice is valid ZUGFeRD / Factur-X EXTENDED, but it is **not** EN 16931 compliant. A receiver that validates every incoming invoice strictly against EN 16931 (or XRechnung), instead of against the profile named in BT-24, will report BR-O-11 ff. and may reject it. Public-sector recipients require XRechnung, so this does not apply to them; with business partners, check once that their system accepts EXTENDED. The same invoice with `profile: 'en16931'` or `'xrechnung'` is still rejected (BR-O-11, BR-O-12, ...).

## Quick start

```js
import fs from 'node:fs/promises';
import { generate, InvoiceError } from '@itegro/einvoice';

const input = {
  profile: 'en16931', // 'basic' | 'en16931' | 'extended' | 'xrechnung' (default 'en16931')
  number: 'RE-2026-00001',
  issueDate: '2026-09-12',
  dueDate: '2026-09-26',
  deliveryDate: '2026-09-10',
  buyerReference: 'PO-4711',
  seller: {
    name: 'Example Works GmbH',
    address: { street: 'Industriestrasse 12', city: 'Stuttgart', postalCode: '70565', country: 'DE' },
    vatId: 'DE123456789',
    taxNumber: '93815/08152',
    legalRegistration: { id: 'HRB 12345', scheme: '0002' },
    contact: { name: 'Erika Example', phone: '+49 711 123456-0', email: 'billing@example-works.example' },
    electronicAddress: { scheme: 'EM', value: 'billing@example-works.example' },
  },
  buyer: {
    name: 'Sample & Sons KG',
    address: { street: 'Hauptstrasse 1', city: 'Berlin', postalCode: '10115', country: 'DE' },
    vatId: 'DE987654321',
    orderReference: 'PO-2026-77',
  },
  payment: { means: 'transfer', iban: 'DE89370400440532013000', bic: 'COBADEFFXXX', terms: 'Payable within 14 days without deduction.' },
  lines: [
    { name: 'Consulting', quantity: 12, unit: 'hour', unitPrice: '95.00', vat: { category: 'S', rate: 19 } },
    { name: 'Integration package', quantity: 1, unit: 'C62', unitPrice: 2490, vat: { category: 'S', rate: 19 } },
  ],
};

try {
  const { xml, pdf, warnings, meta } = await generate(input, {
    template: { template: 'modern', accentColor: '#1f4e79' },
  });
  await fs.writeFile('RE-2026-00001.pdf', pdf); // PDF/A-3B with the XML embedded as factur-x.xml
  await fs.writeFile('factur-x.xml', xml);
  console.log(meta.pages, 'pages,', meta.pdfBytes, 'bytes,', warnings.length, 'warnings');
} catch (e) {
  if (e instanceof InvoiceError) console.error(e.violations); // see "Errors and warnings"
  else throw e;
}
```

`generate()` resolves to `{ xml: string, pdf: Uint8Array, warnings: Warning[], profile, meta }`. `meta` holds `{ pages, xmlBytes, pdfBytes, durationMs: { validate, serialize, schematron, render, pdfa } }`.

## API

All functions are exported from the package root (`import { ... } from '@itegro/einvoice'`).

| Function | Purpose |
|---|---|
| `generate(input, options?)` | Input to `{ xml, pdf, warnings, profile, meta }`. Runs Schematron on the XML; veraPDF is not run (it is a Java tool used in the tests). |
| `generateXml(input, options?)` | Input to `{ xml, warnings, profile }`, no PDF. |
| `validateXml(xml, profile, options?)` | Schematron validation of any CII XML: `{ errors, warnings, skipped }` of `SvrlFinding` (`rule`, `flag`, `location`, `text`, `source`). Throws on malformed XML. |
| `extractXml(pdf)` | Reads the embedded XML (`factur-x.xml`, `zugferd-invoice.xml`, `xrechnung.xml`) from a PDF: `{ xml, filename } \| null`. |
| `normalize(input)` / `calculate(normalized)` / `validate(calculated)` / `assertValid(calculated)` | The pipeline stages. `validate` returns `{ violations, warnings }`; `assertValid` throws `InvoiceError`. |
| `serializeCii(calculated)` | `CalculatedInvoice` to CII D16B XML (deterministic). |
| `toViewModel(calculated, options?)` / `renderInvoice(viewModel, { template, watermark? })` / `toPdfA3(basePdf, options)` | Rendering stages, for example for a preview without PDF/A. |
| `parseInvoiceInput(input)`, `InvoiceInputSchema`, `TemplateOptionsSchema`, `parseTemplateOptions` | Zod 4 schemas for input and template options. |
| `installFacturxRuleSets(options?)` | Programmatic form of `npx einvoice-setup-facturx`. |
| `RULES`, `findRule(id)` | Catalog of validation rules with descriptions. |
| `Decimal`, `D`, `round2`, `toFixed2`, `fromInput` | The decimal helpers used for money. |
| `preloadAll()` | Loads all installed rule sets into memory (for a serverless warm start). |

Options of `generate(input, options)`:

```ts
interface GenerateOptions {
  template?: TemplateOptionsInput;   // see "Templates and options"
  watermark?: string;                // diagonal text on every page, e.g. 'TEST'
  skipXmlValidation?: boolean;       // skip Schematron (default false)
  requireAllRuleSets?: boolean;      // throw if a Factur-X rule set is missing (default false)
  createdAt?: Date;                  // PDF creation time; default: issueDate 00:00:00 UTC (reproducible)
}
```

Signatures of the main functions:

```ts
generate(input: unknown, options?: GenerateOptions): Promise<GenerateResult>
generateXml(input: unknown, options?: GenerateXmlOptions): Promise<GenerateXmlResult>
validateXml(xml: string, profile: Profile, options?: { requireAllRuleSets?: boolean }): Promise<XmlValidationResult>
extractXml(pdf: Uint8Array): Promise<{ xml: string; filename: string } | null>
```

Example: validate an XML you received, and read the XML out of a PDF:

```js
import fs from 'node:fs/promises';
import { extractXml, validateXml } from '@itegro/einvoice';

const embedded = await extractXml(await fs.readFile('incoming.pdf'));
if (embedded) {
  const { errors, warnings, skipped } = await validateXml(embedded.xml, 'en16931');
  console.log(errors.length, 'errors,', warnings.length, 'warnings, skipped:', skipped);
}
```

## Input model

`InvoiceInput` is plain JSON, phrased in business terms. The mapping to EN 16931 code lists happens in `normalize()`. Unknown keys are rejected. Main fields:

| Field | Notes |
|---|---|
| `profile` | `basic`, `en16931` (default), `extended`, `xrechnung` |
| `number`, `issueDate` (`YYYY-MM-DD`), `dueDate`, `currency` (default `EUR`) | |
| `type` | `invoice` / `380` (default), `credit-note` / `381`, `correction` / `384` (then `precedingInvoices` is expected) |
| `prices` | `net` (default): `unitPrice` and allowance/charge amounts are net. `gross`: they include VAT, see [Gross prices](#gross-prices) |
| `deliveryDate` or `delivery`, `periodStart` / `periodEnd` | Without a delivery date or period you get warning `IF-WARN-002` (German VAT law, Section 14 UStG) |
| `seller`, `buyer` | `name`, `address`, `vatId`, `taxNumber` (seller), `legalRegistration`, `contact`, `electronicAddress`, `orderReference` (buyer) |
| `payment` | `means`: `transfer`, `sepa-direct-debit`, `card`, `cash` or a UNTDID 4461 code; `iban`, `bic`, `accountHolder`, `terms`, `reference`, direct debit fields |
| `lines[]` | `name`, `quantity`, `unit` (alias like `hour`, `piece`, or a UN/ECE Rec. 20 code like `HUR`), `unitPrice` (up to 4 decimals; net, or including VAT with `prices: 'gross'`), `priceBaseQuantity`, `vat: { category, rate }`, line `allowances` / `charges` |
| `allowances`, `charges` | Document level, each with a `vat` category |
| `prepaidAmount`, `roundingAmount`, `notes`, `buyerReference` | |

Amounts and quantities may be numbers or strings (`'95.00'`); use strings for exact decimals. VAT categories: `S`, `Z`, `E`, `AE` (reverse charge), `K` (intra-community), `G`, `O`, `L`, `M`. The full types are in `dist/model/input.d.ts` (`InvoiceInput`, `LineInput`, `PartyInput`, ...).

### Gross prices

Shops, restaurants and booking systems usually know the price including VAT. Converting it to net
and adding the VAT back does not always give the same amount: with net = round(gross / 1.19) and
VAT = round(net x 0.19), about 16 % of the amounts between 0.01 and 1000.00 come back one cent off at
19 % (about 6.5 % at 7 %); 0.03 becomes 0.04. Set `prices: 'gross'` and pass the prices as they are:

```js
const { xml, pdf } = await generate({
  ...input,
  prices: 'gross',
  lines: [
    { name: 'Menu', quantity: 1, unit: 'piece', unitPrice: '10.00', vat: { category: 'S', rate: 19 } },
  ],
});
// Net 8.40 + VAT 1.60 = total 10.00 (BT-109, BT-110, BT-112); amount due 10.00, no rounding amount.
```

What `prices: 'gross'` means and does:

- **Everything on the document is gross**: every line's `unitPrice`, line allowances/charges and document level allowances/charges include VAT (percentages apply to gross amounts). The mode is a document setting, not a line setting, because the net amount of a VAT breakdown group is derived from the group's gross total; a group mixing net and gross lines would have no single correct way to round. Net mode (the default) is unchanged, byte for byte.
- **Per VAT breakdown group** (category and rate): gross = sum of the gross line amounts minus allowances plus charges; taxable amount BT-116 = round(gross / (1 + rate)); VAT BT-117 = gross - BT-116. So the total with VAT (BT-112) and the amount due (BT-115, before a prepaid amount) are exactly the sum of your gross amounts.
- **Line net amounts** (BT-131) are distributed so that they add up exactly to the group's net amount: each starts at round(line gross / (1 + rate)); a missing or surplus cent goes to the line that was rounded down (or up) the most, ties to the larger line, then the earlier one. Deterministic, and mirrored for negative quantities.
- **Net unit price** (BT-146, up to 4 decimals): derived from the line amount (quantity x BT-146 matches BT-131), or, for lines with line allowances/charges or a quantity below the price base quantity, the gross price divided by (1 + rate). Document level allowances/charges are converted to net amounts of their own VAT group.
- **BR-CO-17**: BT-117 can differ from round(BT-116 x rate) by one cent (0.03 gross at 19 %: net 0.03, VAT 0.00). The official EN 16931 Schematron accepts this; its test tolerates a difference of 1 (one currency unit, not one cent). The library's own check stays strict: one cent, and only in gross mode. `IF-GROSS-001` checks that the totals still add up to the gross amounts.
- **PDF**: the line table shows the gross unit price and the gross line amount under the headings "Einzelpreis (brutto)" and "Betrag (brutto)", document level allowances/charges with their gross amounts; the totals block shows the net total and the VAT per rate as usual.
- **XRechnung, large quantities**: the XRechnung rule set recomputes BT-131 from quantity x BT-146 with a tolerance of 0.02 (PEPPOL-EN16931-R120, a warning). A 4-decimal net price cannot always meet it for very large quantities at small prices (1500 x 0.45 gross); you then get the warning `SCH-PEPPOL-EN16931-R120`, not an error. A price per 100 units (`priceBaseQuantity: 100`) avoids it.

**Legal basis (Germany).** Under § 10 Abs. 1 UStG the tax is computed from the consideration actually paid: the Entgelt is everything the recipient pays minus the VAT. The tax is determined per rate, to the cent and commercially rounded (UStAE 14.5 Abs. 20), which is exactly what gross mode does: per rate, VAT = round(gross x rate / (100 + rate)) (19/119, 7/107) and net = gross - VAT (for amounts in whole cents this is identical to the formula above, see the tests). The invoice states per rate the net amount (Entgelt), the rate and the tax amount (§ 14 Abs. 4 Nr. 7 and 8 UStG), both in the structured part (VAT breakdown BG-23) and on the PDF. The EN 16931 model is net-based; its rule BR-CO-17 (official tolerance: one currency unit) accepts the difference of at most one cent to round(net x rate). The BMF letter of 15.10.2026 names exactly this rounding conflict for invoices with gross prices and allows, until 31.12.2027, totals per rate in the structured part with the lines in an embedded annex. This library does not need that relief: its structured part carries full lines that add up exactly. This is not tax advice; check your invoices with your tax advisor (see the [Disclaimer](#disclaimer)).

## Templates and options

```ts
{
  template: 'classic' | 'modern' | 'minimal' | 'elegant',  // default 'classic'
  accentColor: '#rrggbb',                                   // default '#1f4e79'
  logo?: { data: Uint8Array | string /* base64 */, mime: 'image/png' | 'image/jpeg' },  // up to 2 MB; no SVG, no CMYK JPEG
  footerText?: string,                                      // up to 500 characters, below the master data
  hideSellerNameWithLogo?: boolean,                         // with a logo: no seller name next to it in the header (sender line, footer and XML keep it)
  pageSize: 'A4',
  showPaymentQr: false,                                     // reserved, currently without effect
}
```

| Template | Look |
|---|---|
| `classic` | Standard business letter per DIN 5008 in black and gray; the accent color only on the table header line |
| `modern` | Accent color as header bar and table header, compact footer |
| `minimal` | Generous white space, hairlines only, accent color only on the amount due |
| `elegant` | Serif typeface (PT Serif) for headings and totals, a fine double line |

`TEMPLATE_NAMES` and `TEMPLATE_DESCRIPTIONS` list them in code. Unknown option keys are rejected (`IF-TEMPLATE-001`, path `template.<field>`); a bad logo gives `IF-TEMPLATE-002`.

**Language of the PDF:** the text printed on the invoice (labels, payment terms heading, VAT notes) is German and cannot be changed in this version. The API, error messages, warnings and documentation are English. Invoice content (names, line texts, notes) is whatever you pass in.

## XRechnung

Set `profile: 'xrechnung'` for XRechnung 3.0.2 (CII). The specification identifier (BT-24) is `urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0`. In practice you need:

- **Leitweg-ID** (the routing ID of German public-sector recipients) in `buyerReference` (BT-10), for example `04011000-12345-03`. It is mandatory for XRechnung (BR-DE-15).
- **Electronic addresses** (BT-34 seller, BT-49 buyer) in `electronicAddress: { scheme, value }`. Schemes come from the EAS code list: `EM` (email), `0204` (Leitweg-ID), `9930` (German VAT identifier), and so on.
- A **seller contact** (name, phone, email) and the payment details (BR-DE rules).

The embedded XML file is named `factur-x.xml` in all profiles. Validation uses the EN 16931 and the KoSIT XRechnung rule sets. If your recipient runs its own validator (a portal, the KoSIT validator), run your sample invoices through it once before going live.

## Errors and warnings

Input problems are reported **before** any XML is built, in your terms, as an `InvoiceError` with a `violations` array:

```js
import { generate, InvoiceError } from '@itegro/einvoice';

try {
  await generate({ ...input, buyer: { ...input.buyer, address: { street: '1 High Street', city: 'Dublin', postalCode: 'D02', country: 'IE' } },
                   lines: [{ name: 'Consulting', quantity: 10, unit: 'hour', unitPrice: '120.00', vat: { category: 'AE' } }] });
} catch (e) {
  if (e instanceof InvoiceError) console.log(e.violations);
}
// [
//   {
//     rule: 'BR-AE-02',
//     path: 'buyer.vatId',
//     businessTerm: 'BT-48',
//     message: 'For reverse charge, the VAT identifier of the recipient is required.',
//     hint: 'Provide buyer.vatId (e.g. "ATU12345678"); alternatively buyer.legalRegistration.id (legal registration number, BT-47).'
//   }
// ]
```

Each violation has `rule`, `path` (a path in your input, never an XPath), `message` with concrete values, optionally `businessTerm` and `hint`. Rule namespaces: `BR-*` (EN 16931), `BR-DE-*` (XRechnung), `IF-SCHEMA-*` (input structure), `IF-NORM-*` (normalization), `IF-PROFILE-*`, `IF-PAY-*`, `IF-GROSS-*` (gross mode), `IF-TEMPLATE-*`. A Schematron error on the generated XML should never happen; if it does it is thrown with the Schematron rule ID and the hint "Internal serialization error, please report this".

**Warnings** (`warnings: Warning[]`, `{ code, path, businessTerm?, message, hint?, xpath? }`) never prevent generation: `IF-WARN-*` for questionable content (for example a missing delivery date, `IF-WARN-002`), `IF-WARN-100` for a missing Factur-X rule set, and `SCH-<rule id>` for Schematron warnings. `path` is always an input path or `''` for the invoice as a whole.

## Reproducibility

`generate()` is deterministic: the PDF creation time defaults to `issueDate` 00:00:00 UTC (override with `createdAt`), the PDF trailer ID is a hash over the XML, the template options and the template version, and no random values or current time enter the output. The same input, options and package version produce a byte-identical PDF, which supports archiving requirements. The exact bytes also depend on the versions of `@react-pdf/renderer`, `pdf-lib` and on the zlib build of the Node.js binary (the compressed streams can differ between a macOS and a Linux Node build while the decompressed content is identical).

## Bundlers and serverless platforms

At runtime the library reads three groups of files from its own package directory: fonts (`assets/fonts`), the ICC color profile (`assets/icc`) and the compiled Schematron rule sets (`schematron/**/*.sef.json`, about 20 MB, plus about 9.5 MB if you installed the Factur-X BASIC and EN 16931 rule sets). The location is derived from the module's own URL (`import.meta.url`), **not** from the working directory, so it works from any directory. What can break it is a bundler that inlines the package into one file: then `import.meta.url` points at the bundle and the data files are gone. So:

- **Do not bundle the package; keep it external** and make sure `node_modules/@itegro/einvoice/{assets,schematron}` is deployed with your app.
- Plain Node.js servers, Docker images and `npm install` based deployments need nothing special.
- esbuild / tsup / webpack: mark `@itegro/einvoice` as external (`--packages=external`, `externals`).

### Next.js and Vercel

Tell the file tracer to copy the package's data files (**required**: the tracer cannot see paths that are computed at runtime) and keep the package external (recommended, so no bundler can rewrite its module paths):

```js
// next.config.js
module.exports = {
  serverExternalPackages: ['@itegro/einvoice'],
  outputFileTracingIncludes: {
    // route globs -> files relative to the project root
    '/api/invoices/*': ['./node_modules/@itegro/einvoice/{assets,schematron}/**/*'],
  },
};
```

Adjust the route glob to the route handlers that call the library. This was verified with Next.js 16.4 (Turbopack, `output: 'standalone'`): the standalone output, started from a different directory, generated an invoice with the settings above, and failed with `ENOENT ... assets/fonts/DejaVuSans.ttf` without `outputFileTracingIncludes`. With `output: 'standalone'` the included files end up in `.next/standalone/node_modules/...`. `@react-pdf/renderer` is already on Next.js' default list of external packages. The functions need the Node.js runtime (not the Edge runtime) and enough memory (SaxonJS parses a rule set of up to 13 MB on first use; a measurement with the `en16931` profile showed a resident set size of about 200 MB after the first invoice, so give the function at least 512 MB; expect a cold start of a few seconds). Call `preloadAll()` at module scope to pay that cost at start instead of on the first request.

**Prebuilt deployments:** if you build in CI and ship the result with `vercel deploy --prebuilt`, Vercel installs no dependencies, so everything must be in the build output. That is what `outputFileTracingIncludes` does: run `npm ci` and (if you use the profiles `basic` or `en16931`) `npx einvoice-setup-facturx` in the CI job **before** `vercel build`, so the files exist when the tracer runs.

## Development

```sh
git clone https://github.com/Itegro-GmbH/einvoice.git && cd einvoice
npm ci                 # installs and builds (the prepare script runs tsc)
npm run typecheck && npm run lint
npm run setup:verapdf  # veraPDF CLI into tools/verapdf (needs Java 11+), used by the PDF/A tests
npm test               # unit, golden, corpus, property, determinism, PDF/A and visual tests
npm run build          # dist/
npm run smoke          # pack the tarball and install it into empty directories (tarball, URL, Git)
npm run smoke:docker   # the same inside a throw-away node:24-slim container
```

The first `npm test` downloads and compiles the Factur-X BASIC and EN 16931 rule sets (needs network) into `schematron/facturx/`; later runs reuse them. The optional cross-check with the Mustang validator runs with `MUSTANG_JAR=/path/to/Mustang-CLI-2.26.0.jar npx vitest run test/mustang` (Java 11+); without `MUSTANG_JAR` it is skipped. Without veraPDF the PDF/A suite skips itself unless `VERAPDF_REQUIRED=1`. Golden XML is updated with `UPDATE_GOLDEN=1 npx vitest run test/golden`, the visual reference images with `UPDATE_SNAPSHOTS=1 npx vitest run test/visual`.

| Path | Content |
|---|---|
| `src/model`, `src/normalize`, `src/calculate`, `src/validate` | Input schema (Zod), aliases to codes, sums (Decimal, commercial rounding), rule catalog |
| `src/serialize/cii` | CII serializer in Factur-X XSD element order |
| `src/xml-validate`, `schematron/` | SaxonJS Schematron, precompiled rule sets and their sources, Factur-X setup |
| `src/render` | View model, formatting, templates, fonts |
| `src/pdfa` | PDF/A-3B post-processing, `extractXml` |
| `assets/` | Fonts (DejaVu Sans, PT Serif), sRGB ICC profile |
| `test/` | Golden files, example corpus, property tests, veraPDF, visual snapshots |
| `scripts/` | Build helpers, `smoke/` (package smoke tests), `compile-sef.mjs` |

Releases are cut from tags: `vX.Y.Z` on `main` runs `.github/workflows/release.yml` (checks, then GitHub release with the tarball, then npm publication with provenance).

## Contributing

Issues and pull requests are welcome at https://github.com/Itegro-GmbH/einvoice. Please run `npm run typecheck`, `npm run lint` and `npm test` before opening a pull request, keep code, comments and tests in English, and add or update tests for behavior changes. By submitting a contribution you agree that it is licensed under the Apache License 2.0 (section 5 of the license). Please do not include real invoice data in issues.

## License

Apache License 2.0, see [LICENSE](LICENSE) and [NOTICE](NOTICE). The package also contains third-party fonts, a color profile and compiled Schematron rule sets under their own licenses (OFL, Bitstream Vera, CC0, EUPL 1.2, Apache 2.0); they are listed in [NOTICE](NOTICE). Dependencies keep their own licenses; note that `saxon-js` is distributed under Saxonica's own license (see its `LICENSE.txt`).

## Support

Questions and feedback: support@itegro-gmbh.de, or open an issue on GitHub. This is a community-supported library; there is no service-level agreement.
