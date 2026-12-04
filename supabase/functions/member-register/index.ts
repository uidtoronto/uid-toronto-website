import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2.49.1';

const supabase = createClient(
  Deno.env.get('SUPABASE_URL') ?? '',
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
);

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

function splitFullName(fullName: string): { first_name: string; last_name: string } {
  const trimmed = fullName.trim();
  const spaceIdx = trimmed.indexOf(' ');
  if (spaceIdx === -1) {
    return { first_name: trimmed, last_name: '' };
  }
  return {
    first_name: trimmed.slice(0, spaceIdx),
    last_name: trimmed.slice(spaceIdx + 1).trim(),
  };
}

/** How long a registration token stays valid for opening checkout. */
const REGISTRATION_TOKEN_TTL_MS = 60 * 60 * 1000;

const DUPLICATE_EMAIL_MESSAGE =
  'Bu e-posta adresiyle zaten aktif bir üyelik var. Yardım için toronto.secretary@u-id.org adresine yazın.';

function base64Url(bytes: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

/** Token format: "<expiryMs>.<HMAC-SHA256(memberId.expiryMs)>". Verified in stripe-checkout. */
async function createRegistrationToken(memberId: string): Promise<string> {
  const secret = Deno.env.get('REGISTRATION_CHECKOUT_SECRET');
  if (!secret) throw new Error('REGISTRATION_CHECKOUT_SECRET is not set');
  const expiresAt = Date.now() + REGISTRATION_TOKEN_TTL_MS;
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(`${memberId}.${expiresAt}`),
  );
  return `${expiresAt}.${base64Url(signature)}`;
}

interface FamilyMemberInput {
  full_name: string;
  birth_date?: string | null;
  age?: number | null;
  gender?: 'male' | 'female' | null;
  member_type?: 'adult' | 'child' | null;
  selected_programs?: string[] | null;
}

Deno.serve(async (req) => {
  try {
    if (req.method === 'OPTIONS') {
      return corsResponse({}, 204);
    }

    if (req.method !== 'POST') {
      return corsResponse({ error: 'Method not allowed' }, 405);
    }

    const { full_name, email, birth_date, mobile_phone, plan, is_family, family_members } = await req.json();

    if (!full_name || typeof full_name !== 'string' || full_name.trim().length < 2) {
      return corsResponse({ error: 'Ad soyad gereklidir.' }, 400);
    }
    if (!email || typeof email !== 'string' || !email.includes('@')) {
      return corsResponse({ error: 'Geçerli bir e-posta adresi girin.' }, 400);
    }
    if (!birth_date || typeof birth_date !== 'string') {
      return corsResponse({ error: 'Doğum tarihi gereklidir.' }, 400);
    }
    if (!mobile_phone || typeof mobile_phone !== 'string' || mobile_phone.trim().length < 7) {
      return corsResponse({ error: 'Geçerli bir telefon numarası girin.' }, 400);
    }
    if (plan !== 'monthly' && plan !== 'annual') {
      return corsResponse({ error: 'Geçersiz üyelik planı.' }, 400);
    }

    const members: FamilyMemberInput[] = Array.isArray(family_members) ? family_members : [];
    if (is_family && members.length === 0) {
      return corsResponse({ error: 'Lütfen en az bir aile üyesi ekleyin.' }, 400);
    }

    for (const fm of members) {
      if (!fm.full_name?.trim()) continue;
      if (!fm.birth_date || typeof fm.birth_date !== 'string') {
        return corsResponse({ error: 'Her aile üyesi için doğum tarihi gereklidir.' }, 400);
      }
    }

    const { first_name, last_name } = splitFullName(full_name);
    const subscriptionPlan = plan === 'annual' ? 'annual' : 'monthly';

    const normalizedEmail = email.trim().toLowerCase();
    const memberFields = {
      first_name,
      last_name,
      email: normalizedEmail,
      birth_date,
      mobile_phone: mobile_phone.trim(),
      membership_type: 'adult',
      is_family: !!is_family,
      payment_status: 'pending',
      status: 'pending',
      subscription_plan: subscriptionPlan,
      auth_user_id: null,
    };

    // A failed earlier attempt may have left an unpaid row with this email.
    // Reuse it so the person can try again instead of hitting the unique constraint.
    const { data: existing, error: lookupError } = await supabase
      .from('members')
      .select('id, payment_status, status, auth_user_id')
      .eq('email', normalizedEmail)
      .maybeSingle();

    if (lookupError) {
      console.error('member-register lookup failed:', lookupError);
      return corsResponse({ error: 'Üyelik kaydı oluşturulamadı. Lütfen tekrar deneyin.' }, 500);
    }

    let member: { id: string } | null = null;

    if (existing) {
      const isUnpaidGuest =
        existing.payment_status === 'pending' &&
        existing.status === 'pending' &&
        !existing.auth_user_id;
      if (!isUnpaidGuest) {
        return corsResponse({ error: DUPLICATE_EMAIL_MESSAGE }, 409);
      }

      const { error: updateError } = await supabase
        .from('members')
        .update(memberFields)
        .eq('id', existing.id);
      if (updateError) {
        console.error('member-register update of pending row failed:', updateError);
        return corsResponse({ error: 'Üyelik kaydı oluşturulamadı. Lütfen tekrar deneyin.' }, 500);
      }

      // Replace any family rows from the earlier attempt.
      const { error: clearFamilyError } = await supabase
        .from('family_members')
        .delete()
        .eq('member_id', existing.id);
      if (clearFamilyError) {
        console.error('member-register could not clear old family rows:', clearFamilyError);
        return corsResponse({ error: 'Üyelik kaydı oluşturulamadı. Lütfen tekrar deneyin.' }, 500);
      }

      member = { id: existing.id };
    } else {
      const { data: inserted, error: memberError } = await supabase
        .from('members')
        .insert(memberFields)
        .select('id')
        .single();

      if (memberError || !inserted) {
        console.error('member-register insert failed:', memberError);
        if (memberError?.code === '23505') {
          return corsResponse({ error: DUPLICATE_EMAIL_MESSAGE }, 409);
        }
        return corsResponse({ error: 'Üyelik kaydı oluşturulamadı. Lütfen tekrar deneyin.' }, 500);
      }
      member = inserted;
    }

    if (is_family && members.length > 0) {
      const rows = members
        .filter((fm: FamilyMemberInput) => fm.full_name?.trim())
        .map((fm: FamilyMemberInput) => ({
          member_id: member.id,
          full_name: fm.full_name.trim(),
          birth_date: fm.birth_date ?? null,
          age: fm.age ?? null,
          gender: fm.gender ?? null,
          member_type: fm.member_type ?? null,
          selected_programs: Array.isArray(fm.selected_programs) ? fm.selected_programs : [],
        }));

      if (rows.length > 0) {
        const { error: familyError } = await supabase.from('family_members').insert(rows);
        if (familyError) {
          console.error('family_members insert failed:', familyError);
          return corsResponse({ error: 'Aile üyeleri kaydedilemedi.' }, 500);
        }
      }
    }

    const registration_token = await createRegistrationToken(member.id);
    return corsResponse({ memberId: member.id, registration_token });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error(`member-register error: ${message}`);
    return corsResponse({ error: message }, 500);
  }
});
