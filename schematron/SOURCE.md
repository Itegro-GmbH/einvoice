# Validation artifacts (Schematron as SEF): origin and versions

All artifacts are versioned dependencies: origin, release tag, date and license are recorded here.
The SEF files are produced with `npm run compile-sef` from the XSLTs kept in this repository and are
committed. They are loaded only through `src/xml-validate/artifacts.ts`. Only the `*.sef.json`
files are part of the published npm package; the XSLT/Schematron sources stay in the repository
for traceability (and, for the EUPL-licensed EN 16931 rules, as the corresponding source code).

As of: 2026-12-10 (Factur-X EXTENDED added in 0.3.1; EN 16931 and XRechnung as of 2026-09-12).

## Overview

| Rule set | Version | Source | License | Files in this repository |
|---|---|---|---|---|
| EN 16931 CII (CEN/TC 434) | Schematron **1.3.16** (release `validation-1.3.16`, 2026-04-13) | [ConnectingEurope/eInvoicing-EN16931](https://github.com/ConnectingEurope/eInvoicing-EN16931/releases/tag/validation-1.3.16), asset `en16931-cii-1.3.16.zip`, path `xslt/EN16931-CII-validation.xslt` | EUPL 1.2 (`../licenses/EUPL-1.2.txt`) | `en16931/EN16931-CII-validation.xslt`, `.sef.json` |
| **XRechnung** CII (KoSIT) | Schematron **2.6.0** for **XRechnung 3.0.2** (release `v2.6.0`, 2026-09-02) | [itplr-kosit/xrechnung-schematron](https://github.com/itplr-kosit/xrechnung-schematron/releases/tag/v2.6.0), asset `xrechnung-3.0.2-schematron-2.6.0.zip`, paths `schematron/cii/XRechnung-CII-validation.{sch,xsl}`, `schematron/common.sch` | Apache 2.0 (`xrechnung/LICENSE-Apache-2.0.txt`) | `xrechnung/XRechnung-CII-validation.xsl`, `.sch`, `common.sch`, `.sef.json` |
| Factur-X / ZUGFeRD **EXTENDED** (FeRD / FNFE-MPE) | Factur-X **1.09.2** / ZUGFeRD 2.5 (release 2026-08-04, effective 2026-09-01; metadata in the header of `FACTUR-X_EXTENDED_codedb.xml`) | [ZUGFeRD/mustangproject](https://github.com/ZUGFeRD/mustangproject/tree/abf4544f4d555b8c42e0c4edf7d6241a1d3da2c3/validator/src/main/resources/xslt/ZF_250) commit `abf4544f4d555b8c42e0c4edf7d6241a1d3da2c3`, path `validator/src/main/resources/xslt/ZF_250/FACTUR-X_EXTENDED{.xslt,_codedb.xml}`; byte-identical (apart from line endings) to the files in Mustang-CLI 2.26.0 (`xslt/ZF_250/`) | Apache 2.0: FeRD, ["Disclaimer and rights of use ZUGFeRD"](https://ferd-net.de/en/ueber-uns/ressourcen-1/veroeffentlichungen/disclaimer-and-rights-of-use-zugferd): "For the use of the ZUGFeRD Technical Artifacts (Schemata and Schematron) the Apache 2.0 license conditions apply." (`facturx-extended/LICENSE-Apache-2.0.txt`) | `facturx-extended/FACTUR-X_EXTENDED.xslt`, `_codedb.xml` (original bytes, CRLF, SHA-256 pinned in `src/xml-validate/facturx-setup.ts`), `.sef.json` |
| Factur-X / ZUGFeRD profiles **BASIC**, **EN16931** | Factur-X **1.09.2** (release 2026-08-04, effective 2026-09-01) | Not stored here, see below | Apache 2.0 (as above); not shipped to keep the package small | none (built on the user's machine) |

Specification identifier for XRechnung (BT-24) that this release expects (`common.sch`,
`$XR-MAJOR-MINOR-VERSION = '3.0'`): `urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0`,
which equals `PROFILE_URNS.xrechnung`.

## Factur-X BASIC and EN 16931 are not part of the repository or the package

The Factur-X / ZUGFeRD Schematron stylesheets are published by FNFE-MPE and FeRD. Up to 0.3.0
this package shipped none of them, because no redistribution license had been found. FeRD states
on its "Disclaimer and rights of use ZUGFeRD" page that the Apache 2.0 license conditions apply to
the ZUGFeRD technical artifacts (Schemata and Schematron); since 0.3.1 the EXTENDED rule set is
therefore committed and packaged (it is the profile whose rules differ most from EN 16931, so
`extended` is always checked). BASIC and EN 16931 (together about 9.5 MB compiled) stay
download-only. `npx einvoice-setup-facturx` (source: `src/xml-validate/facturx-setup.ts`) downloads them
from a pinned commit of that public mirror (mustangproject commit
`abf4544f4d555b8c42e0c4edf7d6241a1d3da2c3`, path `validator/src/main/resources/xslt/ZF_250/`),
verifies the pinned SHA-256 checksum of every file, applies the patches below and compiles them
into `schematron/facturx/` (git-ignored) or the directory named by `EINVOICE_FACTURX_DIR`.
`npm run compile-sef` builds the committed EXTENDED SEF from the committed upstream files with the
same pins, code list inlining and patches (it imports them from `dist/`, so build first).
The version metadata is in the header of each code list (`Factur-X release metadata: Version 1.09.2,
Release date 2026-08-04, Effective date 2026-09-01`).

## Compilation

- Tool: `xslt3` 2.7.0 (SaxonJS), options `-nogo -relocate:on`. Runtime: `saxon-js` 2.7.x.
- **Factur-X code list** (applied by `einvoice-setup-facturx` and, for EXTENDED, `compile-sef`): the stylesheets load their code
  lists with `document('FACTUR-X_<PROFILE>_codedb.xml')`, which needs a base URI at runtime
  (spike finding `XTDE1162`). The code list is embedded before compiling as a string variable
  (`$fxCodedbText`), parsed by `parse-xml()` into `$fxCodedb`, and every `document(...)` call is
  replaced. The compiled files are self-contained (no file access, no base URI).
- **SaxonJS workaround (EXTENDED only):** SaxonJS 2.7 fails at runtime with `XPTY0004` for
  `round(<double>) div xs:decimal(100)`. Affected: the tolerance rules BR-FXEXT-CO-10, -11 and -13
  (4 occurrences). The setup replaces `div xs:decimal(100)` with `div 100` (semantically identical)
  and aborts if the occurrence count is no longer 4.
- **SaxonJS workaround (XRechnung only):** `xr:checkIBAN` computes `xs:integer(<up to 34 digits>) mod 97`;
  SaxonJS 2.7 holds xs:integer as a double (53 bits), so the result is wrong and every valid IBAN
  would trigger BR-DE-19/BR-DE-20 (warning). `scripts/compile-sef.mjs` replaces the expression with an exact
  digit-by-digit mod-97 computation (`fold-left`), mathematically identical.
- SEF files are not byte-reproducible (SaxonJS writes `buildDateTime` plus a checksum) but are functionally identical.
  The `base` URIs inside the committed SEFs point to a temporary directory (`compile-sef.mjs` always compiles from a copy there); they are not used at runtime.

## SEF sizes (as of this compilation)

| SEF | Bytes |
|---|---|
| `en16931/EN16931-CII-validation.sef.json` | 5 024 836 (4 907 KB) |
| `xrechnung/XRechnung-CII-validation.sef.json` | 1 751 380 (1 710 KB) |
| `facturx-extended/FACTUR-X_EXTENDED.sef.json` | 12 915 749 (12 613 KB) |
| Factur-X BASIC / EN16931 (built locally) | about 4.1 MB / 5.3 MB |
