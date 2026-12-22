import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Eye, EyeOff, KeyRound, LogIn } from 'lucide-react';
import { setWebToken, webApi } from '../api';
import {
  consumeWebGoogleRedirectResult,
  exchangeGoogleIdTokenViaFirebase,
  isGoogleRedirectPending,
  loadGoogleIdentityScript,
  resendWebVerification,
  sendWebPasswordReset,
  signInWebEmailPassword,
  signInWebGoogle,
  signInWebGooglePopupOnly,
  signOutWebFirebase,
} from '../firebase';
import { GoogleGLogo, GuardiansUmbrellaSvg } from './BrandMark';

export function LoginView({ onSuccess }: { onSuccess: () => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [mode, setMode] = useState<'LOGIN' | 'FORGOT' | 'VERIFY'>('LOGIN');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [gsiClientId, setGsiClientId] = useState<string>(() => ((import.meta.env.VITE_GOOGLE_CLIENT_ID || '').trim()));
  const gsiBtnRef = useRef<HTMLDivElement | null>(null);
  const onSuccessRef = useRef(onSuccess);
  onSuccessRef.current = onSuccess;

  useEffect(() => {
    let alive = true;
    webApi
      .getAuthConfig()
      .then((cfg) => {
        if (alive && cfg?.googleClientId) {
          setGsiClientId((prev) => prev || cfg.googleClientId);
        }
      })
      .catch(() => {
        // Optional progressive enhancement for inline Google Identity button
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!gsiClientId || mode !== 'LOGIN' || !gsiBtnRef.current) return;
    let cancelled = false;
    loadGoogleIdentityScript()
      .then(() => {
        if (cancelled || !gsiBtnRef.current) return;
        const g = (
          window as unknown as {
            google?: {
              accounts?: {
                id?: {
                  initialize(cfg: Record<string, unknown>): void;
                  renderButton(el: HTMLElement, opts: Record<string, unknown>): void;
                };
              };
            };
          }
        ).google;
        const idApi = g?.accounts?.id;
        if (!idApi) return;
        idApi.initialize({
          client_id: gsiClientId,
          callback: async (response: { credential?: string }) => {
            const rawCredential = String(response?.credential || '').trim();
            if (!rawCredential) return;
            setError('');
            setNotice('Verifying Google account…');
            setLoading(true);
            try {
              const tokens = await exchangeGoogleIdTokenViaFirebase(rawCredential);
              const res = await webApi.login(
                tokens.firebaseIdToken ? { firebaseIdToken: tokens.firebaseIdToken } : { idToken: tokens.idToken }
              );
              setWebToken(res.token);
              setNotice('Signed in successfully.');
              onSuccessRef.current();
            } catch (err) {
              setNotice('');
              const msg = err instanceof Error ? err.message : 'Google sign-in failed.';
              setError(msg.includes('AUTH_') ? msg : `AUTH_BACKEND_REJECTED: ${msg}`);
            } finally {
              setLoading(false);
            }
          },
        });
        gsiBtnRef.current.innerHTML = '';
        idApi.renderButton(gsiBtnRef.current, {
          theme: 'outline',
          size: 'large',
          type: 'standard',
          shape: 'rectangular',
          text: 'continue_with',
          width: Math.min(340, gsiBtnRef.current.clientWidth || 320),
        });
      })
      .catch(() => {
        // Keep standard Continue with Google popup button cleanly
      });
    return () => {
      cancelled = true;
    };
  }, [gsiClientId, mode]);

  useEffect(() => {
    let active = true;
    if (isGoogleRedirectPending()) {
      setLoading(true);
      setNotice('Completing Google sign-in…');
    }
    consumeWebGoogleRedirectResult()
      .then(async (res) => {
        if (!res || !active) return;
        setLoading(true);
        setNotice('Verifying SnapNPay account…');
        const loginRes = await webApi.login({ firebaseIdToken: res.firebaseIdToken });
        setWebToken(loginRes.token);
        setNotice('Signed in successfully.');
        onSuccessRef.current();
      })
      .catch((err) => {
        if (!active) return;
        setNotice('');
        const msg = err instanceof Error ? err.message : 'AUTH_GOOGLE_REDIRECT_FAILED: Google sign-in redirect failed.';
        setError(msg.includes('AUTH_') ? msg : `AUTH_BACKEND_REJECTED: ${msg}`);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleEmailSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    if (!email.trim() || !password) {
      setError('Please enter your organization email and password.');
      return;
    }
    setLoading(true);
    try {
      const { firebaseIdToken } = await signInWebEmailPassword(email, password);
      const res = await webApi.login({ firebaseIdToken });
      setWebToken(res.token);
      onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in. Verify email and password.');
    } finally {
      setLoading(false);
    }
  }

  function handleGoogle() {
    setError('');
    setNotice('Completing Google sign-in…');
    setLoading(true);
    signInWebGoogle()
      .then(async (gRes) => {
        if (!gRes) return;
        setNotice('Verifying SnapNPay account…');
        const res = await webApi.login({ firebaseIdToken: gRes.firebaseIdToken });
        setWebToken(res.token);
        setNotice('Signed in successfully.');
        onSuccess();
      })
      .catch((err) => {
        setNotice('');
        const msg = err instanceof Error ? err.message : 'Google sign-in failed.';
        setError(msg.includes('AUTH_') ? msg : `AUTH_BACKEND_REJECTED: ${msg}`);
      })
      .finally(() => {
        setLoading(false);
      });
  }

  async function handleForgot(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    if (!email.trim()) {
      setError('Enter your work email address.');
      return;
    }
    setLoading(true);
    try {
      let shouldRunClientReset = true;
      try {
        const apiRes = await webApi.requestPasswordReset(email.trim().toLowerCase());
        shouldRunClientReset = apiRes.clientTriggerRequired !== false;
      } catch {
        // Fallback cleanly to Firebase client reset
      }
      if (shouldRunClientReset) {
        await sendWebPasswordReset(email);
      }
      setNotice(
        `Password reset email requested for ${email.trim().toLowerCase()}. Check Inbox and Spam folders, then return to sign in.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send reset email.');
    } finally {
      setLoading(false);
    }
  }

  function handleGooglePopupDirect() {
    setError('');
    setNotice('Opening Google sign-in window…');
    setLoading(true);
    signInWebGooglePopupOnly()
      .then(async (gRes) => {
        setNotice('Verifying SnapNPay account…');
        const res = await webApi.login({ firebaseIdToken: gRes.firebaseIdToken });
        setWebToken(res.token);
        setNotice('Signed in successfully.');
        onSuccessRef.current();
      })
      .catch((err) => {
        setNotice('');
        const msg = err instanceof Error ? err.message : 'Google sign-in failed.';
        setError(msg.includes('AUTH_') ? msg : `AUTH_BACKEND_REJECTED: ${msg}`);
      })
      .finally(() => {
        setLoading(false);
      });
  }

  return (
    <div className="auth-center">
      <div className="auth-card">
        <div style={{ textAlign: 'center', marginBottom: 22 }}>
          <div className="brand-logo-box" style={{ width: 64, height: 64, margin: '0 auto 12px' }}>
            <GuardiansUmbrellaSvg size={46} />
          </div>
          <h1 style={{ fontSize: 26, color: 'var(--deep-green)' }}>SnapNPay</h1>
          <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--green)', marginTop: 2 }}>
            Expense &amp; Reimbursement
          </div>
          <div style={{ fontSize: 12.5, color: 'var(--secondary)', marginTop: 3 }}>Guardians of Dreams</div>
        </div>

        {mode === 'VERIFY' ? (
          <div>
            <h2 style={{ fontSize: 18, marginBottom: 8 }}>Verify Your Email</h2>
            <p style={{ fontSize: 13.5, color: 'var(--muted)', lineHeight: 1.5 }}>
              Please click the verification link sent to <strong>{email}</strong>, then sign in again.
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 14 }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={async () => {
                  try {
                    await resendWebVerification();
                    setNotice('Verification email resent.');
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'Failed to resend.');
                  }
                }}
              >
                Resend Verification Email
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={async () => {
                  await signOutWebFirebase();
                  setMode('LOGIN');
                }}
              >
                Back to Sign In
              </button>
            </div>
          </div>
        ) : null}

        {mode === 'FORGOT' ? (
          <form onSubmit={handleForgot}>
            <div className="field">
              <label>Organization Email</label>
              <input
                type="email"
                className="input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@godreams.org"
                required
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <button type="submit" className="btn btn-primary" disabled={loading}>
                <KeyRound size={16} /> Send Reset Link
              </button>
              <button type="button" className="btn btn-secondary" onClick={() => setMode('LOGIN')}>
                Back to Sign In
              </button>
            </div>
          </form>
        ) : null}

        {mode === 'LOGIN' ? (
          <form onSubmit={handleEmailSubmit}>
            <div className="field">
              <label>Email</label>
              <input
                type="email"
                className="input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@godreams.org"
                autoComplete="email"
                required
              />
            </div>
            <div className="field">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label>Password</label>
                <button
                  type="button"
                  onClick={() => setMode('FORGOT')}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'var(--green)',
                    fontSize: 12.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                    marginBottom: 6,
                  }}
                >
                  Forgot Password
                </button>
              </div>
              <div style={{ position: 'relative' }}>
                <input
                  type={showPwd ? 'text' : 'password'}
                  className="input"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  autoComplete="current-password"
                  style={{ paddingRight: 42 }}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPwd((v) => !v)}
                  aria-label="Toggle password visibility"
                  style={{
                    position: 'absolute',
                    right: 8,
                    top: 7,
                    border: 'none',
                    background: 'none',
                    cursor: 'pointer',
                    padding: 6,
                    color: 'var(--muted)',
                  }}
                >
                  {showPwd ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>

            <button type="submit" className="btn btn-primary" style={{ width: '100%' }} disabled={loading}>
              <LogIn size={16} /> {loading ? 'Signing in…' : 'Sign In'}
            </button>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                margin: '16px 0',
                fontSize: 12,
                fontWeight: 700,
                color: 'var(--muted)',
              }}
            >
              <span style={{ flex: 1, height: 1, background: 'var(--border)' }} />
              OR
              <span style={{ flex: 1, height: 1, background: 'var(--border)' }} />
            </div>

            <button
              type="button"
              className="btn btn-secondary"
              style={{ width: '100%', color: '#1f2937' }}
              disabled={loading}
              onClick={handleGoogle}
            >
              <GoogleGLogo size={18} /> Continue with Google
            </button>
            {gsiClientId ? (
              <div
                ref={gsiBtnRef}
                style={{
                  marginTop: 10,
                  display: 'flex',
                  justifyContent: 'center',
                  minHeight: 42,
                }}
              />
            ) : null}
          </form>
        ) : null}

        {error ? (
          <div
            role="alert"
            style={{
              marginTop: 14,
              padding: 12,
              borderRadius: 11,
              background: '#FEF2F2',
              border: '1px solid #FECACA',
              color: '#991B1B',
              fontSize: 13,
              fontWeight: 600,
            }}
          >
            <div>{error}</div>
            {error.includes('AUTH_FIREBASE_SESSION_MISSING') || error.includes('AUTH_GOOGLE_POPUP_BLOCKED') ? (
              <button
                type="button"
                className="btn btn-secondary"
                style={{ width: '100%', marginTop: 10, color: '#142847', background: '#fff' }}
                disabled={loading}
                onClick={handleGooglePopupDirect}
              >
                <GoogleGLogo size={16} /> Try Google Popup Window
              </button>
            ) : null}
          </div>
        ) : null}

        {notice ? (
          <div
            style={{
              marginTop: 14,
              padding: 12,
              borderRadius: 11,
              background: '#DCFCE7',
              border: '1px solid #86EFAC',
              color: '#166534',
              fontSize: 13,
              fontWeight: 600,
            }}
          >
            {notice}
          </div>
        ) : null}

        <div style={{ textAlign: 'center', fontSize: 12, color: 'var(--muted)', fontWeight: 600, marginTop: 18 }}>
          Secure sign-in • Organization controlled access
        </div>
      </div>
    </div>
  );
}
