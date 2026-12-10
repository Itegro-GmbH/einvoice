# Changelog

All notable changes to this project are documented in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.3.2] - 2026-12-10

### Changed

- The PDF's recipient block prints the buyer's contact person (`buyer.contact.name`) as
  "z. Hd. …" under the buyer's name. Before, a company buyer's contact was only in the XML.

## [0.3.1] - 2026-12-10

### Added

- The Factur-X / ZUGFeRD **EXTENDED** Schematron (Factur-X 1.09.2, the same rule set as in
  Mustang 2.26.0) ships with the package (`schematron/facturx-extended/`). FeRD publishes the
  ZUGFeRD Schemata and Schematron under the Apache License 2.0 (see `NOTICE`,
  `schematron/SOURCE.md`). `generate()` and `validateXml()` check profile `extended` against it
  without any setup: Schematron errors block, warnings are returned as `SCH-*`.
- Profile `extended` accepts mixed VAT categories: a line not subject to VAT (O, e.g. a
  multi-purpose voucher under § 3 Abs. 15 UStG) next to taxable (S) and exempt (E) lines, with
  the seller's VAT identifier. README section "Profiles" explains what EXTENDED allows and that
  receivers validating strictly as EN 16931 may reject such an invoice.
- Golden fixtures for EXTENDED: S 7 % + O in gross mode with a prepaid amount, S + E, and
  S + O + E with document level allowance and charge.
- Optional cross-check with the Mustang validator (`MUSTANG_JAR=... npx vitest run test/mustang`).

### Changed

- The EN 16931 rules that the official Factur-X EXTENDED rule set leaves out apply only in
  `basic`, `en16931` and `xrechnung`: BR-O-02/03/04, BR-O-11 to BR-O-14, BR-S-10, BR-Z-10,
  BR-AF-10, BR-AG-10 and BR-27. The other profiles behave exactly as before (mixing O with
  other categories is still rejected there).
- In `extended`, the line `ApplicableTradeTax` and the `CategoryTradeTax` of document level
  allowances/charges carry the `ExemptionReason` / `ExemptionReasonCode` of their VAT breakdown
  group (Factur-X rules BR-FXEXT-*-08rev). XML of the other profiles is unchanged.
- PDF: the VAT column shows "n. st." (nicht steuerbar) for category O and "stfr." (steuerfrei)
  for E instead of "0 %". PDFs with O or E lines therefore differ from 0.3.0; all others are
  byte-identical.
- Default exemption reason for category K: "Steuerfreie innergemeinschaftliche Lieferung
  (§ 4 Nr. 1b i. V. m. § 6a UStG)".
- `npx einvoice-setup-facturx` installs only BASIC and EN 16931; `FACTURX_RULE_SETS` lists only
  these two downloaded rule sets.

## [0.3.0] - 2026-12-08

### Added

- Gross prices: `prices: 'gross'` on the invoice input means that every line's `unitPrice` and all
  line and document level allowances/charges include VAT. The library derives the net amounts per
  VAT breakdown group (BT-116 = round(gross / (1 + rate)), BT-117 = gross - BT-116) and distributes
  the line net amounts by the largest remainder, so the total with VAT and the amount due equal the
  sum of the gross amounts to the cent, without a rounding amount. Checked exhaustively for every
  single-line amount from 0.01 to 1000.00 at 19 % and 7 %, and against the official Schematron.
- PDF in gross mode: the line table shows gross unit prices and gross line amounts
  ("Einzelpreis (brutto)", "Betrag (brutto)"); the VAT breakdown is shown as usual.
- Rule `IF-GROSS-001`: in gross mode the totals add up to the gross amounts.
- Gross mode computes the tax per rate as German VAT law does (§ 10 Abs. 1 UStG, UStAE 14.5 Abs. 20:
  round(gross x rate / (100 + rate)), net = gross - tax), proven for every amount up to 1000.00; README
  paragraph "Legal basis (Germany)".
- Optional fields on the calculated model for gross mode: `prices` on the invoice,
  `unitPriceInclVat` and `amountInclVat` on lines, `amountInclVat` on allowances/charges and on
  VAT breakdown entries; `lineColumns` on the view model.

### Changed

- `BR-CO-17` accepts a difference of 0.01 between BT-117 and round(BT-116 x rate / 100) in gross mode
  only (the official EN 16931 rule tolerates 1.00). Net mode is unchanged and still exact; net
  invoices, their XML, their PDF and its document ID are byte-identical to 0.2.0.

## [0.2.0] - 2026-11-29

### Added

- Template option `hideSellerNameWithLogo`: when a logo is given, the page header no longer prints
  the seller name next to it (for logos that already show the company name). The sender line, the
  footer and the XML keep the name. The option is absent by default, so the output and the
  document ID of every existing invoice stay byte-identical.

## [0.1.0] - 2026-10-27

First public release. The library was developed as an internal module and is now published as a
standalone package.

### Added

- `generate()`: invoice data in, `{ xml, pdf, warnings, profile, meta }` out. The PDF is PDF/A-3B
  with the CII XML embedded as `factur-x.xml`; the output is byte-identical for identical input.
- `generateXml()`, `validateXml()`, `extractXml()` and the individual pipeline stages
  (`normalize`, `calculate`, `validate`, `serializeCii`, `toViewModel`, `renderInvoice`, `toPdfA3`).
- Profiles `basic`, `en16931`, `extended` and `xrechnung` (XRechnung 3.0.2, with Leitweg-ID and
  electronic addresses).
- Cent-exact calculation with commercial rounding; more than 100 validation rules reported as
  structured `violations` (`rule`, `path`, `businessTerm`, `message`, `hint`).
- Schematron validation of the generated XML through SaxonJS with the EN 16931 and XRechnung
  rule sets (precompiled, shipped in the package).
- Four PDF templates (`classic`, `modern`, `minimal`, `elegant`) with accent color, logo and
  footer text options.
- `einvoice-setup-facturx` command and `installFacturxRuleSets()` function that download, verify
  (SHA-256) and compile the Factur-X / ZUGFeRD Schematron rule sets on the user's machine.
- Warning `IF-WARN-100` and the `requireAllRuleSets` option for the case that those rule sets
  are not installed.
- ESM build with type declarations; fonts, ICC profile and rule sets are resolved relative to
  the installed package, independent of the working directory.
- Package smoke tests (installed tarball, release URL, Git dependency, Linux containers) and CI
  and release workflows.

### Notes

- License: Apache-2.0. Third-party data files and their licenses are listed in `NOTICE`.
- The Factur-X rule sets are not shipped because their publishers do not grant a redistribution
  license; see the README section "Factur-X rule sets".

[Unreleased]: https://github.com/Itegro-GmbH/einvoice/compare/v0.3.1...HEAD
[0.3.1]: https://github.com/Itegro-GmbH/einvoice/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/Itegro-GmbH/einvoice/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/Itegro-GmbH/einvoice/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/Itegro-GmbH/einvoice/releases/tag/v0.1.0
