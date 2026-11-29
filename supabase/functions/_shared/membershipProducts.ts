/** Resolve allowed membership product_id from env (client cannot choose arbitrary Stripe products). */
export function resolveMembershipProductId(plan: 'monthly' | 'annual'): string | null {
  const monthly = Deno.env.get('STRIPE_PRODUCT_MONTHLY') ?? 'prod_Ut6W4153T8CLbe';
  const annual = Deno.env.get('STRIPE_PRODUCT_ANNUAL') ?? 'prod_VSYVesFie8tTBq';

  if (plan === 'monthly' && monthly.startsWith('prod_')) return monthly;
  if (plan === 'annual' && annual.startsWith('prod_')) return annual;
  return null;
}

export function productIdAllowed(productId: string): boolean {
  const monthly = Deno.env.get('STRIPE_PRODUCT_MONTHLY') ?? 'prod_Ut6W4153T8CLbe';
  const annual = Deno.env.get('STRIPE_PRODUCT_ANNUAL') ?? 'prod_VSYVesFie8tTBq';
  return productId === monthly || productId === annual;
}

export function planFromProductId(productId: string): 'monthly' | 'annual' | null {
  const monthly = Deno.env.get('STRIPE_PRODUCT_MONTHLY') ?? 'prod_Ut6W4153T8CLbe';
  const annual = Deno.env.get('STRIPE_PRODUCT_ANNUAL') ?? 'prod_VSYVesFie8tTBq';
  if (productId === monthly) return 'monthly';
  if (productId === annual) return 'annual';
  return null;
}