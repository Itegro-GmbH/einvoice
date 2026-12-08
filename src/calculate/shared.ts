/** Helpers shared by the net (`calculate.ts`) and the gross (`gross.ts`) calculation. */
import { HUNDRED, round2, type Decimal } from '../money/index.js';
import { VAT_CATEGORIES, type VatCategory } from '../model/input.js';
import type { AllowanceChargeValue } from '../model/normalized.js';

/** Fixed amount (rounded to cents) or a percentage of `base`, rounded commercially. */
export function resolveAmount(value: AllowanceChargeValue, base: Decimal): Decimal {
  return value.kind === 'amount' ? round2(value.amount) : round2(base.times(value.percent).div(HUNDRED));
}

/** Key for grouping by (category, rate). Decimal.toString() is canonical ("19" == "19.0"). */
function groupKey(category: VatCategory, rate: Decimal): string {
  return `${category}|${rate.toString()}`;
}

/** VAT breakdown groups by (category, rate), created on first access. */
export class Groups<G extends { category: VatCategory; rate: Decimal }> {
  private readonly map = new Map<string, G>();

  constructor(private readonly create: (category: VatCategory, rate: Decimal) => G) {}

  get(category: VatCategory, rate: Decimal): G {
    const key = groupKey(category, rate);
    let g = this.map.get(key);
    if (g === undefined) {
      g = this.create(category, rate);
      this.map.set(key, g);
    }
    return g;
  }

  /** Fixed order: category in code-list order (S, Z, E, AE, K, G, O, L, M), then rate ascending. */
  sorted(): G[] {
    const order = new Map<VatCategory, number>(VAT_CATEGORIES.map((c, i) => [c, i]));
    return [...this.map.values()].sort((a, b) => {
      const byCategory = (order.get(a.category) ?? 0) - (order.get(b.category) ?? 0);
      return byCategory !== 0 ? byCategory : a.rate.comparedTo(b.rate);
    });
  }
}
