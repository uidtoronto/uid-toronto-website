import { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import AuthInput from './AuthInput';
import AuthButton from './AuthButton';
import { verifyAdminTotp } from '../../lib/adminMfa';

interface AdminMfaChallengeProps {
  onVerified: () => void;
}

export default function AdminMfaChallenge({ onVerified }: AdminMfaChallengeProps) {
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setLoading(true);
    setError(null);
    const { error: verifyError } = await verifyAdminTotp(code);
    setLoading(false);
    if (verifyError) {
      setError(verifyError);
      return;
    }
    onVerified();
  };

  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '2rem', background: 'linear-gradient(165deg, #F0F9FF 0%, #EAF5F5 35%, #F7FAFC 65%, #FFFFFF 100%)' }}>
      <div style={{ maxWidth: '400px', width: '100%', background: '#fff', borderRadius: '16px', padding: '1.75rem', boxShadow: '0 8px 32px rgba(13,77,124,0.08)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '0.75rem' }}>
          <ShieldCheck size={22} color="var(--uid-teal)" />
          <h1 style={{ margin: 0, fontFamily: "'Cormorant Garamond', serif", fontSize: '26px', color: 'var(--uid-navy)' }}>
            <em>Authenticator</em>
          </h1>
        </div>
        <p style={{ fontSize: '14px', color: 'var(--text-mid)', margin: '0 0 1.25rem', fontFamily: "'DM Sans', sans-serif" }}>
          Enter the 6-digit code from your authenticator app to access the admin dashboard.
        </p>
        <form onSubmit={handleSubmit} noValidate>
          {error && (
            <div style={{ padding: '10px 14px', fontSize: '13px', color: '#dc2626', background: 'rgba(220,38,38,0.06)', borderRadius: '10px', marginBottom: '1rem' }}>
              {error}
            </div>
          )}
          <AuthInput
            id="admin-mfa-challenge"
            label="Authentication code"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="000000"
            value={code}
            onChange={setCode}
            disabled={loading}
          />
          <AuthButton type="submit" loading={loading}>
            {loading ? 'Verifying…' : 'Continue'}
          </AuthButton>
        </form>
      </div>
    </div>
  );
}