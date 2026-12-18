import React, { useEffect, useState } from 'react';
import type { ConfirmationResult } from 'firebase/auth';
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  Mail,
  Phone,
  RefreshCw,
  ShieldAlert,
  User as UserIcon,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { COUNTRIES } from '../lib/catalogDefaults';
import { formatFirebaseAuthError } from '../lib/firebase';
import { XeqiLogo } from './XeqiLogo';

type AuthMode = 'welcome' | 'email_login' | 'email_signup' | 'phone' | 'forgot';

export const AuthScreen: React.FC<{ needsVerificationOnly?: boolean }> = ({ needsVerificationOnly = false }) => {
  const {
    firebaseUser,
    loginWithGoogle,
    loginWithEmail,
    registerWithEmail,
    resendVerificationEmail,
    refreshVerificationState,
    sendPasswordReset,
    startPhoneSignIn,
    logout,
  } = useAuth();

  const [showSplash, setShowSplash] = useState(!needsVerificationOnly);
  const [mode, setMode] = useState<AuthMode>('welcome');
  const [agreedTerms, setAgreedTerms] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [username, setUsername] = useState('');
  const [countryCode, setCountryCode] = useState('PK');
  const [phone, setPhone] = useState('+92');
  const [otp, setOtp] = useState('');
  const [confirmation, setConfirmation] = useState<ConfirmationResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  useEffect(() => {
    if (!showSplash) return;
    const timer = window.setTimeout(() => setShowSplash(false), 950);
    return () => window.clearTimeout(timer);
  }, [showSplash]);

  if (showSplash) {
    return (
      <div className="min-h-screen relative overflow-hidden bg-[#080511] flex flex-col items-center justify-center p-6">
        <div className="pointer-events-none absolute -top-28 -left-24 w-96 h-96 rounded-full bg-blue-600/25 blur-3xl" />
        <div className="pointer-events-none absolute top-1/3 -right-24 w-96 h-96 rounded-full bg-fuchsia-600/25 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 left-1/4 w-96 h-96 rounded-full bg-purple-700/30 blur-3xl" />
        <div className="relative z-10 flex flex-col items-center">
          <XeqiLogo size="splash" showTagline />
          <div className="mt-10 w-8 h-8 rounded-full border-2 border-purple-500/25 border-t-purple-400 animate-spin" />
        </div>
      </div>
    );
  }

  if (needsVerificationOnly && firebaseUser) {
    return (
      <div className="min-h-screen relative overflow-hidden bg-[#080511] flex items-center justify-center p-4">
        <div className="pointer-events-none absolute -top-24 -left-24 w-96 h-96 rounded-full bg-purple-700/25 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 -right-24 w-96 h-96 rounded-full bg-blue-600/20 blur-3xl" />
        <div className="relative z-10 max-w-md w-full rounded-3xl bg-[#140F22]/90 border border-purple-400/25 backdrop-blur-xl p-7 space-y-5 text-center shadow-2xl">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-gradient-to-br from-purple-500 to-pink-500 flex items-center justify-center">
            <Mail className="w-7 h-7 text-white" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-2xl font-display font-bold text-white">Verify Your Email</h1>
            <p className="text-sm text-purple-200/80">
              We sent a verification link to <span className="font-semibold text-white">{firebaseUser.email}</span>.
              Verify your email to unlock live streaming, voice parties, and gifting.
            </p>
          </div>
          {errorMsg && <p className="text-xs text-rose-300 bg-rose-500/15 border border-rose-400/25 rounded-xl p-3">{errorMsg}</p>}
          {infoMsg && <p className="text-xs text-emerald-300 bg-emerald-500/15 border border-emerald-400/25 rounded-xl p-3">{infoMsg}</p>}
          <div className="space-y-2.5">
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setErrorMsg('');
                try {
                  const verified = await refreshVerificationState();
                  if (!verified) {
                    setInfoMsg('Email is not verified yet. Please check your inbox and click the link.');
                  }
                } catch (err) {
                  setErrorMsg(formatFirebaseAuthError(err));
                } finally {
                  setBusy(false);
                }
              }}
              className="w-full min-h-[46px] rounded-xl bg-gradient-to-r from-purple-600 via-pink-500 to-blue-500 text-sm font-semibold text-white flex items-center justify-center gap-2 hover:opacity-95 transition-opacity disabled:opacity-60"
            >
              <RefreshCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} />
              I Verified My Email
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setErrorMsg('');
                try {
                  await resendVerificationEmail();
                  setInfoMsg('Verification email resent. Check your inbox and spam folder.');
                } catch (err) {
                  setErrorMsg(formatFirebaseAuthError(err));
                } finally {
                  setBusy(false);
                }
              }}
              className="w-full min-h-[44px] rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-sm font-medium text-white transition-colors"
            >
              Resend Verification Email
            </button>
            <button
              type="button"
              onClick={() => logout()}
              className="w-full min-h-[40px] text-xs font-medium text-purple-200/75 hover:text-white transition-colors"
            >
              Sign Out &amp; Use Another Account
            </button>
          </div>
        </div>
      </div>
    );
  }

  const handleGoogle = async () => {
    if (!agreedTerms) {
      setErrorMsg('Please confirm you are 18+ and accept the Terms of Service and Privacy Policy.');
      return;
    }
    setBusy(true);
    setErrorMsg('');
    try {
      await loginWithGoogle();
    } catch (err) {
      setErrorMsg(formatFirebaseAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!agreedTerms) {
      setErrorMsg('Please confirm you are 18+ and accept the Terms of Service.');
      return;
    }
    setBusy(true);
    setErrorMsg('');
    setInfoMsg('');
    try {
      if (mode === 'email_login') {
        await loginWithEmail(email, password);
      } else if (mode === 'email_signup') {
        const selectedCountry = COUNTRIES.find((c) => c.code === countryCode) || COUNTRIES[0];
        await registerWithEmail({
          email,
          password,
          username,
          country: selectedCountry.name,
          countryCode: selectedCountry.code,
        });
      } else if (mode === 'forgot') {
        await sendPasswordReset(email);
        setInfoMsg('Password reset link sent to your email address.');
      }
    } catch (err) {
      setErrorMsg(formatFirebaseAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handlePhoneSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!agreedTerms) {
      setErrorMsg('Please confirm you are 18+ and accept the Terms of Service.');
      return;
    }
    setBusy(true);
    setErrorMsg('');
    try {
      if (!confirmation) {
        const result = await startPhoneSignIn(phone, 'xeqi-recaptcha-container');
        setConfirmation(result);
        setInfoMsg('Verification code sent via SMS.');
      } else {
        await confirmation.confirm(otp);
      }
    } catch (err) {
      setErrorMsg(formatFirebaseAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen relative overflow-hidden bg-[#080511] flex items-center justify-center p-4 sm:p-8">
      {/* Ambient Cosmic Light Waves */}
      <div className="pointer-events-none absolute -top-24 -left-24 w-96 h-96 rounded-full bg-purple-600/25 blur-3xl" />
      <div className="pointer-events-none absolute top-1/4 -right-24 w-80 h-80 rounded-full bg-fuchsia-600/20 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-24 left-1/3 w-96 h-96 rounded-full bg-blue-600/25 blur-3xl" />

      <div className="relative z-10 w-full max-w-5xl grid lg:grid-cols-2 gap-8 items-center">
        {/* Brand Showcase Side (Desktop) */}
        <div className="hidden lg:flex flex-col space-y-6 pr-6">
          <XeqiLogo size="lg" showTagline />
          <h1 className="text-4xl font-display font-extrabold leading-tight text-white">
            Go live in HD, host voice parties, and connect worldwide.
          </h1>
          <p className="text-base text-purple-100/80 leading-relaxed max-w-md">
            Stream your moments with ultra-low latency Agora video, open multi-seat voice lounges with animated themes, and celebrate creators with interactive gifts.
          </p>
          <div className="grid grid-cols-3 gap-4 pt-2 max-w-md">
            <div className="rounded-2xl bg-[#140F22]/90 border border-purple-500/25 p-4">
              <p className="text-lg font-display font-bold text-white">Live HD</p>
              <p className="text-xs text-purple-200/75 mt-1">Real-time camera &amp; audio rooms</p>
            </div>
            <div className="rounded-2xl bg-[#140F22]/90 border border-purple-500/25 p-4">
              <p className="text-lg font-display font-bold text-white">8-Seat Voice</p>
              <p className="text-xs text-purple-200/75 mt-1">Isolated party lounges</p>
            </div>
            <div className="rounded-2xl bg-[#140F22]/90 border border-purple-500/25 p-4">
              <p className="text-lg font-display font-bold text-white">VIP &amp; Gifts</p>
              <p className="text-xs text-purple-200/75 mt-1">Atomic coin wallet ledger</p>
            </div>
          </div>
        </div>

        {/* Auth Card */}
        <div className="w-full max-w-md mx-auto rounded-3xl bg-[#140F22]/90 border border-purple-400/25 backdrop-blur-2xl p-6 sm:p-8 shadow-2xl space-y-6">
          <div className="flex items-center justify-center lg:hidden">
            <XeqiLogo size="splash" showTagline />
          </div>

          {mode !== 'welcome' && (
            <button
              type="button"
              onClick={() => {
                setMode('welcome');
                setErrorMsg('');
                setInfoMsg('');
                setConfirmation(null);
              }}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-purple-200 hover:text-white transition-colors min-h-[40px]"
            >
              <ArrowLeft className="w-4 h-4" />
              Back to Sign-In Options
            </button>
          )}

          {errorMsg && (
            <div className="flex items-start gap-2.5 rounded-xl bg-rose-500/15 border border-rose-400/30 p-3 text-xs text-rose-200">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-rose-300" />
              <span>{errorMsg}</span>
            </div>
          )}

          {infoMsg && (
            <div className="flex items-start gap-2.5 rounded-xl bg-emerald-500/15 border border-emerald-400/30 p-3 text-xs text-emerald-200">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-300" />
              <span>{infoMsg}</span>
            </div>
          )}

          {mode === 'welcome' && (
            <div className="space-y-4">
              <div className="space-y-1">
                <h2 className="text-2xl font-display font-bold text-white">Welcome to XEQI LIVE</h2>
                <p className="text-xs text-purple-200/80">Sign in with your verified account to start streaming or join rooms.</p>
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={handleGoogle}
                className="w-full min-h-[48px] px-4 rounded-full bg-white text-slate-900 font-semibold text-sm flex items-center justify-center gap-3 shadow-lg hover:bg-slate-100 active:scale-[0.99] transition-all disabled:opacity-60"
              >
                <svg className="w-5 h-5" viewBox="0 0 24 24">
                  <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                  <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                  <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
                  <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
                </svg>
                Continue with Google
              </button>

              <div className="flex items-center gap-3 py-1">
                <div className="h-px flex-1 bg-white/15" />
                <span className="text-[11px] text-purple-200/70">More Login Methods</span>
                <div className="h-px flex-1 bg-white/15" />
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <button
                  type="button"
                  onClick={() => setMode('email_login')}
                  className="min-h-[48px] rounded-2xl bg-white/10 hover:bg-white/15 border border-white/15 flex flex-col items-center justify-center gap-1 py-2 text-xs font-medium text-white transition-colors"
                >
                  <Mail className="w-4 h-4 text-pink-300" />
                  Email
                </button>
                <button
                  type="button"
                  onClick={() => setMode('email_signup')}
                  className="min-h-[48px] rounded-2xl bg-white/10 hover:bg-white/15 border border-white/15 flex flex-col items-center justify-center gap-1 py-2 text-xs font-medium text-white transition-colors"
                >
                  <UserIcon className="w-4 h-4 text-purple-300" />
                  Sign Up
                </button>
                <button
                  type="button"
                  onClick={() => setMode('phone')}
                  className="min-h-[48px] rounded-2xl bg-white/10 hover:bg-white/15 border border-white/15 flex flex-col items-center justify-center gap-1 py-2 text-xs font-medium text-white transition-colors"
                >
                  <Phone className="w-4 h-4 text-blue-300" />
                  Phone
                </button>
              </div>
            </div>
          )}

          {(mode === 'email_login' || mode === 'email_signup' || mode === 'forgot') && (
            <form onSubmit={handleEmailSubmit} className="space-y-4">
              <h2 className="text-xl font-display font-bold text-white">
                {mode === 'email_login' ? 'Sign In with Email' : mode === 'email_signup' ? 'Create Your Account' : 'Reset Password'}
              </h2>

              {mode === 'email_signup' && (
                <>
                  <div>
                    <label className="block text-xs text-purple-200 mb-1">Display Name</label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      maxLength={32}
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="Your stage name"
                      className="w-full min-h-[44px] px-3.5 rounded-xl bg-black/30 border border-white/15 text-sm text-white placeholder:text-purple-300/40 focus:outline-none focus:border-pink-400"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-purple-200 mb-1">Country / Region</label>
                    <select
                      value={countryCode}
                      onChange={(e) => setCountryCode(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#190B36] border border-white/15 text-sm text-white focus:outline-none focus:border-pink-400"
                    >
                      {COUNTRIES.filter((c) => c.code !== 'ALL').map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.flag} {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </>
              )}

              <div>
                <label className="block text-xs text-purple-200 mb-1">Email Address</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-black/30 border border-white/15 text-sm text-white placeholder:text-purple-300/40 focus:outline-none focus:border-pink-400"
                />
              </div>

              {mode !== 'forgot' && (
                <div>
                  <label className="block text-xs text-purple-200 mb-1">Password</label>
                  <div className="relative">
                    <input
                      type={showPass ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Minimum 6 characters"
                      className="w-full min-h-[44px] pl-3.5 pr-11 rounded-xl bg-black/30 border border-white/15 text-sm text-white placeholder:text-purple-300/40 focus:outline-none focus:border-pink-400"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass((v) => !v)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 flex items-center justify-center text-purple-200 hover:text-white"
                      aria-label="Toggle password visibility"
                    >
                      {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="w-full min-h-[46px] rounded-xl bg-gradient-to-r from-purple-600 via-pink-500 to-blue-500 text-sm font-semibold text-white flex items-center justify-center gap-2 hover:opacity-95 transition-opacity disabled:opacity-60"
              >
                <Lock className="w-4 h-4" />
                {busy
                  ? 'Please wait...'
                  : mode === 'email_login'
                  ? 'Sign In'
                  : mode === 'email_signup'
                  ? 'Create Account'
                  : 'Send Reset Link'}
              </button>

              <div className="flex items-center justify-between text-xs text-purple-200/80 pt-1">
                {mode === 'email_login' ? (
                  <>
                    <button type="button" onClick={() => setMode('forgot')} className="hover:text-white underline">
                      Forgot password?
                    </button>
                    <button type="button" onClick={() => setMode('email_signup')} className="hover:text-white font-semibold">
                      Create account
                    </button>
                  </>
                ) : (
                  <button type="button" onClick={() => setMode('email_login')} className="hover:text-white font-semibold">
                    Already have an account? Sign in
                  </button>
                )}
              </div>
            </form>
          )}

          {mode === 'phone' && (
            <form onSubmit={handlePhoneSubmit} className="space-y-4">
              <h2 className="text-xl font-display font-bold text-white">Phone Sign-In</h2>
              <p className="text-xs text-purple-200/80">
                Requires Firebase Phone Authentication enabled in Firebase Console.
              </p>
              {!confirmation ? (
                <div>
                  <label className="block text-xs text-purple-200 mb-1">Phone Number (E.164 format)</label>
                  <input
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+923001234567"
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-black/30 border border-white/15 text-sm text-white focus:outline-none focus:border-pink-400"
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-xs text-purple-200 mb-1">6-Digit SMS Code</label>
                  <input
                    type="text"
                    required
                    maxLength={6}
                    value={otp}
                    onChange={(e) => setOtp(e.target.value)}
                    placeholder="123456"
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-black/30 border border-white/15 text-sm text-white font-mono tracking-widest focus:outline-none focus:border-pink-400"
                  />
                </div>
              )}
              <div id="xeqi-recaptcha-container" />
              <button
                type="submit"
                disabled={busy}
                className="w-full min-h-[46px] rounded-xl bg-gradient-to-r from-purple-600 via-pink-500 to-blue-500 text-sm font-semibold text-white font-semibold hover:opacity-95 transition-opacity disabled:opacity-60"
              >
                {busy ? 'Verifying...' : confirmation ? 'Verify Code & Sign In' : 'Send SMS Code'}
              </button>
            </form>
          )}

          <label className="flex items-start gap-2.5 text-xs text-purple-200/80 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={agreedTerms}
              onChange={(e) => setAgreedTerms(e.target.checked)}
              className="mt-0.5 rounded border-white/30 bg-white/10 accent-pink-500"
            />
            <span>
              I confirm I am <strong className="text-white">18+</strong> and agree to the XEQI LIVE Community Guidelines, Terms of Service, and Privacy Policy.
            </span>
          </label>
        </div>
      </div>
    </div>
  );
};
