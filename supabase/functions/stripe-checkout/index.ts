import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import Stripe from 'npm:stripe@17.7.0';
import { createClient, type User } from 'npm:@supabase/supabase-js@2.49.1';

const supabase = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
const stripeSecret = Deno.env.get('STRIPE_SECRET_KEY')!;
const stripe = new Stripe(stripeSecret, {
  appInfo: {
    name: 'UID Toronto Membership',
    version: '1.0.0',
  },
});

const REGISTRATION_CHECKOUT_WINDOW_MS = 60 * 60 * 1000;

/** Public product/price IDs — override via Supabase secrets when needed. */
const DEFAULT_PRODUCT_MONTHLY = 'prod_Ut6W4153T8CLbe';
const DEFAULT_PRODUCT_ANNUAL = 'prod_VSYVesFie8tTBq';
const DEFAULT_PRICE_MONTHLY = 'price_1URWe6QL2YOOfEUQvWhySnuP';
const DEFAULT_PRICE_ANNUAL = 'price_1URdOYQL2YOOfEUQjrx5DCRu';

/** Must match VITE_STRIPE_PRODUCT_MONTHLY when set (Supabase secret). */
const stripeProductMonthly = Deno.env.get('STRIPE_PRODUCT_MONTHLY') ?? DEFAULT_PRODUCT_MONTHLY;
/** CA$10/mo Price ID — overrides product default_price resolution. */
const stripeRecurringPriceMonthly =
  Deno.env.get('STRIPE_RECURRING_PRICE_MONTHLY') ?? DEFAULT_PRICE_MONTHLY;
/** Pick active monthly price with this unit_amount (cents CAD) if price ID not used. */
const stripeMonthlyAmountCents = Deno.env.get('STRIPE_MONTHLY_AMOUNT_CENTS') ?? '1000';

/** Must match VITE_STRIPE_PRODUCT_ANNUAL when set (Supabase secret). */
const stripeProductAnnual = Deno.env.get('STRIPE_PRODUCT_ANNUAL') ?? DEFAULT_PRODUCT_ANNUAL;
/** CA$120/yr Price ID — overrides product default_price for annual checkout. */
const stripeRecurringPriceAnnual =
  Deno.env.get('STRIPE_RECURRING_PRICE_ANNUAL') ?? DEFAULT_PRICE_ANNUAL;
/** Pick active yearly price with this unit_amount (cents CAD) if price ID not used. */
const stripeAnnualAmountCents = Deno.env.get('STRIPE_ANNUAL_AMOUNT_CENTS') ?? '12000';

function corsResponse(body: string | object | null, status = 200) {
  const headers = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': '*',
  };

  if (status === 204) {
    return new Response(null, { status, headers });
  }

  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
  });
}

function base64Url(bytes: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Checks a token made by member-register: "<expiryMs>.<HMAC-SHA256(memberId.expiryMs)>". */
async function verifyRegistrationToken(memberId: string, token: unknown): Promise<boolean> {
  const secret = Deno.env.get('REGISTRATION_CHECKOUT_SECRET');
  if (!secret) {
    console.error('REGISTRATION_CHECKOUT_SECRET is not set');
    return false;
  }
  if (typeof token !== 'string') return false;
  const [expiryPart, signature] = token.split('.');
  const expiresAt = Number(expiryPart);
  if (!signature || !Number.isFinite(expiresAt) || Date.now() > expiresAt) return false;

  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const expected = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(`${memberId}.${expiresAt}`),
  );
  return timingSafeEqual(base64Url(expected), signature);
}

interface GuestCheckoutMember {
  id: string;
  email: string;
  first_name: string;
  last_name: string;
  stripe_customer_id: string | null;
}

/** The signed token carries its own expiry, so the created_at window is not re-checked here
 *  (a person retrying with the same email reuses an older pending row). */
async function resolveGuestCheckoutMember(memberId: string): Promise<GuestCheckoutMember | null> {
  const { data: member, error: memberError } = await supabase
    .from('members')
    .select('id, email, first_name, last_name, payment_status, created_at, auth_user_id, stripe_customer_id')
    .eq('id', memberId)
    .maybeSingle();

  if (memberError || !member) {
    console.error('Guest checkout: member lookup failed', memberError);
    return null;
  }

  if (member.auth_user_id) {
    console.error('Guest checkout: member has auth_user_id — use registration_checkout instead');
    return null;
  }

  if (member.payment_status !== 'pending') {
    console.error('Guest checkout: member is not pending payment');
    return null;
  }

  return member as GuestCheckoutMember;
}

async function resolveRegistrationCheckoutUser(
  memberId: string,
  userId: string,
): Promise<User | null> {
  const { data: member, error: memberError } = await supabase
    .from('members')
    .select('id, auth_user_id, payment_status, created_at')
    .eq('id', memberId)
    .maybeSingle();

  if (memberError || !member) {
    console.error('Registration checkout: member lookup failed', memberError);
    return null;
  }

  if (member.auth_user_id !== userId) {
    console.error('Registration checkout: auth_user_id mismatch');
    return null;
  }

  if (member.payment_status !== 'pending') {
    console.error('Registration checkout: member is not pending payment');
    return null;
  }

  const createdAt = new Date(member.created_at).getTime();
  if (Number.isNaN(createdAt) || Date.now() - createdAt > REGISTRATION_CHECKOUT_WINDOW_MS) {
    console.error('Registration checkout: window expired');
    return null;
  }

  const { data: authData, error: authError } = await supabase.auth.admin.getUserById(userId);
  if (authError || !authData.user) {
    console.error('Registration checkout: auth user lookup failed', authError);
    return null;
  }

  return authData.user;
}

async function resolveRecurringPriceFromProduct(productId: string): Promise<string> {
  if (!productId.startsWith('prod_')) {
    throw new Error('product_id must be a Stripe Product ID (prod_...)');
  }

  if (
    stripeRecurringPriceMonthly.startsWith('price_') &&
    stripeProductMonthly.startsWith('prod_') &&
    productId === stripeProductMonthly
  ) {
    return stripeRecurringPriceMonthly;
  }

  if (
    stripeRecurringPriceAnnual.startsWith('price_') &&
    stripeProductAnnual.startsWith('prod_') &&
    productId === stripeProductAnnual
  ) {
    return stripeRecurringPriceAnnual;
  }

  const product = await stripe.products.retrieve(productId, { expand: ['default_price'] });
  const defaultPrice = product.default_price;

  if (defaultPrice && typeof defaultPrice === 'object' && defaultPrice.type === 'recurring') {
    return defaultPrice.id;
  }

  if (typeof defaultPrice === 'string') {
    const price = await stripe.prices.retrieve(defaultPrice);
    if (price.type === 'recurring' && price.active) {
      return price.id;
    }
  }

  const prices = await stripe.prices.list({
    product: productId,
    active: true,
    type: 'recurring',
    limit: 20,
  });

  if (prices.data.length === 0) {
    throw new Error(`No active recurring price found for product ${productId}`);
  }

  const isMonthlyProduct =
    stripeProductMonthly.startsWith('prod_') && productId === stripeProductMonthly;
  if (isMonthlyProduct) {
    const targetCents = Number.parseInt(stripeMonthlyAmountCents, 10);
    if (Number.isFinite(targetCents) && targetCents > 0) {
      const match = prices.data.find(
        (price) =>
          price.unit_amount === targetCents && price.recurring?.interval === 'month',
      );
      if (match) return match.id;
    }
  }

  const isAnnualProduct =
    stripeProductAnnual.startsWith('prod_') && productId === stripeProductAnnual;
  if (isAnnualProduct) {
    const targetCents = Number.parseInt(stripeAnnualAmountCents, 10);
    if (Number.isFinite(targetCents) && targetCents > 0) {
      const match = prices.data.find(
        (price) =>
          price.unit_amount === targetCents && price.recurring?.interval === 'year',
      );
      if (match) return match.id;
    }
  }

  const recurringPrice = prices.data[0]?.id;
  if (!recurringPrice) {
    throw new Error(`No active recurring price found for product ${productId}`);
  }

  return recurringPrice;
}

Deno.serve(async (req) => {
  try {
    if (req.method === 'OPTIONS') {
      return corsResponse({}, 204);
    }

    if (req.method !== 'POST') {
      return corsResponse({ error: 'Method not allowed' }, 405);
    }

    const {
      product_id: requestedProductId,
      plan,
      return_url,
      mode,
      member_id,
      user_id,
      registration_checkout,
      guest_checkout,
      registration_token,
    } = await req.json();

    // The live site sends `plan` ("monthly" | "annual"); older builds sent `product_id`.
    const product_id =
      plan === 'monthly'
        ? stripeProductMonthly
        : plan === 'annual'
          ? stripeProductAnnual
          : requestedProductId;

    const error = validateParameters(
      { product_id, return_url, mode },
      {
        product_id: 'string',
        return_url: 'string',
        mode: { values: ['payment', 'subscription'] },
      },
    );

    if (error) {
      return corsResponse({ error }, 400);
    }

    let resolvedPriceId: string;
    try {
      resolvedPriceId = await resolveRecurringPriceFromProduct(product_id);
    } catch (resolveError: unknown) {
      const message = resolveError instanceof Error ? resolveError.message : 'Invalid product_id';
      return corsResponse({ error: message }, 400);
    }

    let user: User | null = null;
    let guestMember: GuestCheckoutMember | null = null;

    if (guest_checkout) {
      if (!member_id) {
        return corsResponse({ error: 'Guest checkout requires member_id' }, 400);
      }

      if (!(await verifyRegistrationToken(member_id, registration_token))) {
        return corsResponse(
          { error: 'Ödeme oturumunun süresi doldu. Lütfen kaydı yeniden başlatın.' },
          403,
        );
      }

      guestMember = await resolveGuestCheckoutMember(member_id);
      if (!guestMember) {
        return corsResponse({ error: 'Invalid guest checkout request' }, 403);
      }
    } else if (registration_checkout) {
      if (!member_id || !user_id) {
        return corsResponse({ error: 'Registration checkout requires member_id and user_id' }, 400);
      }

      user = await resolveRegistrationCheckoutUser(member_id, user_id);
      if (!user) {
        return corsResponse({ error: 'Invalid registration checkout request' }, 403);
      }
    } else {
      const authHeader = req.headers.get('Authorization');
      if (!authHeader) {
        return corsResponse({ error: 'Missing authorization header' }, 401);
      }

      const token = authHeader.replace('Bearer ', '');
      const {
        data: { user: authUser },
        error: getUserError,
      } = await supabase.auth.getUser(token);

      if (getUserError) {
        return corsResponse({ error: 'Failed to authenticate user' }, 401);
      }

      if (!authUser) {
        return corsResponse({ error: 'User not found' }, 404);
      }

      user = authUser;
    }

    let customerId: string;

    if (guestMember) {
      if (guestMember.stripe_customer_id) {
        customerId = guestMember.stripe_customer_id;
      } else {
        const newCustomer = await stripe.customers.create({
          email: guestMember.email,
          name: [guestMember.first_name, guestMember.last_name].filter(Boolean).join(' '),
          metadata: {
            memberId: guestMember.id,
          },
        });

        console.log(`Created Stripe customer ${newCustomer.id} for guest member ${guestMember.id}`);

        const { error: updateMemberError } = await supabase
          .from('members')
          .update({ stripe_customer_id: newCustomer.id })
          .eq('id', guestMember.id);

        if (updateMemberError) {
          console.error('Failed to save stripe_customer_id on member', updateMemberError);
          try {
            await stripe.customers.del(newCustomer.id);
          } catch (deleteError) {
            console.error('Failed to clean up Stripe customer:', deleteError);
          }
          return corsResponse({ error: 'Failed to link Stripe customer to member' }, 500);
        }

        customerId = newCustomer.id;
      }

      if (mode === 'subscription') {
        const { data: subscription, error: getSubscriptionError } = await supabase
          .from('stripe_subscriptions')
          .select('status')
          .eq('customer_id', customerId)
          .maybeSingle();

        if (getSubscriptionError) {
          console.error('Failed to fetch subscription for guest customer', getSubscriptionError);
          return corsResponse({ error: 'Failed to fetch subscription information' }, 500);
        }

        if (!subscription) {
          const { error: createSubscriptionError } = await supabase.from('stripe_subscriptions').insert({
            customer_id: customerId,
            status: 'not_started',
          });

          if (createSubscriptionError) {
            console.error('Failed to create subscription record for guest customer', createSubscriptionError);
            return corsResponse({ error: 'Unable to save the subscription in the database' }, 500);
          }
        }
      }
    } else {
      const { data: customer, error: getCustomerError } = await supabase
        .from('stripe_customers')
        .select('customer_id')
        .eq('user_id', user!.id)
        .is('deleted_at', null)
        .maybeSingle();

      if (getCustomerError) {
        console.error('Failed to fetch customer information from the database', getCustomerError);
        return corsResponse({ error: 'Failed to fetch customer information' }, 500);
      }

      if (!customer || !customer.customer_id) {
        const newCustomer = await stripe.customers.create({
          email: user!.email,
          metadata: {
            userId: user!.id,
          },
        });

        console.log(`Created new Stripe customer ${newCustomer.id} for user ${user!.id}`);

        const { error: createCustomerError } = await supabase.from('stripe_customers').insert({
          user_id: user!.id,
          customer_id: newCustomer.id,
        });

        if (createCustomerError) {
          console.error('Failed to save customer information in the database', createCustomerError);

          try {
            await stripe.customers.del(newCustomer.id);
            await supabase.from('stripe_subscriptions').delete().eq('customer_id', newCustomer.id);
          } catch (deleteError) {
            console.error('Failed to clean up after customer mapping error:', deleteError);
          }

          return corsResponse({ error: 'Failed to create customer mapping' }, 500);
        }

        if (mode === 'subscription') {
          const { error: createSubscriptionError } = await supabase.from('stripe_subscriptions').insert({
            customer_id: newCustomer.id,
            status: 'not_started',
          });

          if (createSubscriptionError) {
            console.error('Failed to save subscription in the database', createSubscriptionError);

            try {
              await stripe.customers.del(newCustomer.id);
            } catch (deleteError) {
              console.error('Failed to delete Stripe customer after subscription creation error:', deleteError);
            }

            return corsResponse({ error: 'Unable to save the subscription in the database' }, 500);
          }
        }

        customerId = newCustomer.id;
        console.log(`Successfully set up new customer ${customerId} with subscription record`);
      } else {
        customerId = customer.customer_id;

        if (mode === 'subscription') {
          const { data: subscription, error: getSubscriptionError } = await supabase
            .from('stripe_subscriptions')
            .select('status')
            .eq('customer_id', customerId)
            .maybeSingle();

          if (getSubscriptionError) {
            console.error('Failed to fetch subscription information from the database', getSubscriptionError);
            return corsResponse({ error: 'Failed to fetch subscription information' }, 500);
          }

          if (!subscription) {
            const { error: createSubscriptionError } = await supabase.from('stripe_subscriptions').insert({
              customer_id: customerId,
              status: 'not_started',
            });

            if (createSubscriptionError) {
              console.error('Failed to create subscription record for existing customer', createSubscriptionError);
              return corsResponse({ error: 'Failed to create subscription record for existing customer' }, 500);
            }
          }
        }
      }
    }

    const session = await stripe.checkout.sessions.create({
      customer: customerId,
      ui_mode: 'embedded',
      return_url,
      payment_method_types: ['card'],
      line_items: [
        {
          price: resolvedPriceId,
          quantity: 1,
        },
      ],
      mode,
      metadata: {
        ...(member_id ? { member_id } : {}),
        ...(user ? { user_id: user.id } : {}),
        ...(guest_checkout ? { guest_checkout: 'true' } : {}),
      },
      ...(mode === 'subscription'
        ? {
            subscription_data: {
              metadata: {
                ...(member_id ? { member_id } : {}),
              },
            },
          }
        : {}),
    });

    if (member_id) {
      const { error: sessionLinkError } = await supabase
        .from('members')
        .update({ stripe_session_id: session.id, stripe_customer_id: customerId })
        .eq('id', member_id);

      if (sessionLinkError) {
        console.error('Failed to link checkout session to member', sessionLinkError);
      }
    }

    console.log(`Created embedded checkout session ${session.id} for customer ${customerId}`);

    return corsResponse({
      sessionId: session.id,
      clientSecret: session.client_secret,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error(`Checkout error: ${message}`);
    return corsResponse({ error: message }, 500);
  }
});

type ExpectedType = 'string' | { values: string[] };
type Expectations<T> = { [K in keyof T]: ExpectedType };

function validateParameters<T extends Record<string, unknown>>(
  values: T,
  expected: Expectations<T>,
): string | undefined {
  for (const parameter in expected) {
    const expectation = expected[parameter];
    const value = values[parameter];

    if (expectation === 'string') {
      if (value == null) {
        return `Missing required parameter ${parameter}`;
      }
      if (typeof value !== 'string') {
        return `Expected parameter ${parameter} to be a string got ${JSON.stringify(value)}`;
      }
    } else {
      if (!expectation.values.includes(value as string)) {
        return `Expected parameter ${parameter} to be one of ${expectation.values.join(', ')}`;
      }
    }
  }

  return undefined;
}
