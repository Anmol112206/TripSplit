import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Compass,
  Copy,
  IndianRupee,
  MapPin,
  Receipt,
  RefreshCw,
  Shield,
  Users,
  WifiOff,
} from 'lucide-react';
import {
  Badge,
  Button,
  ErrorState,
  LoadingState,
} from '../../components/ui';
import {
  dataService,
  switchSandboxPersona,
  type AppUser,
} from '../../lib/dataService';
import { calculateMemberLedgers, formatMinor } from '../../lib/money';
import {
  listQueuedExpenses,
  markQueuedExpenseError,
  removeQueuedExpense,
  type QueuedExpense,
} from '../../lib/offlineQueue';
import type { VaultAttachment } from '../../types/domain';
import { VaultViewerModal } from './VaultViewerModal';

const RouteTab = lazy(() =>
  import('./RouteTab').then((m) => ({ default: m.RouteTab })),
);
const ExpensesTab = lazy(() =>
  import('./ExpensesTab').then((m) => ({ default: m.ExpensesTab })),
);
const BalancesTab = lazy(() =>
  import('./BalancesTab').then((m) => ({ default: m.BalancesTab })),
);
const GroupTab = lazy(() =>
  import('./GroupTab').then((m) => ({ default: m.GroupTab })),
);

type TripTabId = 'route' | 'expenses' | 'balances' | 'group';

export function TripShell({
  user,
  tripId,
  onUserChanged,
  onBack,
}: {
  user: AppUser;
  tripId: string;
  onUserChanged: (u: AppUser) => void;
  onBack: () => void;
}) {
  const qc = useQueryClient();
  const [activeTab, setActiveTab] = useState<TripTabId>('expenses');
  const [groupInitialSubTab, setGroupInitialSubTab] = useState<
    'approvals' | 'vault' | 'polls' | 'rally' | 'members'
  >('approvals');
  const [vaultPrefillTarget, setVaultPrefillTarget] = useState<{
    stopId?: string;
    legId?: string;
  } | null>(null);
  const [viewerAttachment, setViewerAttachment] =
    useState<VaultAttachment | null>(null);
  const [offlineQueue, setOfflineQueue] = useState<QueuedExpense[]>([]);
  const [copiedCode, setCopiedCode] = useState(false);
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  const bundleQuery = useQuery({
    queryKey: ['trip-bundle', tripId, user.id, user.mode],
    queryFn: () => dataService.fetchTripBundle(user, tripId),
  });

  const refresh = useCallback(() => {
    qc.invalidateQueries({ queryKey: ['trip-bundle', tripId] });
  }, [qc, tripId]);

  const reloadQueue = useCallback(async () => {
    const q = await listQueuedExpenses(tripId);
    setOfflineQueue(q);
    return q;
  }, [tripId]);

  const flushOfflineQueue = useCallback(async () => {
    if (!navigator.onLine) return;
    const items = await listQueuedExpenses(tripId);
    if (items.length === 0) return;
    let syncedAny = false;
    for (const item of items) {
      try {
        await dataService.addExpense(user, tripId, {
          clientId: item.clientId,
          title: item.title,
          amountMinor: item.amountMinor,
          category: item.category,
          occurredAt: item.occurredAt,
          payerId: item.payerId,
          splitType: item.splitType,
          isFixedCost: item.isFixedCost,
          notes: item.notes,
          receiptPath: null,
          shares: item.shares,
        });
        await removeQueuedExpense(item.clientId);
        syncedAny = true;
      } catch (err) {
        await markQueuedExpenseError(
          item.clientId,
          err instanceof Error ? err.message : 'Sync failed',
        );
      }
    }
    await reloadQueue();
    if (syncedAny) refresh();
  }, [tripId, user, reloadQueue, refresh]);

  useEffect(() => {
    reloadQueue().then(() => flushOfflineQueue());
    const onOnline = () => {
      setIsOnline(true);
      flushOfflineQueue();
    };
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [reloadQueue, flushOfflineQueue]);

  useEffect(() => {
    const unsub = dataService.subscribeTripRealtime(user, tripId, refresh);
    return unsub;
  }, [user, tripId, refresh]);

  // Foreground-only watchPosition while user has explicitly opted into live location sharing
  const myActiveLiveLoc = useMemo(() => {
    if (!bundleQuery.data) return false;
    const { trip, members, liveLocations, myMemberId } = bundleQuery.data;
    const me = members.find((m) => m.id === myMemberId);
    if (!me?.isActive || trip.status !== 'active') return false;
    return liveLocations.some(
      (l) =>
        l.memberId === myMemberId &&
        Date.now() - Date.parse(l.updatedAt) <= 15 * 60 * 1000,
    );
  }, [bundleQuery.data]);

  useEffect(() => {
    if (!myActiveLiveLoc || !bundleQuery.data || !navigator.geolocation) return;
    const myMemberId = bundleQuery.data.myMemberId;
    let lastSentMs = 0;

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        if (document.visibilityState !== 'visible') return;
        const now = Date.now();
        if (now - lastSentMs < 15_000) return;
        lastSentMs = now;
        dataService
          .shareLiveLocation(
            user,
            tripId,
            myMemberId,
            pos.coords.latitude,
            pos.coords.longitude,
            pos.coords.accuracy ?? null,
          )
          .then(refresh)
          .catch(() => {});
      },
      () => {},
      { enableHighAccuracy: true, maximumAge: 10_000, timeout: 10_000 },
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [myActiveLiveLoc, bundleQuery.data?.myMemberId, tripId, user, refresh]);

  const myBalanceMinor = useMemo(() => {
    if (!bundleQuery.data) return 0;
    const ledgers = calculateMemberLedgers(
      bundleQuery.data.members,
      bundleQuery.data.expenses,
      bundleQuery.data.payments,
    );
    return (
      ledgers.find((l) => l.memberId === bundleQuery.data.myMemberId)
        ?.balanceMinor ?? 0
    );
  }, [bundleQuery.data]);

  const totalTripCostMinor = useMemo(() => {
    if (!bundleQuery.data) return 0;
    return bundleQuery.data.expenses
      .filter((e) => e.status === 'active')
      .reduce((a, e) => a + e.amountMinor, 0);
  }, [bundleQuery.data]);

  if (bundleQuery.isLoading) {
    return (
      <div className="min-h-screen p-4">
        <LoadingState message="Loading trip workspace…" />
      </div>
    );
  }

  if (bundleQuery.isError || !bundleQuery.data) {
    return (
      <div className="mx-auto max-w-lg space-y-4 p-4 pt-8">
        <Button variant="outline" size="sm" onClick={onBack}>
          <ArrowLeft className="h-4 w-4" />
          Back to Trips
        </Button>
        <ErrorState
          message={
            bundleQuery.error instanceof Error
              ? bundleQuery.error.message
              : 'Could not load trip.'
          }
          onRetry={refresh}
        />
      </div>
    );
  }

  const bundle = bundleQuery.data;
  const { trip, members, changeRequests, payments, rallyPins, myMemberId } = bundle;
  const pendingApprovals = changeRequests.filter(
    (c) => c.status === 'pending' && c.affectedMemberIds.includes(myMemberId),
  ).length;
  const pendingIncomingPays = payments.filter(
    (p) => p.status === 'pending' && p.toMemberId === myMemberId,
  ).length;

  const latestRally = rallyPins.find(
    (r) => Date.parse(r.meetAt) > Date.now() - 2 * 3600 * 1000,
  );
  const rallyMins = latestRally
    ? Math.round((Date.parse(latestRally.meetAt) - Date.now()) / 60000)
    : 0;
  const myRallyResp = latestRally?.responses.find((r) => r.memberId === myMemberId);

  const navItems: Array<{
    id: TripTabId;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    { id: 'route', label: 'Route', icon: MapPin },
    {
      id: 'expenses',
      label: 'Expenses',
      icon: Receipt,
      badge: offlineQueue.length || undefined,
    },
    {
      id: 'balances',
      label: 'Balances & Pay',
      icon: IndianRupee,
      badge: pendingIncomingPays || undefined,
    },
    {
      id: 'group',
      label: 'Trust & Group',
      icon: Shield,
      badge: pendingApprovals || undefined,
    },
  ];

  return (
    <div className="min-h-screen w-full pb-24 lg:pb-10">
      <a
        href="#trip-main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-xl focus:bg-teal-700 focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white"
      >
        Skip to trip workspace
      </a>
      {/* Top App Bar */}
      <header className="no-print sticky top-0 z-30 border-b border-slate-200/80 bg-white/85 backdrop-blur-xl">
        <div className="mx-auto flex w-full max-w-[1680px] items-center justify-between gap-2 px-3 py-2.5 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to trips"
              className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
            <div className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-teal-500 via-emerald-500 to-fuchsia-500 text-white shadow-md shadow-teal-500/20 sm:flex">
              <Compass className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="truncate text-sm font-extrabold text-slate-900 sm:text-base">
                  {trip.name}
                </h1>
                <Badge tone={trip.status === 'active' ? 'emerald' : 'slate'}>
                  {trip.status}
                </Badge>
              </div>
              <div className="truncate text-[11px] text-slate-500 sm:text-xs">
                {trip.origin} → {trip.destination} · {trip.startDate} to {trip.endDate} · Code{' '}
                <span className="font-mono font-bold text-teal-700">{trip.joinCode}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {!isOnline && (
              <Badge tone="amber">
                <WifiOff className="h-3 w-3" />
                Offline
              </Badge>
            )}
            <div className="hidden items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs md:flex">
              <span className="text-slate-500">Your net:</span>
              <span
                className={`font-bold tabular-nums ${
                  myBalanceMinor > 0
                    ? 'text-emerald-600'
                    : myBalanceMinor < 0
                      ? 'text-rose-600'
                      : 'text-slate-600'
                }`}
              >
                {myBalanceMinor === 0
                  ? 'Settled'
                  : formatMinor(myBalanceMinor, trip.currency, {
                      showSign: true,
                      compactWhole: true,
                    })}
              </span>
            </div>
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(
                  `${window.location.origin}/join/${trip.joinCode}`,
                );
                setCopiedCode(true);
                setTimeout(() => setCopiedCode(false), 1500);
              }}
              className="hidden items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-100 sm:inline-flex cursor-pointer"
            >
              <Copy className="h-3.5 w-3.5" />
              {copiedCode ? 'Link Copied!' : 'Share Trip'}
            </button>
            <button
              type="button"
              onClick={() => {
                flushOfflineQueue();
                refresh();
              }}
              aria-label="Refresh trip data"
              className="flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            >
              <RefreshCw
                className={`h-4 w-4 ${bundleQuery.isFetching ? 'animate-spin text-teal-600' : ''}`}
              />
            </button>
          </div>
        </div>
      </header>

      {/* Full-Width Desktop Sidebar + Fluid Main Workspace */}
      <div className="mx-auto flex w-full max-w-[1680px] gap-6 px-3 pt-4 sm:px-6 lg:px-8 lg:pt-6">
        <aside className="no-print hidden w-64 shrink-0 flex-col gap-4 lg:flex xl:w-72">
          <div className="hero-mesh rounded-2xl border border-white/15 p-4 text-white shadow-xl">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-teal-300">
              Trip Summary
            </div>
            <div className="mt-1 text-2xl font-extrabold tabular-nums">
              {formatMinor(totalTripCostMinor, trip.currency, { compactWhole: true })}
            </div>
            <div className="text-xs text-slate-300">
              Total active spend · {members.filter((m) => m.isActive).length} active members
            </div>
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(
                  `${window.location.origin}/join/${trip.joinCode}`,
                );
                setCopiedCode(true);
                setTimeout(() => setCopiedCode(false), 1500);
              }}
              className="mt-3 flex w-full items-center justify-between rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-xs font-semibold text-white transition hover:bg-white/20 cursor-pointer"
            >
              <span className="font-mono tracking-wider">Code: {trip.joinCode}</span>
              <span className="inline-flex items-center gap-1 text-teal-200">
                <Copy className="h-3.5 w-3.5" />
                {copiedCode ? 'Copied' : 'Invite'}
              </span>
            </button>
          </div>

          <nav
            aria-label="Desktop trip navigation"
            className="flex flex-col gap-1.5 rounded-2xl border border-slate-200/90 bg-white/90 p-2.5 shadow-lg shadow-slate-900/[0.04] backdrop-blur-xl"
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`flex min-h-11 w-full items-center justify-between rounded-xl px-3.5 text-sm font-semibold transition cursor-pointer ${
                    active
                      ? 'bg-gradient-to-r from-teal-600 via-emerald-600 to-cyan-600 text-white font-bold shadow-md shadow-teal-500/20'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="h-4 w-4" />
                    {item.label}
                  </span>
                  {item.badge !== undefined && item.badge > 0 && (
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                        active ? 'bg-white text-teal-700' : 'bg-amber-500 text-white'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="rounded-2xl border border-slate-200/90 bg-white/90 p-3.5 shadow-lg shadow-slate-900/[0.04] backdrop-blur-xl">
            <div className="mb-2 flex items-center justify-between text-xs font-bold uppercase tracking-wider text-slate-500">
              <span>Travelers</span>
              <span>{members.length}</span>
            </div>
            <div className="space-y-1.5">
              {members.slice(0, 8).map((m) => (
                <div
                  key={m.id}
                  className="flex items-center justify-between text-xs text-slate-800"
                >
                  <span className="truncate font-medium">
                    {m.displayName}
                    {m.id === myMemberId ? ' (You)' : ''}
                  </span>
                  <span className="text-[11px] text-slate-500">
                    {!m.isActive ? 'Left' : m.role === 'admin' ? 'Admin' : 'Member'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </aside>

        <main id="trip-main" className="min-w-0 flex-1 space-y-4">
          {user.mode === 'sandbox' && (
            <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950">
              <span className="flex items-center gap-1.5">
                <Users className="h-4 w-4 text-amber-700" />
                Sandbox persona: <strong>{user.displayName}</strong>
              </span>
              <div className="flex flex-wrap gap-1">
                {members
                  .filter((m) => m.userId)
                  .slice(0, 4)
                  .map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={async () => {
                        const next = await switchSandboxPersona(
                          m.displayName.split(' ')[0],
                        );
                        onUserChanged(next);
                        refresh();
                      }}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                        m.id === myMemberId
                          ? 'bg-amber-600 text-white'
                          : 'border border-amber-200 bg-white text-amber-900 hover:bg-amber-100'
                      }`}
                    >
                      {m.displayName}
                    </button>
                  ))}
              </div>
            </div>
          )}

          {/* Active Rally Pin Banner */}
          {latestRally && (
            <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-teal-200 bg-gradient-to-r from-teal-50 via-emerald-50 to-cyan-50 p-3.5 text-xs text-teal-950 shadow-sm">
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5 font-bold text-slate-900">
                  <MapPin className="h-4 w-4 text-teal-600" />
                  Meet Here: {latestRally.place}
                  <Badge tone="teal">
                    {rallyMins > 0 ? `${rallyMins}m left` : 'Now'}
                  </Badge>
                </div>
                {latestRally.notes && <p className="text-teal-800">{latestRally.notes}</p>}
              </div>
              <div className="flex gap-1.5">
                <Button
                  size="sm"
                  variant={myRallyResp?.status === 'on_my_way' ? 'primary' : 'outline'}
                  onClick={() =>
                    dataService
                      .respondRallyPin(
                        user,
                        trip.id,
                        myMemberId,
                        latestRally.id,
                        'on_my_way',
                      )
                      .then(refresh)
                  }
                >
                  On my way
                </Button>
                <Button
                  size="sm"
                  variant={myRallyResp?.status === 'here' ? 'primary' : 'outline'}
                  onClick={() =>
                    dataService
                      .respondRallyPin(
                        user,
                        trip.id,
                        myMemberId,
                        latestRally.id,
                        'here',
                      )
                      .then(refresh)
                  }
                >
                  I&apos;m here
                </Button>
              </div>
            </div>
          )}

          <Suspense fallback={<LoadingState message="Loading section…" />}>
            {activeTab === 'route' && (
              <RouteTab
                user={user}
                bundle={bundle}
                onRefresh={refresh}
                onOpenAttachment={(att) => setViewerAttachment(att)}
                onOpenVaultForTarget={(target) => {
                  setVaultPrefillTarget(target);
                  setGroupInitialSubTab('vault');
                  setActiveTab('group');
                }}
              />
            )}

            {activeTab === 'expenses' && (
              <ExpensesTab
                user={user}
                bundle={bundle}
                offlineQueue={offlineQueue}
                onRefresh={refresh}
                onQueueChanged={reloadQueue}
              />
            )}

            {activeTab === 'balances' && (
              <BalancesTab user={user} bundle={bundle} onRefresh={refresh} />
            )}

            {activeTab === 'group' && (
              <GroupTab
                user={user}
                bundle={bundle}
                initialSubTab={groupInitialSubTab}
                vaultPrefillTarget={vaultPrefillTarget}
                onClearVaultPrefill={() => setVaultPrefillTarget(null)}
                onOpenAttachment={(att) => setViewerAttachment(att)}
                onRefresh={refresh}
              />
            )}
          </Suspense>
        </main>
      </div>

      {/* Mobile / Tablet Bottom Navigation */}
      <nav
        aria-label="Trip sections"
        className="no-print fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/90 backdrop-blur-xl lg:hidden"
      >
        <div className="grid grid-cols-4">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`relative flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${
                  active ? 'text-teal-700' : 'text-slate-500'
                }`}
              >
                <Icon className="h-5 w-5" />
                <span className="truncate max-w-full px-1">{item.label.split(' ')[0]}</span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span className="absolute top-1.5 right-3 rounded-full bg-amber-500 px-1.5 text-[10px] font-bold text-white">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>

      <VaultViewerModal
        user={user}
        tripId={trip.id}
        attachment={viewerAttachment}
        onClose={() => setViewerAttachment(null)}
      />
    </div>
  );
}
