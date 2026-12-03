export type MembershipPlan = 'monthly' | 'annual';

/** Accept only the two membership plans. */
export function parseMembershipPlan(value: unknown): MembershipPlan | null {
  if (value === 'monthly' || value === 'annual') return value;
  return null;
}

/** Resolve allowed membership product_id from env (client cannot choose arbitrary Stripe products). */
export function resolveMembershipProductId(plan: MembershipPlan): string | null {
  const monthly = Deno.env.get('STRIPE_PRODUCT_MONTHLY') ?? 'prod_VSRXjwrleUuUmW';
  const annual = Deno.env.get('STRIPE_PRODUCT_ANNUAL') ?? 'prod_VSYVesFie8tTBq';

  if (plan === 'monthly' && monthly.startsWith('prod_')) return monthly;
  if (plan === 'annual' && annual.startsWith('prod_')) return annual;
  return null;
}

export function productIdAllowed(productId: string): boolean {
  const monthly = Deno.env.get('STRIPE_PRODUCT_MONTHLY') ?? 'prod_VSRXjwrleUuUmW';
  const annual = Deno.env.get('STRIPE_PRODUCT_ANNUAL') ?? 'prod_VSYVesFie8tTBq';
  return productId === monthly || productId === annual;
}

/** Configured recurring price for a plan. Client-supplied price IDs are never used. */
export function resolveMembershipPriceId(plan: MembershipPlan): string | null {
  const monthly = Deno.env.get('STRIPE_RECURRING_PRICE_MONTHLY') ?? 'price_1URWe6QL2YOOfEUQvWhySnuP';
  const annual = Deno.env.get('STRIPE_RECURRING_PRICE_ANNUAL') ?? 'price_1URdOYQL2YOOfEUQjrx5DCRu';
  const priceId = plan === 'annual' ? annual : monthly;
  return priceId.startsWith('price_') ? priceId : null;
}