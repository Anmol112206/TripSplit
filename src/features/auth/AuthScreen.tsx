import React, { useState } from 'react';
import {
  Compass,
  Lock,
  Mail,
  QrCode,
  ShieldCheck,
  Sparkles,
  User,
  Users,
} from 'lucide-react';
import { Button, Card, ErrorState, InputLabel, inputCls } from '../../components/ui';
import {
  setAuthMode,
  signInGuest,
  signInWithEmail,
  signUpWithEmail,
  type AppUser,
} from '../../lib/dataService';
import { isSupabaseConfigured, supabaseProjectUrl } from '../../lib/supabase';

export function AuthScreen({
  onAuthenticated,
  pendingJoinCode,
  prefillEmail,
}: {
  onAuthenticated: (user: AppUser) => void;
  pendingJoinCode?: string | null;
  prefillEmail?: string | null;
}) {
  const [authTab, setAuthTab] = useState<'signin' | 'signup'>(
    prefillEmail ? 'signup' : 'signin',
  );
  const [email, setEmail] = useState(prefillEmail ?? '');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [guestName, setGuestName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function handleEmailSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      if (isSupabaseConfigured) setAuthMode('supabase');
      if (authTab === 'signup') {
        const res = await signUpWithEmail({ email, password, displayName });
        if (res.needsEmailConfirmation) {
          setNotice(
            'Account created! Check your email inbox to confirm your address before signing in (or disable "Confirm email" in Supabase Authentication -> Providers -> Email for instant sign-up).',
          );
          setAuthTab('signin');
        } else if (res.user) {
          onAuthenticated(res.user);
        }
      } else {
        const user = await signInWithEmail({ email, password });
        onAuthenticated(user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  }

  async function handleGuestSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      if (isSupabaseConfigured) setAuthMode('supabase');
      const user = await signInGuest(guestName);
      onAuthenticated(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Guest sign-in failed.');
    } finally {
      setLoading(false);
    }
  }

  async function handleSandboxEnter() {
    setError(null);
    setLoading(true);
    try {
      setAuthMode('sandbox');
      const user = await signInGuest(guestName.trim() || displayName.trim() || 'Aman');
      onAuthenticated(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open sandbox');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen w-full lg:grid lg:grid-cols-12">
      {/* Left Hero Showcase */}
      <section className="hero-mesh relative flex flex-col border-b border-white/10 px-5 py-8 text-white sm:px-8 lg:col-span-7 lg:min-h-screen lg:border-r lg:border-b-0 lg:px-14 lg:py-12 xl:px-20">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-teal-400 via-emerald-400 to-fuchsia-500 p-[1px] shadow-lg shadow-teal-500/25">
            <div className="flex h-full w-full items-center justify-center rounded-[15px] bg-slate-950/90">
              <Compass className="h-6 w-6 text-teal-300" />
            </div>
          </div>
          <div>
            <span className="text-lg font-extrabold tracking-tight text-white">
              TripSplit
            </span>
            <span className="ml-2 rounded-full border border-fuchsia-400/30 bg-fuchsia-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-fuchsia-200">
              Expedition Ledger
            </span>
          </div>
        </div>

        <div className="my-8 space-y-6 lg:my-auto lg:max-w-2xl">
          <h1 className="text-3xl font-extrabold tracking-tight text-white sm:text-4xl xl:text-5xl xl:leading-[1.12]">
            Plan wild multi-stop trips.
            <br />
            <span className="bg-gradient-to-r from-teal-300 via-cyan-200 to-fuchsia-300 bg-clip-text text-transparent">
              Split fair. Settle in seconds.
            </span>
          </h1>
          <p className="max-w-xl text-sm leading-relaxed text-slate-300 sm:text-base">
            Built for road trips, treks, and group getaways. Handle late joiners, early exits, unanimous deletion protection, UPI QR tracking, and minimum-transfer settlements without awkward group-chat math.
          </p>

          <div className="grid grid-cols-1 gap-3 pt-2 sm:grid-cols-3">
            <div className="rounded-2xl border border-white/15 bg-white/8 p-4 backdrop-blur-md transition hover:border-teal-400/40 hover:bg-white/12">
              <ShieldCheck className="mb-2 h-5 w-5 text-teal-300" />
              <div className="text-xs font-bold text-white">Unanimous Delete Lock</div>
              <div className="mt-1 text-[11px] text-slate-300">
                Nobody can delete shared bills alone. Every member must accept.
              </div>
            </div>
            <div className="rounded-2xl border border-white/15 bg-white/8 p-4 backdrop-blur-md transition hover:border-fuchsia-400/40 hover:bg-white/12">
              <QrCode className="mb-2 h-5 w-5 text-fuchsia-300" />
              <div className="text-xs font-bold text-white">UPI QR &amp; Confirm</div>
              <div className="mt-1 text-[11px] text-slate-300">
                Instant QR scan &amp; payee confirmation before balances shift.
              </div>
            </div>
            <div className="rounded-2xl border border-white/15 bg-white/8 p-4 backdrop-blur-md transition hover:border-amber-400/40 hover:bg-white/12">
              <Users className="mb-2 h-5 w-5 text-amber-300" />
              <div className="text-xs font-bold text-white">Vault, Polls &amp; Rally</div>
              <div className="mt-1 text-[11px] text-slate-300">
                Shared tickets &amp; photos, live route polls, and meetup pins.
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Right Auth Column */}
      <section className="flex flex-col justify-center px-4 py-8 sm:px-8 lg:col-span-5 lg:px-12 xl:px-16">
        <div className="mx-auto w-full max-w-md space-y-5">
          {pendingJoinCode && (
            <div className="rounded-2xl border border-teal-200 bg-teal-50 p-3.5 text-center text-sm text-teal-950 shadow-sm">
              Joining trip code{' '}
              <span className="font-mono font-bold tracking-wider text-teal-700">
                {pendingJoinCode}
              </span>{' '}
              right after sign-in.
            </div>
          )}

          <Card className="space-y-5 border-slate-200/90 p-5 shadow-xl sm:p-7">
            <div>
              <h2 className="text-xl font-bold text-slate-900">
                {authTab === 'signin' ? 'Welcome back, traveler' : 'Start your trip account'}
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Sign in with email &amp; password so teammates can add you directly by email.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200 bg-slate-100/90 p-1">
              <button
                type="button"
                onClick={() => {
                  setAuthTab('signin');
                  setError(null);
                }}
                className={`min-h-10 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  authTab === 'signin'
                    ? 'bg-gradient-to-r from-teal-600 to-emerald-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthTab('signup');
                  setError(null);
                }}
                className={`min-h-10 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  authTab === 'signup'
                    ? 'bg-gradient-to-r from-teal-600 to-emerald-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Create Account
              </button>
            </div>

            {error && <ErrorState message={error} />}

            {notice && (
              <div className="rounded-xl border border-teal-200 bg-teal-50 p-3 text-xs text-teal-900">
                {notice}
              </div>
            )}

            <form onSubmit={handleEmailSubmit} className="space-y-3.5">
              {authTab === 'signup' && (
                <div>
                  <InputLabel htmlFor="auth-name">Full / Display name</InputLabel>
                  <div className="relative">
                    <User className="pointer-events-none absolute top-3.5 left-3 h-4 w-4 text-slate-400" />
                    <input
                      id="auth-name"
                      type="text"
                      required
                      maxLength={60}
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="e.g., Aman Agarwal"
                      className={`${inputCls} pl-9`}
                    />
                  </div>
                </div>
              )}

              <div>
                <InputLabel htmlFor="auth-email">Email address</InputLabel>
                <div className="relative">
                  <Mail className="pointer-events-none absolute top-3.5 left-3 h-4 w-4 text-slate-400" />
                  <input
                    id="auth-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className={`${inputCls} pl-9`}
                  />
                </div>
              </div>

              <div>
                <InputLabel htmlFor="auth-pass">Password</InputLabel>
                <div className="relative">
                  <Lock className="pointer-events-none absolute top-3.5 left-3 h-4 w-4 text-slate-400" />
                  <input
                    id="auth-pass"
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 6 characters"
                    className={`${inputCls} pl-9`}
                  />
                </div>
              </div>

              <Button type="submit" className="w-full" loading={loading}>
                {authTab === 'signup' ? 'Create Account & Continue' : 'Sign In with Email'}
              </Button>
            </form>

            <div className="relative py-1 text-center text-xs text-slate-400">
              <span className="bg-white px-2">or quick guest access</span>
              <div className="absolute inset-x-0 top-1/2 -z-10 border-t border-slate-200" />
            </div>

            <form onSubmit={handleGuestSubmit} className="flex gap-2">
              <input
                aria-label="Guest display name"
                type="text"
                required
                maxLength={60}
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                placeholder="Guest name (e.g., Neha)"
                className={inputCls}
              />
              <Button type="submit" variant="outline" loading={loading} className="shrink-0">
                Guest
              </Button>
            </form>

            {!isSupabaseConfigured && (
              <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
                <p className="font-semibold">Supabase anon key not set in environment</p>
                <p>
                  Project URL:{' '}
                  <span className="font-mono break-all">{supabaseProjectUrl || '(none)'}</span>.
                  Add <code className="font-mono">VITE_SUPABASE_ANON_KEY</code> in{' '}
                  <code className="font-mono">.env.local</code> and run{' '}
                  <code className="font-mono">npm run db:deploy</code>.
                </p>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="w-full"
                  onClick={handleSandboxEnter}
                >
                  <Sparkles className="h-4 w-4 text-teal-600" />
                  Try Local Sandbox
                </Button>
              </div>
            )}
          </Card>
        </div>
      </section>
    </div>
  );
}
