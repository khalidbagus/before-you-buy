export class IntegerOverflowError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IntegerOverflowError";
  }
}

export function assertSafeNonNegativeInt(value: number, label: string): number {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new IntegerOverflowError(
      `${label} must be a non-negative safe integer; received ${String(value)}`
    );
  }
  return value;
}

export function safeAdd(a: number, b: number, label = "sum"): number {
  assertSafeNonNegativeInt(a, `${label} left operand`);
  assertSafeNonNegativeInt(b, `${label} right operand`);
  const sum = a + b;
  if (!Number.isSafeInteger(sum)) {
    throw new IntegerOverflowError(`Integer overflow computing ${label}: ${a} + ${b}`);
  }
  return sum;
}

export function safeMultiply(a: number, b: number, label = "product"): number {
  assertSafeNonNegativeInt(a, `${label} left operand`);
  assertSafeNonNegativeInt(b, `${label} right operand`);
  const product = a * b;
  if (!Number.isSafeInteger(product)) {
    throw new IntegerOverflowError(
      `Integer overflow computing ${label}: ${a} * ${b}`
    );
  }
  return product;
}

/**
 * Computes number of recurring billing charges within ownership interval [0, H).
 * If H <= T (free trial months), returns 0; otherwise ceil((H - T) / B).
 */
export function calculateRecurringCharges(
  horizonMonths: number,
  billingIntervalMonths: number,
  freeTrialMonths = 0
): number {
  if (!Number.isSafeInteger(horizonMonths) || horizonMonths < 1) {
    throw new RangeError(
      `horizonMonths must be an integer >= 1; received ${String(horizonMonths)}`
    );
  }
  if (!Number.isSafeInteger(billingIntervalMonths) || billingIntervalMonths < 1) {
    throw new RangeError(
      `billingIntervalMonths must be an integer >= 1; received ${String(
        billingIntervalMonths
      )}`
    );
  }
  if (!Number.isSafeInteger(freeTrialMonths) || freeTrialMonths < 0) {
    throw new RangeError(
      `freeTrialMonths must be an integer >= 0; received ${String(freeTrialMonths)}`
    );
  }

  if (horizonMonths <= freeTrialMonths) {
    return 0;
  }

  return Math.ceil((horizonMonths - freeTrialMonths) / billingIntervalMonths);
}

/**
 * Computes replacement event months occurring strictly inside [0, H).
 * Example: firstReplacementMonth=12, interval=12, H=36 -> [12, 24] (2 events).
 */
export function calculateReplacementEvents(
  horizonMonths: number,
  firstReplacementMonth: number | null,
  replacementIntervalMonths: number | null
): { eventMonths: number[]; eventCount: number } | null {
  if (!Number.isSafeInteger(horizonMonths) || horizonMonths < 1) {
    throw new RangeError(
      `horizonMonths must be an integer >= 1; received ${String(horizonMonths)}`
    );
  }
  if (
    firstReplacementMonth === null ||
    replacementIntervalMonths === null ||
    !Number.isSafeInteger(firstReplacementMonth) ||
    !Number.isSafeInteger(replacementIntervalMonths) ||
    firstReplacementMonth < 0 ||
    replacementIntervalMonths < 1
  ) {
    return null;
  }

  const eventMonths: number[] = [];
  for (
    let month = firstReplacementMonth;
    month < horizonMonths;
    month += replacementIntervalMonths
  ) {
    eventMonths.push(month);
  }

  return {
    eventMonths,
    eventCount: eventMonths.length,
  };
}
