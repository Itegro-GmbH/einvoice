# Changelog

All notable changes to this project are documented in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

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

[Unreleased]: https://github.com/Itegro-GmbH/einvoice/compare/v0.3.0...HEAD
[0.3.0]: https://github.com/Itegro-GmbH/einvoice/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/Itegro-GmbH/einvoice/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/Itegro-GmbH/einvoice/releases/tag/v0.1.0
