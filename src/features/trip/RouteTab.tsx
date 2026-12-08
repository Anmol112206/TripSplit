import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  ArrowDown,
  ArrowUp,
  Bike,
  Bus,
  Car,
  Edit2,
  Footprints,
  GripVertical,
  Map as MapIcon,
  MapPin,
  Paperclip,
  Plane,
  Plus,
  Train,
  Trash2,
} from 'lucide-react';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  InputLabel,
  Modal,
  inputCls,
} from '../../components/ui';
import { dataService, type AppUser, type TripBundle } from '../../lib/dataService';
import { geocodePlaceOnce } from '../../lib/geocode';
import type { Stop, TravelMode, VaultAttachment } from '../../types/domain';

const TRAVEL_MODES: Array<{
  id: TravelMode;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'car', label: 'Car / Cab', icon: Car },
  { id: 'bus', label: 'Bus', icon: Bus },
  { id: 'train', label: 'Train', icon: Train },
  { id: 'flight', label: 'Flight', icon: Plane },
  { id: 'bike', label: 'Bike', icon: Bike },
  { id: 'walking', label: 'Walk', icon: Footprints },
];

function RouteLeafletMap({
  stops,
  canEdit,
  onLocateMissing,
  locating,
}: {
  stops: Stop[];
  canEdit: boolean;
  onLocateMissing: () => void;
  locating: boolean;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const [mapError, setMapError] = useState(false);

  const coordsStops = stops.filter(
    (s): s is Stop & { lat: number; lng: number } =>
      typeof s.lat === 'number' &&
      Number.isFinite(s.lat) &&
      typeof s.lng === 'number' &&
      Number.isFinite(s.lng),
  );
  const missingCoordsCount = stops.length - coordsStops.length;
  const coordsSignature = stops
    .map((s) => `${s.id}:${s.place}:${s.lat ?? ''}:${s.lng ?? ''}`)
    .join('|');

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let observer: ResizeObserver | null = null;
    let timer: number | null = null;

    try {
      setMapError(false);
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
      const map = L.map(el, { scrollWheelZoom: false });
      mapRef.current = map;

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
      }).addTo(map);

      const latLngs: L.LatLngTuple[] = coordsStops.map((s) => [s.lat, s.lng]);
      coordsStops.forEach((s, idx) => {
        const isFirst = idx === 0;
        const isLast = idx === coordsStops.length - 1 && coordsStops.length > 1;
        L.circleMarker([s.lat, s.lng], {
          radius: isFirst || isLast ? 9 : 8,
          color: isFirst ? '#047857' : isLast ? '#be185d' : '#0f766e',
          weight: 2.5,
          fillColor: isFirst ? '#10b981' : isLast ? '#ec4899' : '#14b8a6',
          fillOpacity: 0.95,
        })
          .bindTooltip(`${idx + 1}. ${s.place}`, {
            permanent: coordsStops.length <= 6,
            direction: 'top',
            offset: [0, -6],
          })
          .bindPopup(`<strong>${idx + 1}. ${s.place}</strong>`)
          .addTo(map);
      });

      if (latLngs.length >= 2) {
        L.polyline(latLngs, { color: '#0f766e', weight: 3, dashArray: '6 4' }).addTo(map);
        map.fitBounds(L.latLngBounds(latLngs), { padding: [32, 32], maxZoom: 11 });
      } else if (latLngs.length === 1) {
        map.setView(latLngs[0], 10);
      } else {
        map.setView([23.0, 79.0], 4);
      }

      timer = window.setTimeout(() => {
        map.invalidateSize();
      }, 150);

      if (typeof ResizeObserver !== 'undefined') {
        observer = new ResizeObserver(() => {
          map.invalidateSize();
        });
        observer.observe(el);
      }
    } catch {
      setMapError(true);
    }

    return () => {
      if (timer !== null) window.clearTimeout(timer);
      observer?.disconnect();
      mapRef.current?.remove();
      mapRef.current = null;
    };
    // coordsSignature encodes exact stop ids, names, and coordinates
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coordsSignature]);

  if (mapError) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white/90 p-4 text-xs text-slate-600 backdrop-blur-md">
        Map unavailable right now — your route list below still works offline and online.
      </div>
    );
  }

  return (
    <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-lg shadow-slate-900/5">
      <div ref={containerRef} className="h-64 xl:h-[520px] w-full z-0" />
      {missingCoordsCount > 0 && stops.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
          <span>
            {coordsStops.length === 0
              ? 'Stops have no saved coordinates yet.'
              : `${missingCoordsCount} stop(s) missing map coordinates.`}
          </span>
          {canEdit && (
            <Button
              size="sm"
              variant="outline"
              loading={locating}
              onClick={onLocateMissing}
            >
              <MapPin className="h-3.5 w-3.5" />
              Pin Stops on Map
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

export function RouteTab({
  user,
  bundle,
  onRefresh,
  onOpenAttachment,
  onOpenVaultForTarget,
}: {
  user: AppUser;
  bundle: TripBundle;
  onRefresh: () => void;
  onOpenAttachment: (att: VaultAttachment) => void;
  onOpenVaultForTarget: (target: { stopId?: string; legId?: string }) => void;
}) {
  const { trip, stops, legs, attachments, members, myMemberId } = bundle;
  const me = members.find((m) => m.id === myMemberId);
  const canEdit = Boolean(me?.isActive && trip.status === 'active');

  const [showMap, setShowMap] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingStop, setEditingStop] = useState<Stop | null>(null);
  const [insertOrderKey, setInsertOrderKey] = useState<number>(1000);
  const [place, setPlace] = useState('');
  const [arrivalAt, setArrivalAt] = useState('');
  const [departureAt, setDepartureAt] = useState('');
  const [stayDuration, setStayDuration] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [localLegOverrides, setLocalLegOverrides] = useState<
    Record<string, { travelMode: TravelMode; version: number }>
  >({});
  const [pendingLegId, setPendingLegId] = useState<string | null>(null);
  const [locatingStops, setLocatingStops] = useState(false);
  const [resolvedCoords, setResolvedCoords] = useState<
    Record<string, { lat: number; lng: number }>
  >({});
  const autoAttemptedRef = useRef<Set<string>>(new Set());
  const persistedStopKeysRef = useRef<Set<string>>(new Set());
  const latestRef = useRef({ stops, user, onRefresh });
  latestRef.current = { stops, user, onRefresh };

  const stopsWithCoords = useMemo(
    () =>
      stops.map((s) => {
        if (s.lat !== null && s.lng !== null) return s;
        const resolved = resolvedCoords[`${s.id}:${s.place.trim()}`];
        return resolved ? { ...s, lat: resolved.lat, lng: resolved.lng } : s;
      }),
    [stops, resolvedCoords],
  );

  const missingKey = stops
    .filter((s) => s.lat === null || s.lng === null)
    .map((s) => `${s.id}:${s.place.trim()}:v${s.version}`)
    .join('|');

  // Automatically geocode stops missing coordinates (e.g., origin & destination created at trip start)
  useEffect(() => {
    const missing = latestRef.current.stops.filter(
      (s) =>
        (s.lat === null || s.lng === null) &&
        !autoAttemptedRef.current.has(`${s.id}:${s.place.trim()}`),
    );
    if (missing.length === 0) return;

    let cancelled = false;
    async function autoResolveAndSave() {
      let savedAny = false;
      for (const s of missing) {
        if (cancelled) return;
        const key = `${s.id}:${s.place.trim()}`;
        const geo = await geocodePlaceOnce(s.place);
        if (cancelled || !geo) continue;

        autoAttemptedRef.current.add(key);
        setResolvedCoords((prev) => (prev[key] ? prev : { ...prev, [key]: geo }));

        if (canEdit && !persistedStopKeysRef.current.has(key)) {
          try {
            await dataService.saveStop(latestRef.current.user, trip.id, {
              stopId: s.id,
              orderKey: s.orderKey,
              place: s.place,
              arrivalAt: s.arrivalAt,
              departureAt: s.departureAt,
              stayDuration: s.stayDuration,
              notes: s.notes,
              lat: geo.lat,
              lng: geo.lng,
              expectedVersion: s.version,
            });
            persistedStopKeysRef.current.add(key);
            savedAny = true;
          } catch {
            // Even if persistence skips due to concurrent version change, local resolvedCoords still plots the map
          }
        }
      }
      if (savedAny && !cancelled) {
        latestRef.current.onRefresh();
      }
    }
    autoResolveAndSave();
    return () => {
      cancelled = true;
    };
  }, [missingKey, canEdit, trip.id]);

  useEffect(() => {
    setLocalLegOverrides((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const [legId, ov] of Object.entries(prev)) {
        const liveLeg = legs.find((l) => l.id === legId);
        if (!liveLeg || liveLeg.version >= ov.version) {
          delete next[legId];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [legs]);

  function openAddModal(orderKey: number) {
    setEditingStop(null);
    setInsertOrderKey(orderKey);
    setPlace('');
    setArrivalAt('');
    setDepartureAt('');
    setStayDuration('');
    setNotes('');
    setError(null);
    setModalOpen(true);
  }

  function openEditModal(stop: Stop) {
    setEditingStop(stop);
    setInsertOrderKey(stop.orderKey);
    setPlace(stop.place);
    setArrivalAt(stop.arrivalAt ? stop.arrivalAt.slice(0, 16) : '');
    setDepartureAt(stop.departureAt ? stop.departureAt.slice(0, 16) : '');
    setStayDuration(stop.stayDuration ?? '');
    setNotes(stop.notes ?? '');
    setError(null);
    setModalOpen(true);
  }

  async function handleSaveStop(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const geo =
        !editingStop || editingStop.place !== place.trim()
          ? await geocodePlaceOnce(place.trim())
          : null;
      await dataService.saveStop(user, trip.id, {
        stopId: editingStop?.id ?? null,
        orderKey: editingStop ? editingStop.orderKey : insertOrderKey,
        place,
        arrivalAt: arrivalAt ? new Date(arrivalAt).toISOString() : null,
        departureAt: departureAt ? new Date(departureAt).toISOString() : null,
        stayDuration: stayDuration.trim() || null,
        notes: notes.trim() || null,
        lat: geo?.lat ?? editingStop?.lat ?? null,
        lng: geo?.lng ?? editingStop?.lng ?? null,
        expectedVersion: editingStop?.version,
      });
      setModalOpen(false);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save stop.');
      onRefresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteStop(stop: Stop) {
    setError(null);
    try {
      await dataService.deleteStop(user, trip.id, stop.id);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete stop.');
    }
  }

  async function moveStop(idx: number, dir: -1 | 1) {
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= stops.length) return;
    const next = [...stops];
    const [moved] = next.splice(idx, 1);
    next.splice(targetIdx, 0, moved);
    try {
      await dataService.reorderStops(
        user,
        trip.id,
        next.map((s) => s.id),
      );
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reorder stops.');
    }
  }

  async function handleDropOnStop(targetId: string) {
    if (!draggedId || draggedId === targetId) return;
    const fromIdx = stops.findIndex((s) => s.id === draggedId);
    const toIdx = stops.findIndex((s) => s.id === targetId);
    if (fromIdx === -1 || toIdx === -1) return;
    const next = [...stops];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    setDraggedId(null);
    try {
      await dataService.reorderStops(
        user,
        trip.id,
        next.map((s) => s.id),
      );
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reorder stops.');
    }
  }

  async function handleModeChange(legId: string, mode: TravelMode, currentVersion: number) {
    if (pendingLegId === legId) return;
    setError(null);
    setPendingLegId(legId);
    setLocalLegOverrides((prev) => ({
      ...prev,
      [legId]: { travelMode: mode, version: currentVersion },
    }));
    try {
      const nextVer = await dataService.updateLegMode(
        user,
        trip.id,
        legId,
        mode,
        currentVersion,
      );
      setLocalLegOverrides((prev) => ({
        ...prev,
        [legId]: { travelMode: mode, version: nextVer },
      }));
      onRefresh();
    } catch (err) {
      setLocalLegOverrides((prev) => {
        const next = { ...prev };
        delete next[legId];
        return next;
      });
      setError(err instanceof Error ? err.message : 'Failed to update travel mode.');
      onRefresh();
    } finally {
      setPendingLegId((cur) => (cur === legId ? null : cur));
    }
  }

  async function handleLocateMissingStops() {
    setError(null);
    setLocatingStops(true);
    try {
      const missing = stops.filter((s) => s.lat === null || s.lng === null);
      for (const s of missing) {
        const geo = await geocodePlaceOnce(s.place);
        if (geo) {
          await dataService.saveStop(user, trip.id, {
            stopId: s.id,
            orderKey: s.orderKey,
            place: s.place,
            arrivalAt: s.arrivalAt,
            departureAt: s.departureAt,
            stayDuration: s.stayDuration,
            notes: s.notes,
            lat: geo.lat,
            lng: geo.lng,
            expectedVersion: s.version,
          });
        }
      }
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not locate stops on map.');
    } finally {
      setLocatingStops(false);
    }
  }

  const lastOrderKey = stops.length ? stops[stops.length - 1].orderKey : 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900">Trip Route</h2>
          <p className="text-xs text-slate-500">
            Insert stops anywhere, drag or tap arrows to reorder, and set travel modes per leg.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => setShowMap((v) => !v)}>
            <MapIcon className="h-4 w-4" />
            {showMap ? 'Hide Map' : 'Show Map'}
          </Button>
          {canEdit && (
            <Button size="sm" onClick={() => openAddModal(lastOrderKey + 1000)}>
              <Plus className="h-4 w-4" />
              Add Stop
            </Button>
          )}
        </div>
      </div>

      {error && <ErrorState message={error} onRetry={onRefresh} />}

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12 xl:items-start">
        {showMap && (
          <div className="xl:order-2 xl:col-span-5 xl:sticky xl:top-20">
            <RouteLeafletMap
              stops={stopsWithCoords}
              canEdit={canEdit}
              onLocateMissing={handleLocateMissingStops}
              locating={locatingStops}
            />
          </div>
        )}

        <div className={showMap ? 'xl:order-1 xl:col-span-7' : 'xl:col-span-12'}>
          {stops.length === 0 ? (
        <EmptyState
          icon={<MapPin className="h-9 w-9" />}
          title="No stops added"
          description="Add your origin, stops, and destination to build the group route."
          action={
            canEdit && (
              <Button onClick={() => openAddModal(1000)}>
                <Plus className="h-4 w-4" />
                Add First Stop
              </Button>
            )
          }
        />
      ) : (
        <div className="space-y-2">
          {stops.map((stop, idx) => {
            const nextStop = stops[idx + 1] ?? null;
            const leg = nextStop
              ? legs.find(
                  (l) => l.fromStopId === stop.id && l.toStopId === nextStop.id,
                )
              : null;
            const stopBookings = attachments.filter((a) => a.stopId === stop.id);
            const legBookings = leg
              ? attachments.filter((a) => a.legId === leg.id)
              : [];

            return (
              <React.Fragment key={stop.id}>
                <div
                  draggable={canEdit}
                  onDragStart={() => setDraggedId(stop.id)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => handleDropOnStop(stop.id)}
                  className="rounded-2xl border border-slate-200/90 bg-white/90 p-4 shadow-md shadow-slate-900/[0.04] backdrop-blur-xl transition hover:border-teal-300"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5">
                      {canEdit && (
                        <div className="mt-1 cursor-grab text-slate-400 hover:text-slate-700" title="Drag to reorder">
                          <GripVertical className="h-4 w-4" />
                        </div>
                      )}
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-gradient-to-br from-teal-500 to-emerald-500 text-xs font-extrabold text-white shadow-xs">
                            {idx + 1}
                          </span>
                          <h3 className="text-base font-bold text-slate-900">
                            {stop.place}
                          </h3>
                          {idx === 0 && <Badge tone="teal">Origin</Badge>}
                          {idx === stops.length - 1 && stops.length > 1 && (
                            <Badge tone="emerald">Destination</Badge>
                          )}
                        </div>
                        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-500">
                          {stop.arrivalAt && (
                            <span>
                              Arr: {new Date(stop.arrivalAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}
                            </span>
                          )}
                          {stop.departureAt && (
                            <span>
                              Dep: {new Date(stop.departureAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}
                            </span>
                          )}
                          {stop.stayDuration && <span>Stay: {stop.stayDuration}</span>}
                        </div>
                        {stop.notes && (
                          <p className="mt-1.5 text-sm text-slate-700">{stop.notes}</p>
                        )}
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          {stopBookings.map((att) => (
                            <button
                              key={att.id}
                              type="button"
                              onClick={() => onOpenAttachment(att)}
                              className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1 text-xs font-medium text-teal-800 hover:bg-teal-100"
                            >
                              <Paperclip className="h-3.5 w-3.5" />
                              {att.title}
                            </button>
                          ))}
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => onOpenVaultForTarget({ stopId: stop.id })}
                              className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-dashed border-slate-300 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-50"
                            >
                              <Plus className="h-3 w-3" />
                              Attach ticket
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {canEdit && (
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          aria-label="Move stop up"
                          disabled={idx === 0}
                          onClick={() => moveStop(idx, -1)}
                          className="flex min-h-10 min-w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-30"
                        >
                          <ArrowUp className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          aria-label="Move stop down"
                          disabled={idx === stops.length - 1}
                          onClick={() => moveStop(idx, 1)}
                          className="flex min-h-10 min-w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-30"
                        >
                          <ArrowDown className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          aria-label="Edit stop"
                          onClick={() => openEditModal(stop)}
                          className="flex min-h-10 min-w-10 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                        >
                          <Edit2 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          aria-label="Delete stop"
                          onClick={() => handleDeleteStop(stop)}
                          className="flex min-h-10 min-w-10 items-center justify-center rounded-xl text-rose-600 hover:bg-rose-50"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {nextStop && (
                  <div className="ml-4 flex flex-wrap items-center justify-between gap-2 border-l-2 border-teal-300 pl-4 py-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {TRAVEL_MODES.map((m) => {
                        const Icon = m.icon;
                        const override = leg ? localLegOverrides[leg.id] : undefined;
                        const effectiveMode = override?.travelMode ?? leg?.travelMode ?? 'car';
                        const effectiveVersion = override?.version ?? leg?.version ?? 1;
                        const active = effectiveMode === m.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            disabled={!canEdit || !leg || pendingLegId === leg.id}
                            onClick={() => {
                              if (leg && effectiveMode !== m.id) {
                                handleModeChange(leg.id, m.id, effectiveVersion);
                              }
                            }}
                            className={`inline-flex min-h-9 items-center gap-1 rounded-xl px-2.5 py-1 text-xs font-medium transition cursor-pointer ${
                              active
                                ? 'bg-gradient-to-r from-teal-600 to-emerald-600 text-white font-bold shadow-sm shadow-teal-500/20'
                                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            <Icon className="h-3.5 w-3.5" />
                            {m.label}
                          </button>
                        );
                      })}
                      {legBookings.map((att) => (
                        <button
                          key={att.id}
                          type="button"
                          onClick={() => onOpenAttachment(att)}
                          className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-teal-200 bg-teal-50 px-2.5 py-1 text-xs font-medium text-teal-800"
                        >
                          <Paperclip className="h-3 w-3" />
                          {att.title}
                        </button>
                      ))}
                    </div>

                    {canEdit && (
                      <div className="flex gap-1.5">
                        {leg && (
                          <button
                            type="button"
                            onClick={() => onOpenVaultForTarget({ legId: leg.id })}
                            className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-dashed border-slate-300 bg-white px-2.5 text-xs text-slate-600 hover:bg-slate-50"
                          >
                            <Paperclip className="h-3 w-3" />
                            Leg ticket
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            openAddModal((stop.orderKey + nextStop.orderKey) / 2)
                          }
                          className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-teal-300 bg-teal-50/70 px-2.5 text-xs font-semibold text-teal-800 hover:bg-teal-100"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          Insert stop here
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </React.Fragment>
            );
          })}
        </div>
      )}
        </div>
      </div>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingStop ? `Edit Stop (v${editingStop.version})` : 'Add Route Stop'}
      >
        <form onSubmit={handleSaveStop} className="space-y-3">
          {error && <ErrorState message={error} />}
          <div>
            <InputLabel htmlFor="stop-place">Place / City</InputLabel>
            <input
              id="stop-place"
              required
              value={place}
              onChange={(e) => setPlace(e.target.value)}
              placeholder="e.g., Ajmer"
              className={inputCls}
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <InputLabel htmlFor="stop-arr">Arrival date &amp; time</InputLabel>
              <input
                id="stop-arr"
                type="datetime-local"
                value={arrivalAt}
                onChange={(e) => setArrivalAt(e.target.value)}
                className={inputCls}
              />
            </div>
            <div>
              <InputLabel htmlFor="stop-dep">Departure date &amp; time</InputLabel>
              <input
                id="stop-dep"
                type="datetime-local"
                value={departureAt}
                onChange={(e) => setDepartureAt(e.target.value)}
                className={inputCls}
              />
            </div>
          </div>
          <div>
            <InputLabel htmlFor="stop-stay">Duration of stay</InputLabel>
            <input
              id="stop-stay"
              value={stayDuration}
              onChange={(e) => setStayDuration(e.target.value)}
              placeholder="e.g., 4 hours or 2 nights"
              className={inputCls}
            />
          </div>
          <div>
            <InputLabel htmlFor="stop-notes">Notes</InputLabel>
            <textarea
              id="stop-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Hotel name, meetup gate, or tips…"
              className={inputCls}
            />
          </div>
          <Button type="submit" loading={busy} className="w-full">
            {editingStop ? 'Save Stop Changes' : 'Add Stop to Route'}
          </Button>
        </form>
      </Modal>
    </div>
  );
}
