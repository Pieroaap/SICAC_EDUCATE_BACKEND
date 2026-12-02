import { describe, expect, it } from 'vitest';
import { benefitPercentageSchema, normalizeBenefitPercentage } from '../src/modules/students/benefit.js';

describe('porcentaje del beneficio', () => {
  it.each([0, 12.34, 33.33, 100])('conserva exactamente %s', (value) => {
    expect(normalizeBenefitPercentage('credito', value)).toBe(value);
    expect(normalizeBenefitPercentage('becado', value)).toBe(value);
  });
  it.each([-1, 100.01, 25.555, NaN, Infinity])('rechaza %s', (value) => {
    expect(benefitPercentageSchema.safeParse(value).success).toBe(false);
  });
  it('no inventa porcentajes históricos y limpia sin beneficio', () => {
    expect(normalizeBenefitPercentage('becado', undefined)).toBeUndefined();
    expect(normalizeBenefitPercentage('credito', null)).toBeNull();
    expect(normalizeBenefitPercentage('normal', 50)).toBeNull();
  });
});
