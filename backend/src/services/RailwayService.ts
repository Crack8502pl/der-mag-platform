// backend/src/services/RailwayService.ts

import { AppDataSource } from '../config/database';
import { RailwayLine } from '../entities/RailwayLine.entity';
import { RailwayStation } from '../entities/RailwayStation.entity';
import { RailwayCorridor } from '../entities/RailwayCorridor.entity';

export class RailwayService {
  private get lineRepo() {
    return AppDataSource.getRepository(RailwayLine);
  }

  private get stationRepo() {
    return AppDataSource.getRepository(RailwayStation);
  }

  private get corridorRepo() {
    return AppDataSource.getRepository(RailwayCorridor);
  }

  private normalizeLineCode(code: string): string {
    const normalized = code.trim().toUpperCase();
    const legacyCode = normalized.match(/^LK[\s-]?(\d+)$/);
    return legacyCode ? String(Number(legacyCode[1])) : normalized;
  }

  /** Pobierz wszystkie aktywne linie (opcjonalne filtrowanie po fragmencie kodu/nazwy) */
  async searchLines(
    query?: string,
    active: boolean | undefined = true,
    corridorCode?: string
  ): Promise<RailwayLine[]> {
    const qb = this.lineRepo
      .createQueryBuilder('line')
      .leftJoinAndSelect('line.corridorSegments', 'segment')
      .leftJoinAndSelect('segment.corridor', 'corridor');

    if (active !== undefined) {
      qb.andWhere('line.active = :active', { active });
    }

    const q = query?.trim();
    if (q) {
      const legacyCode = q.match(/^LK[\s-]?(\d+)$/i);
      if (legacyCode) {
        const codePrefix = this.normalizeLineCode(q);
        qb.andWhere(
          '(line.code ILIKE :legacyCode OR line.code ILIKE :q OR line.name ILIKE :q)',
          { legacyCode: `${codePrefix}%`, q: `%${q}%` }
        );
      } else {
        qb.andWhere('(line.code ILIKE :q OR line.name ILIKE :q)', { q: `%${q}%` });
      }
      qb.take(50);
    }

    if (corridorCode) {
      qb.andWhere('corridor.code = :corridorCode', { corridorCode: corridorCode.trim().toUpperCase() });
    }

    return qb.orderBy('line.code', 'ASC').getMany();
  }

  /** Pobierz linię po kodzie; obsługuje również zapis legacy LK-N. */
  async getLineByCode(code: string): Promise<RailwayLine | null> {
    return this.lineRepo.findOne({
      where: { code: this.normalizeLineCode(code) },
      relations: { corridorSegments: { corridor: true } },
    });
  }

  async getCorridors(): Promise<RailwayCorridor[]> {
    return this.corridorRepo
      .createQueryBuilder('corridor')
      .leftJoinAndSelect('corridor.segments', 'segment')
      .leftJoinAndSelect('segment.railwayLine', 'line')
      .orderBy('corridor.code', 'ASC')
      .addOrderBy('segment.segmentOrder', 'ASC')
      .getMany();
  }

  async getCorridorByCode(code: string): Promise<RailwayCorridor | null> {
    return this.corridorRepo
      .createQueryBuilder('corridor')
      .leftJoinAndSelect('corridor.segments', 'segment')
      .leftJoinAndSelect('segment.railwayLine', 'line')
      .where('corridor.code = :code', { code: code.trim().toUpperCase() })
      .orderBy('segment.segmentOrder', 'ASC')
      .getOne();
  }

  async getLinesForCorridor(code: string): Promise<RailwayLine[]> {
    return this.lineRepo
      .createQueryBuilder('line')
      .innerJoin('line.corridorSegments', 'segment')
      .innerJoin('segment.corridor', 'corridor')
      .where('corridor.code = :code', { code: code.trim().toUpperCase() })
      .distinct(true)
      .orderBy('line.code', 'ASC')
      .getMany();
  }

  /**
   * Wyszukaj stacje (po nazwie lub gminie, opcjonalnie filtruj po linii).
   * Używa ILIKE do wyszukiwania case-insensitive.
   */
  async searchStations(query: string, lineCode?: string, limit = 10): Promise<RailwayStation[]> {
    const q = query.trim();
    if (!q) {
      return [];
    }

    const qb = this.stationRepo
      .createQueryBuilder('s')
      .where('s.active = :active', { active: true })
      .andWhere(
        '(s.name ILIKE :q OR s.municipality ILIKE :q OR s.code ILIKE :q)',
        { q: `%${q}%` }
      )
      .orderBy('s.name', 'ASC')
      .take(limit);

    if (lineCode) {
      qb.andWhere('s.line_code = :lineCode', { lineCode: this.normalizeLineCode(lineCode) });
    }

    return qb.getMany();
  }

  /**
   * Waliduj czy km mieści się w zakresie linii.
   * Zwraca { valid, min, max }.
   */
  async validateKilometraz(
    km: number,
    lineCode: string,
    usePlkRange = false
  ): Promise<{ valid: boolean; min: number | null; max: number | null; message?: string }> {
    if (!Number.isFinite(km)) {
      return { valid: false, min: null, max: null, message: 'Podaj poprawny kilometraż liczbowy.' };
    }

    const line = await this.getLineByCode(lineCode);
    if (!line) {
      return { valid: false, min: null, max: null, message: `Nieznana linia kolejowa: ${lineCode}.` };
    }

    const from = usePlkRange ? line.kmFromPlk : line.kmFrom;
    const to = usePlkRange ? line.kmToPlk : line.kmTo;
    if (from === null || to === null) {
      return {
        valid: false,
        min: null,
        max: null,
        message: `Brak kompletnego zakresu kilometrażu dla linii ${line.code}.`,
      };
    }

    const min = Number(from);
    const max = Number(to);
    const valid = km >= min && km <= max;
    return {
      valid,
      min,
      max,
      ...(valid ? {} : { message: `Kilometraż ${km} jest poza zakresem linii ${line.code} (${min}–${max} km).` }),
    };
  }

  /** Pobierz stacje dla danej linii posortowane po km */
  async getStationsForLine(lineCode: string): Promise<RailwayStation[]> {
    return this.stationRepo.find({
      where: { lineCode: this.normalizeLineCode(lineCode), active: true },
      order: { kmPosition: 'ASC' },
    });
  }
}

export const railwayService = new RailwayService();
