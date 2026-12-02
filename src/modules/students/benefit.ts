import { z } from 'zod';

export const benefitPercentageSchema = z.number().finite().min(0).max(100).refine(
  (value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-8,
  'El porcentaje admite hasta 2 decimales',
).nullable().optional();

export function normalizeBenefitPercentage(beneficio: string | undefined, porcentaje: number | null | undefined) {
  const parsed = benefitPercentageSchema.parse(porcentaje);
  return beneficio === 'normal' ? null : parsed;
}
