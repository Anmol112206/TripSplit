import React, { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  Calendar,
  Compass,
  LogOut,
  Luggage,
  MapPin,
  Plus,
  Sparkles,
  UserCheck,
  Users,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  InputLabel,
  LoadingState,
  Modal,
  inputCls,
} from '../../components/ui';
import {
  dataService,
  signOutUser,
  switchSandboxPersona,
  type AppUser,
} from '../../lib/dataService';
import { parseMoneyInputToMinor } from '../../lib/money';
import type { CurrencyCode } from '../../types/domain';

const CURRENCIES: CurrencyCode[] = ['INR', 'USD', 'EUR', 'GBP', 'JPY', 'THB', 'AED', 'SGD'];

export function TripsHome({
  user,
  onUserChanged,
  onOpenTrip,
  initialJoinCode,
}: {
  user: AppUser;
  onUserChanged: (u: AppUser | null) => void;
  onOpenTrip: (tripId: string) => void;
  initialJoinCode?: string | null;
}) {
  const qc = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(Boolean(initialJoinCode));
  const [joinCode, setJoinCode] = useState(initialJoinCode ?? '');
  const [joinName, setJoinName] = useState(user.displayName);
  const [joinUpi, setJoinUpi] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const today = new Date().toISOString().slice(0, 10);
  const nextWeek = new Date(Date.now() + 5 * 86400 * 1000).toISOString().slice(0, 10);
  const [tripName, setTripName] = useState('');
  const [origin, setOrigin] = useState('');
  const [destination, setDestination] = useState('');
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(nextWeek);
  const [currency, setCurrency] = useState<CurrencyCode>('INR');
  const [creatorName, setCreatorName] = useState(user.displayName);
  const [creatorUpi, setCreatorUpi] = useState('');
  const [budgetStr, setBudgetStr] = useState('');

  useEffect(() => {
    if (initialJoinCode) {
      setJoinCode(initialJoinCode);
      setJoinOpen(true);
    }
  }, [initialJoinCode]);

  const tripsQuery = useQuery({
    queryKey: ['my-trips', user.id, user.mode],
    queryFn: () => dataService.listMyTrips(user),
  });

  async function handleCreateTrip(e: React.FormEvent) {
    e.preventDefault();
    setActionError(null);
    if (endDate < startDate) {
      setActionError('End date must be on or after start date.');
      return;
    }
    const budgetMinor = budgetStr.trim()
      ? parseMoneyInputToMinor(budgetStr, currency)
      : null;
    if (budgetStr.trim() && (budgetMinor === null || budgetMinor <= 0)) {
      setActionError('Enter a valid positive budget amount.');
      return;
    }

    setBusy(true);
    try {
      const { tripId } = await dataService.createTrip(user, {
        name: tripName,
        origin,
        destination,
        startDate,
        endDate,
        currency,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata',
        displayName: creatorName || user.displayName,
        upiId: creatorUpi,
        budgetMinor,
      });
      await qc.invalidateQueries({ queryKey: ['my-trips'] });
      setCreateOpen(false);
      onOpenTrip(tripId);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to create trip.');
    } finally {
      setBusy(false);
    }
  }

  async function handleJoinTrip(e: React.FormEvent) {
    e.preventDefault();
    setActionError(null);
    setBusy(true);
    try {
      const { tripId } = await dataService.joinTripByCode(
        user,
        joinCode,
        joinName || user.displayName,
        joinUpi,
      );
      await qc.invalidateQueries({ queryKey: ['my-trips'] });
      setJoinOpen(false);
      onOpenTrip(tripId);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to join trip.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSeedDemo() {
    setActionError(null);
    setBusy(true);
    try {
      const { tripId } = await dataService.seedDemoTrip(user);
      await qc.invalidateQueries({ queryKey: ['my-trips'] });
      onOpenTrip(tripId);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not create demo trip.');
    } finally {
      setBusy(false);
    }
  }

  async function handlePersonaSwitch(persona: string) {
    const next = await switchSandboxPersona(persona);
    onUserChanged(next);
    qc.invalidateQueries({ queryKey: ['my-trips'] });
  }

  const allTrips = tripsQuery.data ?? [];
  const activeCount = allTrips.filter((t) => t.status === 'active').length;

  return (
    <div className="min-h-screen w-full pb-14">
      <a
        href="#trips-main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-xl focus:bg-teal-700 focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white"
      >
        Skip to trips
      </a>
      <header className="sticky top-0 z-20 border-b border-slate-200/80 bg-white/85 backdrop-blur-xl">
        <div className="mx-auto flex w-full max-w-[1600px] items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-10">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-teal-500 via-emerald-500 to-fuchsia-500 text-white shadow-md shadow-teal-500/20">
              <Compass className="h-5 w-5" />
            </div>
            <div>
              <div className="text-base font-extrabold tracking-tight text-slate-900">
                TripSplit
              </div>
              <div className="text-xs text-slate-500">
                Signed in as{' '}
                <span className="font-semibold text-teal-700">{user.displayName}</span>
                {user.email ? ` (${user.email})` : ''}
                {user.mode === 'sandbox' && ' · Sandbox'}
              </div>
            </div>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={async () => {
              await signOutUser();
              onUserChanged(null);
            }}
          >
            <LogOut className="h-4 w-4" />
            <span className="hidden sm:inline">Sign out</span>
          </Button>
        </div>
      </header>

      <main id="trips-main" className="mx-auto w-full max-w-[1600px] space-y-6 px-4 pt-6 sm:px-6 lg:px-10">
        {user.mode === 'sandbox' && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-950">
            <div className="flex items-center gap-2">
              <UserCheck className="h-4 w-4 shrink-0 text-amber-700" />
              <span>
                <strong>Local Sandbox Mode:</strong> switch personas or open two tabs to test approvals &amp; payments.
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {['Aman', 'Riya', 'Karan'].map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => handlePersonaSwitch(p)}
                  className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                    user.displayName.toLowerCase() === p.toLowerCase()
                      ? 'bg-amber-600 text-white'
                      : 'border border-amber-200 bg-white text-amber-900 hover:bg-amber-100'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Full-width Hero Action Banner */}
        <section className="hero-mesh relative overflow-hidden rounded-3xl border border-white/15 p-5 text-white shadow-2xl shadow-black/40 sm:p-8">
          <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
            <div className="space-y-2">
              <div className="inline-flex items-center gap-2 rounded-full border border-teal-400/30 bg-teal-500/15 px-3 py-1 text-xs font-semibold text-teal-200">
                <span>{allTrips.length} Total Trips</span>
                <span>·</span>
                <span>{activeCount} Active</span>
              </div>
              <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
                Ready for the next adventure,{' '}
                <span className="bg-gradient-to-r from-teal-300 via-cyan-200 to-fuchsia-300 bg-clip-text text-transparent">
                  {user.displayName}
                </span>
                ?
              </h1>
              <p className="max-w-2xl text-sm text-slate-300">
                Create a multi-stop trip, invite friends by email or code, or launch a pre-filled Rajasthan demo trip to test the ledger.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 lg:w-auto lg:shrink-0">
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-teal-400 via-emerald-400 to-cyan-400 px-4 py-2.5 text-sm font-bold text-slate-950 shadow-lg shadow-teal-500/25 transition hover:brightness-110 cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                Create Trip
              </button>
              <button
                type="button"
                onClick={() => setJoinOpen(true)}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-2.5 text-sm font-semibold text-white backdrop-blur-xs transition hover:bg-white/20 cursor-pointer"
              >
                <Users className="h-4 w-4" />
                Join by Code
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleSeedDemo}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-fuchsia-400/40 bg-fuchsia-500/20 px-4 py-2.5 text-sm font-semibold text-fuchsia-100 backdrop-blur-xs transition hover:bg-fuchsia-500/30 disabled:opacity-50 cursor-pointer"
              >
                <Sparkles className="h-4 w-4 text-fuchsia-300" />
                Copy Demo Trip
              </button>
            </div>
          </div>
        </section>

        {actionError && <ErrorState message={actionError} />}

        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500">
              Your Trips ({allTrips.length})
            </h2>
          </div>

          {tripsQuery.isLoading && <LoadingState message="Loading your trips…" />}

          {tripsQuery.isError && (
            <ErrorState
              message={
                tripsQuery.error instanceof Error
                  ? tripsQuery.error.message
                  : 'Failed to load trips'
              }
              onRetry={() => tripsQuery.refetch()}
            />
          )}

          {tripsQuery.data && tripsQuery.data.length === 0 && (
            <EmptyState
              icon={<MapPin className="h-8 w-8 text-teal-700" />}
              title="No trips yet"
              description="Create your first multi-stop trip, join a friend's trip with a 6-character code, or copy the Rajasthan Demo Trip to explore the ledger."
              action={
                <Button onClick={handleSeedDemo} loading={busy}>
                  <Sparkles className="h-4 w-4" />
                  Launch Demo Trip
                </Button>
              }
            />
          )}

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {allTrips.map((trip) => {
              const days = Math.max(
                1,
                Math.round(
                  (Date.parse(trip.endDate) - Date.parse(trip.startDate)) /
                    86400_000,
                ) + 1,
              );
              return (
                <Card
                  key={trip.id}
                  className="group relative flex flex-col justify-between gap-4 overflow-hidden pt-5 transition-all duration-200 hover:-translate-y-1 hover:border-teal-400 hover:shadow-xl hover:shadow-teal-500/10"
                >
                  <div className="absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-teal-400 via-violet-500 to-fuchsia-500" />
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5">
                        <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-teal-200 bg-teal-50 text-teal-700">
                          <Luggage className="h-4 w-4" />
                        </div>
                        <h3 className="text-base font-bold text-slate-900 group-hover:text-teal-700">
                          {trip.name}
                        </h3>
                      </div>
                      <div className="flex shrink-0 gap-1">
                        {trip.isDemo && <Badge tone="teal">Demo</Badge>}
                        <Badge tone={trip.status === 'active' ? 'emerald' : 'slate'}>
                          {trip.status === 'active' ? 'Active' : 'Closed'}
                        </Badge>
                      </div>
                    </div>
                    <div className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50/90 px-3 py-1.5 text-sm font-medium text-slate-700">
                      <MapPin className="h-4 w-4 shrink-0 text-teal-600" />
                      <span className="truncate">
                        {trip.origin} → {trip.destination}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                      <Calendar className="h-3.5 w-3.5 shrink-0" />
                      <span>
                        {trip.startDate} → {trip.endDate} ({days}d)
                      </span>
                      <span>·</span>
                      <span className="font-semibold text-slate-700">{trip.currency}</span>
                      <span>·</span>
                      <span className="font-mono font-bold text-teal-700">
                        {trip.joinCode}
                      </span>
                    </div>
                  </div>
                  <Button
                    onClick={() => onOpenTrip(trip.id)}
                    variant="outline"
                    className="w-full"
                  >
                    Open Trip Workspace
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </Card>
              );
            })}
          </div>
        </section>
      </main>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create a New Trip">
        <form onSubmit={handleCreateTrip} className="space-y-3">
          <div>
            <InputLabel htmlFor="c-name">Trip name</InputLabel>
            <input
              id="c-name"
              required
              value={tripName}
              onChange={(e) => setTripName(e.target.value)}
              placeholder="e.g., Goa Monsoon Escape"
              className={inputCls}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <InputLabel htmlFor="c-origin">Origin</InputLabel>
              <input
                id="c-origin"
                required
                value={origin}
                onChange={(e) => setOrigin(e.target.value)}
                placeholder="Mumbai"
                className={inputCls}
              />
            </div>
            <div>
              <InputLabel htmlFor="c-dest">Destination</InputLabel>
              <input
                id="c-dest"
                required
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
                placeholder="Goa"
                className={inputCls}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <InputLabel htmlFor="c-start">Start date</InputLabel>
              <input
                id="c-start"
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className={inputCls}
              />
            </div>
            <div>
              <InputLabel htmlFor="c-end">End date</InputLabel>
              <input
                id="c-end"
                type="date"
                required
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className={inputCls}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <InputLabel htmlFor="c-curr">Currency</InputLabel>
              <select
                id="c-curr"
                value={currency}
                onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                className={inputCls}
              >
                {CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <InputLabel htmlFor="c-budget">Trip budget (optional)</InputLabel>
              <input
                id="c-budget"
                inputMode="decimal"
                value={budgetStr}
                onChange={(e) => setBudgetStr(e.target.value)}
                placeholder="e.g., 25000"
                className={inputCls}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <InputLabel htmlFor="c-me">Your name on trip</InputLabel>
              <input
                id="c-me"
                required
                value={creatorName}
                onChange={(e) => setCreatorName(e.target.value)}
                className={inputCls}
              />
            </div>
            <div>
              <InputLabel htmlFor="c-upi">Your UPI ID (optional)</InputLabel>
              <input
                id="c-upi"
                value={creatorUpi}
                onChange={(e) => setCreatorUpi(e.target.value)}
                placeholder="name@okaxis"
                className={inputCls}
              />
            </div>
          </div>
          <Button type="submit" loading={busy} className="w-full">
            Create Trip
          </Button>
        </form>
      </Modal>

      <Modal open={joinOpen} onClose={() => setJoinOpen(false)} title="Join an Existing Trip">
        <form onSubmit={handleJoinTrip} className="space-y-3">
          <div>
            <InputLabel htmlFor="j-code">6-character Join Code</InputLabel>
            <input
              id="j-code"
              required
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              placeholder="e.g., DM4A9B"
              className={`${inputCls} font-mono uppercase tracking-wider`}
            />
          </div>
          <div>
            <InputLabel htmlFor="j-name">Your display name</InputLabel>
            <input
              id="j-name"
              required
              value={joinName}
              onChange={(e) => setJoinName(e.target.value)}
              placeholder="Neha"
              className={inputCls}
            />
          </div>
          <div>
            <InputLabel htmlFor="j-upi">Your UPI ID (optional, masked until paid)</InputLabel>
            <input
              id="j-upi"
              value={joinUpi}
              onChange={(e) => setJoinUpi(e.target.value)}
              placeholder="neha@okicici"
              className={inputCls}
            />
          </div>
          <Button type="submit" loading={busy} className="w-full">
            Join Trip
          </Button>
        </form>
      </Modal>
    </div>
  );
}
