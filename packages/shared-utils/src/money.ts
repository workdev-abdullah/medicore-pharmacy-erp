export function assertSafeInteger(value: number, label: string): void {
  if (!Number.isSafeInteger(value)) throw new Error(`${label} must be a safe integer, received: ${value}`);
}

export function roundHalfUp(value: number): number {
  return value >= 0 ? Math.floor(value + 0.5) : -Math.floor(Math.abs(value) + 0.5);
}

export function rupeesToPaise(rupees: number): number {
  if (!Number.isFinite(rupees)) throw new Error(`Invalid rupee amount: ${rupees}`);
  return roundHalfUp(rupees * 100);
}

export function paiseToRupees(paise: number): number {
  assertSafeInteger(paise, 'paise');
  return paise / 100;
}

export function formatINR(paise: number): string {
  const safe = Number.isFinite(paise) ? Math.round(paise) : 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe / 100);
}

export function calculateWeightedAverageCost(
  oldOnHandQty: number,
  oldWacPaise: number,
  receivedQty: number,
  newUnitCostPaise: number
): number {
  assertSafeInteger(oldOnHandQty, 'oldOnHandQty');
  assertSafeInteger(oldWacPaise, 'oldWacPaise');
  assertSafeInteger(receivedQty, 'receivedQty');
  assertSafeInteger(newUnitCostPaise, 'newUnitCostPaise');
  if (receivedQty <= 0) throw new Error('receivedQty must be greater than 0');
  if (oldOnHandQty <= 0) return newUnitCostPaise;
  return roundHalfUp((oldOnHandQty * oldWacPaise + receivedQty * newUnitCostPaise) / (oldOnHandQty + receivedQty));
}

/**
 * Deterministically allocates an integer paise discount across multiple batch slices
 * proportional to each slice's gross value using the Largest Remainder Method.
 * Guarantees:
 *  - Every allocated slice discount is a safe integer in [0, sliceGross].
 *  - Sum of allocated discounts equals totalDiscountPaise EXACTLY.
 *  - Tie-breaking is deterministic (earlier slice index wins).
 */
export function allocateDiscountAcrossSlices(sliceGrossesPaise: number[], totalDiscountPaise: number): number[] {
  assertSafeInteger(totalDiscountPaise, 'totalDiscountPaise');
  if (totalDiscountPaise < 0) throw new Error('totalDiscountPaise cannot be negative');
  if (sliceGrossesPaise.length === 0) {
    if (totalDiscountPaise > 0) throw new Error('Cannot allocate positive discount across empty slices');
    return [];
  }

  let totalGross = 0;
  for (let i = 0; i < sliceGrossesPaise.length; i++) {
    const g = sliceGrossesPaise[i]!;
    assertSafeInteger(g, `sliceGrossesPaise[${i}]`);
    if (g < 0) throw new Error(`sliceGrossesPaise[${i}] cannot be negative`);
    totalGross += g;
  }

  if (totalDiscountPaise > totalGross) {
    throw new Error(`totalDiscountPaise (${totalDiscountPaise}) exceeds total gross (${totalGross})`);
  }
  if (totalDiscountPaise === 0) {
    return sliceGrossesPaise.map(() => 0);
  }

  const shares = sliceGrossesPaise.map((gross, index) => {
    const exact = (totalDiscountPaise * gross) / totalGross;
    const floored = Math.min(gross, Math.floor(exact));
    return { index, gross, allocated: floored, remainder: exact - floored };
  });

  let distributed = shares.reduce((sum, s) => sum + s.allocated, 0);
  let leftover = totalDiscountPaise - distributed;

  const byRemainder = [...shares].sort((a, b) => {
    if (b.remainder !== a.remainder) return b.remainder - a.remainder;
    return a.index - b.index;
  });

  for (const s of byRemainder) {
    if (leftover <= 0) break;
    if (s.allocated < s.gross) {
      s.allocated += 1;
      leftover -= 1;
    }
  }

  // Fallback pass in rare edge case where capped slices leave remainder
  if (leftover > 0) {
    for (const s of shares) {
      if (leftover <= 0) break;
      const room = s.gross - s.allocated;
      if (room > 0) {
        const add = Math.min(room, leftover);
        s.allocated += add;
        leftover -= add;
      }
    }
  }

  const result = new Array<number>(sliceGrossesPaise.length).fill(0);
  for (const s of shares) {
    result[s.index] = s.allocated;
  }
  return result;
}
