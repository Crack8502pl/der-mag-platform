// frontend/src/hooks/useRailwayAutocomplete.ts
// Hooks for PKP PLK railway autocomplete with debounce + cache

import { useState, useEffect, useRef } from 'react';
import { railwayService, type RailwayLineDto, type RailwayStationDto } from '../services/railway.service';

const DEBOUNCE_MS = 300;

// ─── useLineSearch ────────────────────────────────────────────────────────────

interface LineSearchResult {
  lines: RailwayLineDto[];
  loading: boolean;
  error: string | null;
  retry: () => void;
}

export function useLineSearch(query: string, corridor?: string): LineSearchResult {
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const [requestError, setRequestError] = useState<{ key: string; message: string } | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [cache, setCache] = useState<Map<string, RailwayLineDto[]>>(() => new Map());
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const key = query.trim();
  const cacheKey = `${key}::${corridor ?? ''}`;
  const lines = cache.get(cacheKey) ?? [];
  const loading = loadingKey === cacheKey;
  const error = requestError?.key === cacheKey ? requestError.message : null;

  useEffect(() => {
    let active = true;
    if (timerRef.current) clearTimeout(timerRef.current);

    if (cache.has(cacheKey)) {
      return () => {
        active = false;
      };
    }

    timerRef.current = setTimeout(async () => {
      setLoadingKey(cacheKey);
      setRequestError((current) => current?.key === cacheKey ? null : current);
      try {
        const result = await railwayService.searchLines(key || undefined, {
          active: 'all',
          corridor,
        });
        if (!active) return;
        setCache((current) => new Map(current).set(cacheKey, result));
      } catch (requestError) {
        if (!active) return;
        console.error('useLineSearch: nie udało się załadować linii kolejowych.', {
          query: key,
          corridor,
          error: requestError,
        });
        setRequestError({ key: cacheKey, message: 'Nie udało się załadować linii kolejowych.' });
      } finally {
        setLoadingKey((current) => current === cacheKey ? null : current);
      }
    }, DEBOUNCE_MS);

    return () => {
      active = false;
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [query, key, cacheKey, corridor, retryCount, cache]);

  return {
    lines,
    loading,
    error,
    retry: () => {
      setCache((current) => {
        const next = new Map(current);
        next.delete(cacheKey);
        return next;
      });
      setRequestError((current) => current?.key === cacheKey ? null : current);
      setRetryCount((count) => count + 1);
    },
  };
}

// ─── useStationSearch ─────────────────────────────────────────────────────────

interface StationSearchResult {
  stations: RailwayStationDto[];
  loading: boolean;
}

export function useStationSearch(query: string, lineCode?: string): StationSearchResult {
  const [stations, setStations] = useState<RailwayStationDto[]>([]);
  const [loading, setLoading] = useState(false);
  const cache = useRef<Map<string, RailwayStationDto[]>>(new Map());
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (timerRef.current) clearTimeout(timerRef.current);

    const q = query.trim();
    if (!q) {
      return;
    }

    const key = `${q}::${lineCode ?? ''}`;

    if (cache.current.has(key)) {
      setStations(cache.current.get(key)!);
      setLoading(false);
      return;
    }

    timerRef.current = setTimeout(async () => {
      setLoading(true);
      try {
        const result = await railwayService.searchStations(q, lineCode);
        cache.current.set(key, result);
        setStations(result);
      } catch {
        setStations([]);
      } finally {
        setLoading(false);
      }
    }, DEBOUNCE_MS);

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [query, lineCode]);

  return { stations: query.trim() ? stations : [], loading };
}
