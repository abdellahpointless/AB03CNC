import { describe, expect, it } from 'vitest';
import { validateQuantity } from '../src/lib/partsApi';

// Hunt E1-7: a decimal quantity is refused, never read as another whole number.
describe('part quantity', () => {
  it('takes whole numbers from 1 to 9999', () => {
    expect(validateQuantity('12')).toMatchObject({ isValid: true, qty: 12 });
    expect(validateQuantity(' 7 ')).toMatchObject({ isValid: true, qty: 7 });
    expect(validateQuantity(3)).toMatchObject({ isValid: true, qty: 3 });
  });

  it('refuses 2.5, 12,5, text and an empty box', () => {
    for (const raw of ['2.5', '12,5', 'abc', '', '3x']) expect(validateQuantity(raw).isValid).toBe(false);
    expect(validateQuantity('0').isValid).toBe(false);
    expect(validateQuantity('10000').isValid).toBe(false);
  });
});
