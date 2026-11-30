// frontend/src/services/railway.service.ts
// Service for PKP PLK railway data endpoints

import { api } from './api';
import axios from 'axios';

export interface RailwayLineDto {
  id: number;
  code: string;
  name: string;
  kmFrom: number | null;
  kmTo: number | null;
  manager: string | null;
  active?: boolean;
  corridorSegments?: Array<{
    id: number;
    segmentOrder: number;
    corridor: RailwayCorridorDto;
  }>;
}

export interface RailwayCorridorDto {
  id: number;
  code: string;
  type: 'AGC' | 'AGTC';
  name: string;
  derived: boolean;
}

export interface RailwayStationDto {
  id: number;
  name: string;
  code: string | null;
  lineCode: string;
  type: string;
  kmPosition: number | null;
  latitude: number | null;
  longitude: number | null;
  municipality: string | null;
}

export const railwayService = {
  async searchLines(
    q?: string,
    options: { active?: boolean | 'all'; corridor?: string } = {}
  ): Promise<RailwayLineDto[]> {
    const params: Record<string, string | boolean> = {};
    if (q) params.q = q;
    if (options.active !== undefined) params.active = String(options.active);
    if (options.corridor) params.corridor = options.corridor;
    const res = await api.get<{ success: boolean; data: RailwayLineDto[] }>('/railway/lines', { params });
    return res.data.data;
  },

  async getLineByCode(code: string): Promise<RailwayLineDto | null> {
    try {
      const res = await api.get<{ success: boolean; data: RailwayLineDto }>(`/railway/lines/${encodeURIComponent(code)}`);
      return res.data.data;
    } catch (error) {
      if (axios.isAxiosError(error) && error.response?.status === 404) return null;
      throw error;
    }
  },

  async getCorridors(): Promise<RailwayCorridorDto[]> {
    const res = await api.get<{ success: boolean; data: RailwayCorridorDto[] }>('/railway/corridors');
    return res.data.data;
  },

  async searchStations(q: string, line?: string, limit = 10): Promise<RailwayStationDto[]> {
    const params: Record<string, string | number> = { q, limit };
    if (line) params.line = line;
    const res = await api.get<{ success: boolean; data: RailwayStationDto[] }>('/railway/stations', { params });
    return res.data.data;
  },

  async getStationsForLine(lineCode: string): Promise<RailwayStationDto[]> {
    const res = await api.get<{ success: boolean; data: RailwayStationDto[] }>(
      `/railway/stations/line/${encodeURIComponent(lineCode)}`
    );
    return res.data.data;
  },

  async validateKilometraz(
    km: number,
    lineCode: string,
    usePlkRange = false
  ): Promise<{ valid: boolean; min: number | null; max: number | null; message?: string }> {
    const res = await api.post<{
      success: boolean;
      data: { valid: boolean; min: number | null; max: number | null; message?: string };
    }>(
      '/railway/validate-km',
      { km, lineCode, usePlkRange }
    );
    return res.data.data;
  },
};
