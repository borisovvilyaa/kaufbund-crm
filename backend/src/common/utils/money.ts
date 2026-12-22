import { Decimal } from 'decimal.js';

Decimal.set({ precision: 20, rounding: Decimal.ROUND_HALF_UP });

export { Decimal };

export function toDecimal(value: Decimal.Value): Decimal {
  return new Decimal(value);
}

export function money(value: Decimal.Value): Decimal {
  return toDecimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

export function assertNonNegativeMoney(value: Decimal, field = 'amount'): void {
  if (value.isNegative()) {
    throw new Error(`${field} cannot be negative`);
  }
}

export function decimalToString(value: Decimal): string {
  return money(value).toFixed(2);
}
