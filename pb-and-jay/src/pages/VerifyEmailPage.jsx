import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import './LoginPage.css';

// Landing page for the link in the verification email. The token is consumed
// by an explicit POST, never by merely opening the link.
const VerifyEmailPage = () => {
  const { authFetch, refreshSession } = useAuth();
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token');
  const [status, setStatus] = useState(token ? 'working' : 'missing'); // working | done | failed | missing
  const [error, setError] = useState('');

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    authFetch('/api/auth/verify-email', { method: 'POST', body: JSON.stringify({ token }) })
      .then(async () => {
        await refreshSession().catch(() => {}); // only works if signed in; harmless otherwise
        if (!cancelled) setStatus('done');
      })
      .catch(err => {
        if (cancelled) return;
        setError(err.message || 'Verification failed.');
        setStatus('failed');
      });
    return () => { cancelled = true; };
  }, [token]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="auth-card__logo">
          <span className="auth-card__logo-pb">PB</span>
          <span className="auth-card__logo-amp">&amp;</span>
          <span className="auth-card__logo-jay">Jay</span>
        </div>
        <p className="auth-card__subtitle">Verify email</p>
        {status === 'working' && <p className="auth-card__body">Verifying your email…</p>}
        {status === 'done' && <p className="auth-card__body">Your email is verified. Thank you!</p>}
        {status === 'missing' && <p className="auth-card__body">This link is missing its verification token.</p>}
        {status === 'failed' && <p className="auth-card__body">{error}</p>}
        <p className="auth-card__footer">
          <Link to="/dashboard" className="auth-link">Continue</Link>
        </p>
      </div>
    </div>
  );
};

export default VerifyEmailPage;
