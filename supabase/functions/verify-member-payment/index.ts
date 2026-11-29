import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2.49.1';
import { clientIp, rateLimitVerifyPayment } from '../_shared/rateLimitDb.ts';

const supabase = createClient(
  Deno.env.get('SUPABASE_URL') ?? '',
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
);

interface MemberRow {
  id: string;
  payment_status: string;
  subscription_status: string | null;
  status: string;
}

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
    headers: { ...headers, 'Content-Type': 'application/json' },
  });
}

function isPaidInDb(member: MemberRow): boolean {
  return (
    member.payment_status === 'active' ||
    member.status === 'active' ||
    member.subscription_status === 'active' ||
    member.subscription_status === 'trialing'
  );
}

Deno.serve(async (req) => {
  try {
    if (req.method === 'OPTIONS') {
      return corsResponse({}, 204);
    }

    if (req.method !== 'POST') {
      return corsResponse({ error: 'Method not allowed' }, 405);
    }

    const { member_id } = await req.json();

    if (!member_id || typeof member_id !== 'string') {
      return corsResponse({ error: 'member_id is required' }, 400);
    }

    const ip = clientIp(req);
    if (!(await rateLimitVerifyPayment(supabase, ip, member_id))) {
      return corsResponse({ error: 'Too many requests' }, 429);
    }

    const { data: member, error } = await supabase
      .from('members')
      .select('id, payment_status, subscription_status, status')
      .eq('id', member_id)
      .maybeSingle();

    if (error) {
      console.error('verify-member-payment lookup_failed', { member_id, code: error.code });
      return corsResponse({ error: 'Verification failed' }, 500);
    }

    if (!member) {
      return corsResponse({ paid: false, status: 'not_found' });
    }

    const row = member as MemberRow;
    const paid = isPaidInDb(row);

    return corsResponse({
      paid,
      status: row.status,
      payment_status: row.payment_status,
      subscription_status: row.subscription_status,
    });
  } catch {
    console.error('verify-member-payment unexpected_error');
    return corsResponse({ error: 'Verification failed' }, 500);
  }
});