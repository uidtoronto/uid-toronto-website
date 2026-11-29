import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Loader2, ShieldCheck } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import AuthInput from '../../components/auth/AuthInput';
import AuthButton from '../../components/auth/AuthButton';

export default function AdminMfaEnroll() {
  const navigate = useNavigate();
  const [qr, setQr] = useState<string | null>(null);
  const [factorId, setFactorId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(true);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const { data, error: enrollError } = await supabase.auth.mfa.enroll({
        factorType: 'totp',
        friendlyName: 'UID Admin',
      });
      if (cancelled) return;
      if (enrollError || !data) {
        setError(enrollError?.message ?? 'MFA enrollment failed');
        setLoading(false);
        return;
      }
      setQr(data.totp.qr_code);
      setFactorId(data.id);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleVerify = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!factorId || code.length < 6) {
      setError('Enter the 6-digit code from your authenticator app.');
      return;
    }
    setVerifying(true);
    setError(null);

    const { data: challengeData, error: challengeError } = await supabase.auth.mfa.challenge({
      factorId,
    });
    if (challengeError || !challengeData?.id) {
      setError(challengeError?.message ?? 'Challenge failed');
      setVerifying(false);
      return;
    }

    const { error: verifyError } = await supabase.auth.mfa.verify({
      factorId,
      challengeId: challengeData.id,
      code: code.replace(/\s/g, ''),
    });

    setVerifying(false);
    if (verifyError) {
      setError(verifyError.message);
      return;
    }

    navigate('/admin', { replace: true });
  };

  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '2rem', background: 'linear-gradient(165deg, #F0F9FF 0%, #EAF5F5 35%, #F7FAFC 65%, #FFFFFF 100%)' }}>
      <div style={{ maxWidth: '420px', width: '100%', background: '#fff', borderRadius: '16px', padding: '1.75rem', boxShadow: '0 8px 32px rgba(13,77,124,0.08)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '1rem' }}>
          <ShieldCheck size={22} color="var(--uid-teal)" />
          <h1 style={{ margin: 0, fontFamily: "'Cormorant Garamond', serif", fontSize: '28px', color: 'var(--uid-navy)' }}>
            <em>Admin MFA</em>
          </h1>
        </div>
        <p style={{ fontSize: '14px', color: 'var(--text-mid)', lineHeight: 1.6, margin: '0 0 1.25rem', fontFamily: "'DM Sans', sans-serif" }}>
          Scan this QR code with your authenticator app (Google Authenticator, 1Password, etc.), then enter the verification code.
        </p>

        {loading ? (
          <div style={{ display: 'flex', justifyContent: 'center', padding: '2rem' }}>
            <Loader2 className="animate-spin" size={28} style={{ color: 'var(--uid-teal)' }} />
          </div>
        ) : (
          <>
            {qr ? (
              <img src={qr} alt="TOTP QR code" style={{ display: 'block', width: '200px', height: '200px', margin: '0 auto 1.25rem', borderRadius: '12px', border: '1px solid rgba(13,77,124,0.1)' }} />
            ) : null}
            <form onSubmit={handleVerify} noValidate>
              {error && (
                <div style={{ padding: '10px 14px', fontSize: '13px', color: '#dc2626', background: 'rgba(220,38,38,0.06)', borderRadius: '10px', marginBottom: '1rem' }}>
                  {error}
                </div>
              )}
              <AuthInput
                id="mfa-code"
                label="Verification code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="000000"
                value={code}
                onChange={setCode}
                disabled={verifying}
              />
              <AuthButton type="submit" loading={verifying}>
                {verifying ? 'Verifying…' : 'Enable MFA'}
              </AuthButton>
            </form>
          </>
        )}

        <p style={{ marginTop: '1rem', fontSize: '12px', textAlign: 'center', fontFamily: "'DM Sans', sans-serif" }}>
          <Link to="/login" style={{ color: 'var(--uid-teal-dark)' }}>Back to login</Link>
        </p>
      </div>
    </div>
  );
}