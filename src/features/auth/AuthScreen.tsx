import React, { useState } from 'react';
import { Compass, Lock, Mail, ShieldCheck, Sparkles, User, Users } from 'lucide-react';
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
    <div className="min-h-screen bg-slate-50 px-4 py-8">
      <div className="mx-auto max-w-md space-y-5">
        <div className="text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-teal-700 text-white shadow-sm">
            <Compass className="h-6 w-6" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">TripSplit</h1>
          <p className="mt-1 text-sm text-slate-600">
            Plan multi-stop trips, protect shared expenses, and settle in the fewest transfers.
          </p>
        </div>

        {pendingJoinCode && (
          <div className="rounded-2xl border border-teal-200 bg-teal-50 p-3 text-center text-sm text-teal-900">
            Joining trip code <span className="font-mono font-bold">{pendingJoinCode}</span> after sign-in.
          </div>
        )}

        <Card className="space-y-4">
          <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => {
                setAuthTab('signin');
                setError(null);
              }}
              className={`min-h-10 rounded-lg text-xs font-semibold transition ${
                authTab === 'signin'
                  ? 'bg-white text-slate-900 shadow-xs'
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
              className={`min-h-10 rounded-lg text-xs font-semibold transition ${
                authTab === 'signup'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Create Account
            </button>
          </div>

          {error && <ErrorState message={error} />}

          {notice && (
            <div className="rounded-xl border border-teal-200 bg-teal-50 p-3 text-xs text-teal-950">
              {notice}
            </div>
          )}

          <form onSubmit={handleEmailSubmit} className="space-y-3">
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
            <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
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
                <Sparkles className="h-4 w-4 text-teal-700" />
                Try Local Sandbox
              </Button>
            </div>
          )}
        </Card>

        <div className="grid grid-cols-2 gap-3 text-xs text-slate-600">
          <div className="rounded-xl border border-slate-200 bg-white p-3">
            <ShieldCheck className="mb-1 h-4 w-4 text-teal-700" />
            <div className="font-semibold text-slate-900">Expense Protection</div>
            <div>Shared edits require worse-off approval. No silent deletes.</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-3">
            <Users className="mb-1 h-4 w-4 text-teal-700" />
            <div className="font-semibold text-slate-900">Invite by Email</div>
            <div>Add teammates by email so trips appear on everyone&apos;s account.</div>
          </div>
        </div>
      </div>
    </div>
  );
}
