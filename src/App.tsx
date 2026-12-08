import { Suspense, lazy, useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LoadingState } from './components/ui';
import { AuthScreen } from './features/auth/AuthScreen';
import { getCurrentUser, type AppUser } from './lib/dataService';
import { supabase } from './lib/supabase';

const TripShell = lazy(() =>
  import('./features/trip/TripShell').then((m) => ({ default: m.TripShell })),
);
const TripsHome = lazy(() =>
  import('./features/trips/TripsHome').then((m) => ({ default: m.TripsHome })),
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      retry: 1,
    },
  },
});

function parseInitialRoute(): {
  joinCode: string | null;
  tripId: string | null;
  email: string | null;
} {
  const path = window.location.pathname;
  const params = new URLSearchParams(window.location.search);
  const email = params.get('email');
  const joinMatch = /^\/join\/([A-Za-z0-9]+)/.exec(path);
  if (joinMatch) return { joinCode: joinMatch[1].toUpperCase(), tripId: null, email };
  const tripMatch = /^\/trip\/([A-Za-z0-9-]+)/.exec(path);
  if (tripMatch) return { joinCode: null, tripId: tripMatch[1], email };
  return { joinCode: null, tripId: null, email };
}

function TripSplitApp() {
  const initial = parseInitialRoute();
  const [user, setUser] = useState<AppUser | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [activeTripId, setActiveTripId] = useState<string | null>(initial.tripId);
  const [pendingJoinCode, setPendingJoinCode] = useState<string | null>(initial.joinCode);

  useEffect(() => {
    let active = true;
    getCurrentUser()
      .then((u) => {
        if (active) setUser(u);
      })
      .finally(() => {
        if (active) setCheckingAuth(false);
      });

    if (supabase) {
      const { data: sub } = supabase.auth.onAuthStateChange(() => {
        getCurrentUser().then((u) => {
          if (active) setUser(u);
        });
      });
      return () => {
        active = false;
        sub.subscription.unsubscribe();
      };
    }
    return () => {
      active = false;
    };
  }, []);

  function openTrip(id: string) {
    setActiveTripId(id);
    setPendingJoinCode(null);
    window.history.replaceState(null, '', `/trip/${id}`);
  }

  function backToTrips() {
    setActiveTripId(null);
    window.history.replaceState(null, '', '/');
  }

  if (checkingAuth) {
    return (
      <div className="min-h-screen p-4">
        <LoadingState message="Starting TripSplit…" />
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        pendingJoinCode={pendingJoinCode}
        prefillEmail={initial.email}
        onAuthenticated={(u) => setUser(u)}
      />
    );
  }

  if (activeTripId) {
    return (
      <Suspense fallback={<LoadingState message="Loading trip workspace…" />}>
        <TripShell
          user={user}
          tripId={activeTripId}
          onUserChanged={(u) => setUser(u)}
          onBack={backToTrips}
        />
      </Suspense>
    );
  }

  return (
    <Suspense fallback={<LoadingState message="Loading trips…" />}>
      <TripsHome
        user={user}
        onUserChanged={(u) => setUser(u)}
        onOpenTrip={openTrip}
        initialJoinCode={pendingJoinCode}
      />
    </Suspense>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TripSplitApp />
    </QueryClientProvider>
  );
}
