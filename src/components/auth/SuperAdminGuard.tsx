import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { resolveAdminMfaState, type AdminMfaState } from '../../lib/adminMfa';
import AdminMfaChallenge from './AdminMfaChallenge';

interface SuperAdminGuardProps {
  children: ReactNode;
}

// Protects /admin — requires super_admin + MFA (AAL2).
export default function SuperAdminGuard({ children }: SuperAdminGuardProps) {
  const { isAuthenticated, isSuperAdmin, isLoading } = useAuth();
  const location = useLocation();
  const [mfaState, setMfaState] = useState<AdminMfaState>('loading');

  const refreshMfa = useCallback(async () => {
    setMfaState('loading');
    const next = await resolveAdminMfaState();
    setMfaState(next);
  }, []);

  useEffect(() => {
    if (isLoading || !isAuthenticated || !isSuperAdmin) return;
    void refreshMfa();
  }, [isLoading, isAuthenticated, isSuperAdmin, refreshMfa]);

  if (isLoading || (isAuthenticated && isSuperAdmin && mfaState === 'loading')) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'linear-gradient(165deg, #F0F9FF 0%, #EAF5F5 35%, #F7FAFC 65%, #FFFFFF 100%)' }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '1rem' }}>
          <svg className="animate-spin" width="32" height="32" viewBox="0 0 24 24" fill="none" style={{ color: 'var(--uid-teal)' }} aria-hidden="true">
            <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" opacity="0.25" />
            <path d="M4 12a8 8 0 018-8" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
          </svg>
          <p style={{ fontSize: '13px', color: 'var(--text-mid)', fontFamily: "'DM Sans', sans-serif" }}>Loading…</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    const redirect = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?redirect=${redirect}`} replace />;
  }
  if (!isSuperAdmin) return <Navigate to="/unauthorized" replace />;

  if (mfaState === 'needs-enroll') {
    return <Navigate to="/admin/mfa/enroll" replace />;
  }

  if (mfaState === 'needs-verify') {
    return <AdminMfaChallenge onVerified={() => void refreshMfa()} />;
  }

  return <>{children}</>;
}