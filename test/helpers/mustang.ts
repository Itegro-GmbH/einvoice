/**
 * Mustang CLI (https://github.com/ZUGFeRD/mustangproject, Java) as an independent second validator
 * for tests: PDF/A, XML schema and the Factur-X/ZUGFeRD Schematron as Mustang bundles them. Opt-in:
 * set `MUSTANG_JAR` to the path of a `Mustang-CLI-<version>.jar` (Java 11+). Nothing is downloaded.
 */
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';

export const MUSTANG_JAR = process.env['MUSTANG_JAR'] ?? '';

export function mustangAvailable(): boolean {
  return MUSTANG_JAR !== '' && fs.existsSync(MUSTANG_JAR);
}

export const MUSTANG_SKIP_MESSAGE = 'MUSTANG_JAR is not set (path to Mustang-CLI-<version>.jar). Test skipped';

export interface MustangResult {
  /** `<summary status>` of the whole report: `valid` or `invalid`. */
  status: string;
  /** `<summary status>` of the XML part. */
  xmlStatus: string;
  /** Text of every `<error>` and `<warning>` message (notices are suppressed with --no-notices). */
  errors: string[];
  warnings: string[];
  report: string;
}

const messages = (report: string, tag: 'error' | 'warning'): string[] =>
  [...report.matchAll(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, 'g'))].map((m) => (m[1] ?? '').replace(/\s+/g, ' ').trim());

/** Validates one PDF (or XML) file with `--action validate --no-notices`. */
export function validateWithMustang(file: string): MustangResult {
  const r = spawnSync('java', ['-jar', MUSTANG_JAR, '--disable-file-logging', '--action', 'validate', '--no-notices', '--source', file], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const report = r.stdout ?? '';
  if (!report.includes('<validation')) throw new Error(`Mustang produced no report (exit ${String(r.status)}): ${r.stderr}`);
  const xmlPart = /<xml>([\s\S]*?)<\/xml>/.exec(report)?.[1] ?? '';
  return {
    status: /<summary status="([a-z]+)"\/>\s*<\/validation>/.exec(report)?.[1] ?? '',
    xmlStatus: /<summary status="([a-z]+)"\/>/.exec(xmlPart)?.[1] ?? '',
    errors: messages(report, 'error'),
    warnings: messages(report, 'warning'),
    report,
  };
}
