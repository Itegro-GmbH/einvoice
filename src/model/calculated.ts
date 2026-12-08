/**
 * Result of `calculate()`: the normalized model plus every amount we compute ourselves.
 * All amounts are Decimal with at most 2 decimal places (unit prices stay at up to 4).
 */
import type { Decimal } from '../money/index.js';
import type { VatCategory } from './input.js';
import type {
  NormalizedDocumentAllowanceCharge,
  NormalizedInvoice,
  NormalizedLine,
  NormalizedLineAllowanceCharge,
} from './normalized.js';

export interface CalculatedLineAllowanceCharge extends NormalizedLineAllowanceCharge {
  /** BT-136 / BT-141, resolved amount, 2 decimal places (net, also in gross mode). */
  amount: Decimal;
  /** Gross mode only: the resolved amount including VAT, 2 decimal places, as shown on the PDF. */
  amountInclVat?: Decimal;
}

export interface CalculatedDocumentAllowanceCharge extends NormalizedDocumentAllowanceCharge {
  /** BT-92 / BT-99, resolved amount, 2 decimal places (net, also in gross mode). */
  amount: Decimal;
  /**
   * BT-93 / BT-100, base for percentage allowances/charges (sum of lines of this category/rate).
   * In gross mode the net equivalent of the gross line sum, rounded to 2 decimal places.
   */
  baseAmount: Decimal;
  /** Gross mode only: the resolved amount including VAT, 2 decimal places. */
  amountInclVat?: Decimal;
}

export interface CalculatedLine extends Omit<NormalizedLine, 'allowances' | 'charges'> {
  allowances: CalculatedLineAllowanceCharge[];
  charges: CalculatedLineAllowanceCharge[];
  /**
   * quantity x unitPrice / priceBaseQuantity, unrounded (basis for BT-137/BT-142). "Gross" in the
   * EN 16931 sense of "before line allowances/charges", always without VAT.
   */
  grossAmount: Decimal;
  /** BT-131, line net amount, 2 decimal places. */
  netAmount: Decimal;
  /** Gross mode only: the unit price including VAT as given in the input (`unitPrice` then holds the derived net price BT-146). */
  unitPriceInclVat?: Decimal;
  /** Gross mode only: the line amount including VAT (after line allowances/charges), 2 decimal places. */
  amountInclVat?: Decimal;
}

/** BG-23, VAT breakdown per (category, rate). */
export interface VatBreakdownEntry {
  /** BT-118 */
  category: VatCategory;
  /** BT-119 */
  rate: Decimal;
  /** BT-116 */
  taxableAmount: Decimal;
  /** BT-117 */
  taxAmount: Decimal;
  /** Gross mode only: the group's amount including VAT (BT-116 + BT-117), the sum of its gross inputs. */
  amountInclVat?: Decimal;
}

export interface InvoiceTotals {
  /** BT-106, sum of all line net amounts */
  lineTotal: Decimal;
  /** BT-107, sum of document level allowances */
  allowanceTotal: Decimal;
  /** BT-108, sum of document level charges */
  chargeTotal: Decimal;
  /** BT-109, total invoice amount without VAT */
  taxExclusiveAmount: Decimal;
  /** BT-110, total VAT amount */
  taxTotal: Decimal;
  /** BT-112, total invoice amount with VAT */
  taxInclusiveAmount: Decimal;
  /** BT-113, amount already paid */
  prepaidAmount: Decimal;
  /** BT-114, rounding amount */
  roundingAmount: Decimal;
  /** BT-115, amount due for payment */
  payableAmount: Decimal;
}

export interface CalculatedInvoice extends Omit<NormalizedInvoice, 'lines' | 'allowances' | 'charges'> {
  lines: CalculatedLine[];
  allowances: CalculatedDocumentAllowanceCharge[];
  charges: CalculatedDocumentAllowanceCharge[];
  vatBreakdown: VatBreakdownEntry[];
  totals: InvoiceTotals;
}
