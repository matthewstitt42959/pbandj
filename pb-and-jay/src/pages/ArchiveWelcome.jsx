import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import './LoginPage.css';

/** For someone signed in to Broken Archive but new to PB & Jay: pick a name, or connect an old account. */
export default function ArchiveWelcome() {
  const { archive, startWithArchive, connectArchive } = useAuth();
  const [connecting, setConnecting] = useState(archive.hasAccount);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    const value = name => e.target[name]?.value.trim() ?? ''; // read from the page: phone autofill can skip onChange
    setError('');
    setBusy(true);
    try {
      const user = connecting
        ? await connectArchive(value('email') || archive.email, e.target.password.value)
        : await startWithArchive(value('displayName'));
      // A full page load, so the game starts fresh as this player.
      window.location.assign(user.characters?.some(c => !c.isRetired) ? '/pbj' : '/character/create');
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="auth-card__logo">
          <span className="auth-card__logo-pb">PB</span>
          <span className="auth-card__logo-amp">&amp;</span>
          <span className="auth-card__logo-jay">Jay</span>
        </div>
        <p className="auth-card__subtitle">{connecting ? 'Welcome back' : 'You are signed in'}</p>
        <p className="auth-card__body">
          {connecting
            ? <>Enter your PB &amp; Jay password one last time to connect it to your Broken Archive account. After this, one sign-in does both.</>
            : 'What should the table call you? Then you can make your character.'}
        </p>
        <form key={connecting ? 'connect' : 'start'} onSubmit={submit} className="auth-form">
          {connecting ? (
            <>
              <label className="auth-label" htmlFor="email">PB &amp; Jay email</label>
              <input id="email" name="email" type="email" className="auth-input" defaultValue={archive.hasAccount ? archive.email : ''} autoComplete="email" autoCapitalize="none" required />
              <label className="auth-label" htmlFor="password">PB &amp; Jay password</label>
              <input id="password" name="password" type="password" className="auth-input" autoComplete="current-password" required />
            </>
          ) : (
            <>
              <label className="auth-label" htmlFor="displayName">Your name at the table</label>
              <input id="displayName" name="displayName" type="text" className="auth-input" defaultValue={archive.name} minLength={2} maxLength={40} autoComplete="nickname" required />
            </>
          )}
          {error && <div className="auth-error-box" role="alert"><span className="auth-error-icon">!</span><span>{error}</span></div>}
          <button type="submit" className="btn btn--primary auth-submit" disabled={busy}>{busy ? 'One moment…' : connecting ? 'Connect my account' : 'Start playing'}</button>
        </form>
        {connecting && <p className="auth-card__footer"><Link to="/forgot-password" className="auth-link">Forgot your PB &amp; Jay password?</Link></p>}
        {!archive.hasAccount && (
          <p className="auth-card__footer">
            <button type="button" className="auth-link-btn" onClick={() => { setError(''); setConnecting(c => !c); }}>
              {connecting ? 'I am new here' : 'I already have a PB & Jay account'}
            </button>
          </p>
        )}
      </div>
    </div>
  );
}
