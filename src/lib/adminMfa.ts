import { supabase } from './supabase';

export type AdminMfaState = 'loading' | 'not-required' | 'needs-enroll' | 'needs-verify';

export async function resolveAdminMfaState(): Promise<AdminMfaState> {
  const [{ data: aalData, error: aalError }, { data: factorsData, error: factorsError }] =
    await Promise.all([
      supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
      supabase.auth.mfa.listFactors(),
    ]);

  if (aalError || factorsError) {
    return 'needs-verify';
  }

  const verifiedTotp =
    factorsData.totp?.filter((factor) => factor.status === 'verified') ?? [];

  const currentLevel = aalData.currentLevel;
  const nextLevel = aalData.nextLevel;

  if (currentLevel === 'aal2') {
    return 'not-required';
  }

  if (verifiedTotp.length === 0) {
    return 'needs-enroll';
  }

  if (currentLevel === 'aal1' && nextLevel === 'aal2') {
    return 'needs-verify';
  }

  return 'not-required';
}

export async function verifyAdminTotp(code: string): Promise<{ error?: string }> {
  const { data: factorsData, error: factorsError } = await supabase.auth.mfa.listFactors();
  if (factorsError) return { error: factorsError.message };

  const factor = factorsData.totp?.find((f) => f.status === 'verified');
  if (!factor) return { error: 'No authenticator enrolled' };

  const { data: challengeData, error: challengeError } = await supabase.auth.mfa.challenge({
    factorId: factor.id,
  });
  if (challengeError || !challengeData?.id) {
    return { error: challengeError?.message ?? 'Challenge failed' };
  }

  const { error: verifyError } = await supabase.auth.mfa.verify({
    factorId: factor.id,
    challengeId: challengeData.id,
    code: code.replace(/\s/g, ''),
  });

  return { error: verifyError?.message };
}