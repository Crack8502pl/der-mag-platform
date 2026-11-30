/**
 * Map Tiles Configuration
 * Centralna konfiguracja dla wszystkich komponentów mapowych
 */

import { getApiBaseURL } from '../services/apiBaseUrl';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || (import.meta.env.DEV ? getApiBaseURL() : '/api')).replace(/\/+$/, '');

/**
 * Konfiguracja providerów kafelków
 */
export const TILE_PROVIDERS = {
  proxy: {
    url: `${API_BASE}/tiles/{z}/{x}/{y}.png`,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    maxZoom: 19,
  },
} as const;

/**
 * Pobierz aktualny provider kafelków
 */
export function getTileProvider() {
  return TILE_PROVIDERS.proxy;
}

/**
 * Domyślne ustawienia mapy
 */
export const DEFAULT_MAP_CONFIG = {
  center: [52.2297, 21.0122] as [number, number], // Warszawa
  zoom: 6,
  minZoom: 4,
  maxZoom: 18,
};
