import fs from 'fs';
import path from 'path';
import { In } from 'typeorm';
import { AppDataSource } from '../config/database';
import { RailwayLine } from '../entities/RailwayLine.entity';
import { RailwayCorridor } from '../entities/RailwayCorridor.entity';
import { RailwayCorridorSegment } from '../entities/RailwayCorridorSegment.entity';

interface RailwaySeedData {
  meta: {
    source: string;
    asOf: string;
  };
  railwayLines: Array<{
    code: string;
    name: string;
    kmFrom: number;
    kmTo: number;
    lengthKm: number;
    kmFromPlk: number | null;
    kmToPlk: number | null;
    otherManager: string | null;
    inAnnex1: boolean;
    active: boolean;
    gauge: '1435' | '1520';
  }>;
  corridors: Array<{
    code: string;
    type: 'AGC' | 'AGTC';
    name: string;
    derived: boolean;
  }>;
  corridorSegments: Array<{
    corridor: string;
    type: 'AGC' | 'AGTC';
    order: number;
    lineNo: string;
    lineName: string;
    fromPoint: string;
    toPoint: string;
    kmFrom: number | null;
    kmTo: number | null;
    direction: string | null;
  }>;
}

const SEED_FILE = 'grover_railway_seed_2026-11-30.json';

export class RailwayReferenceDataSeed {
  static async seed(): Promise<void> {
    try {
      const filePath = path.join(__dirname, SEED_FILE);
      const data = JSON.parse(fs.readFileSync(filePath, 'utf8')) as RailwaySeedData;
      this.validateData(data);

      await AppDataSource.transaction(async (manager) => {
        const lineRepo = manager.getRepository(RailwayLine);
        const corridorRepo = manager.getRepository(RailwayCorridor);
        const segmentRepo = manager.getRepository(RailwayCorridorSegment);
        const verifiedAt = new Date(`${data.meta.asOf}T00:00:00.000Z`);

        const lines = data.railwayLines.map((line) => ({
          code: line.code,
          name: line.name,
          kmFrom: line.kmFrom,
          kmTo: line.kmTo,
          lengthKm: line.lengthKm,
          kmFromPlk: line.kmFromPlk,
          kmToPlk: line.kmToPlk,
          otherManager: line.otherManager,
          manager: line.otherManager ?? 'PKP PLK S.A.',
          inAnnex1: line.inAnnex1,
          active: line.active,
          gauge: Number(line.gauge),
          source: data.meta.source,
          verifiedAt,
        }));
        await lineRepo.upsert(lines, ['code']);

        const currentLines = await lineRepo.find({ select: { id: true, code: true } });
        const sourceCodes = new Set(lines.map((line) => line.code));
        const retiredLines = currentLines.filter((line) => !sourceCodes.has(line.code));
        for (const line of retiredLines) {
          await lineRepo.update(line.id, { active: false });
        }
        if (retiredLines.length > 0) {
          console.warn(
            `RailwayReferenceDataSeed: oznaczono jako nieaktywne linie spoza źródła (${retiredLines.length}): ${retiredLines.map((line) => line.code).join(', ')}`
          );
        }

        await corridorRepo.upsert(data.corridors, ['code']);
        const [persistedLines, persistedCorridors] = await Promise.all([
          lineRepo.find({ select: { id: true, code: true } }),
          corridorRepo.find({ select: { id: true, code: true } }),
        ]);
        const lineIds = new Map(persistedLines.map((line) => [line.code, line.id]));
        const corridorIds = new Map(persistedCorridors.map((corridor) => [corridor.code, corridor.id]));
        const corridorIdList = data.corridors.map((corridor) => {
          const corridorId = corridorIds.get(corridor.code);
          if (corridorId === undefined) {
            throw new Error(`Nie udało się odczytać identyfikatora korytarza ${corridor.code} po upsercie.`);
          }
          return corridorId;
        });

        await segmentRepo.delete({ corridorId: In(corridorIdList) });
        const segments = data.corridorSegments.map((segment) => {
          const corridorId = corridorIds.get(segment.corridor);
          const railwayLineId = lineIds.get(segment.lineNo);
          if (corridorId === undefined || railwayLineId === undefined) {
            throw new Error(
              `Segment ${segment.corridor}/${segment.order} wskazuje nieznany korytarz lub linię ${segment.lineNo}.`
            );
          }
          return {
            corridorId,
            railwayLineId,
            segmentOrder: segment.order,
            fromPoint: segment.fromPoint,
            toPoint: segment.toPoint,
            kmFrom: segment.kmFrom,
            kmTo: segment.kmTo,
            direction: segment.direction,
          };
        });
        await segmentRepo.insert(segments);
      });

      console.log(
        `RailwayReferenceDataSeed: zaimportowano linie (730), korytarze (8) i segmenty (56), źródło: ${data.meta.source}, stan: ${data.meta.asOf}.`
      );
    } catch (error) {
      console.error('RailwayReferenceDataSeed: nie udało się zaimportować danych kolejowych.', error);
      throw error;
    }
  }

  private static validateData(data: RailwaySeedData): void {
    if (!data.meta?.source || !data.meta.asOf || !Array.isArray(data.railwayLines) ||
      !Array.isArray(data.corridors) || !Array.isArray(data.corridorSegments)) {
      throw new Error('Plik danych kolejowych ma nieprawidłową strukturę lub brakuje metadanych.');
    }
    if (data.railwayLines.length !== 730 || data.corridors.length !== 8 ||
      data.corridorSegments.length !== 56) {
      throw new Error(
        `Nieoczekiwana liczba rekordów źródłowych: ${data.railwayLines.length}/${data.corridors.length}/${data.corridorSegments.length}; oczekiwano 730/8/56.`
      );
    }
    if (Number.isNaN(new Date(`${data.meta.asOf}T00:00:00.000Z`).getTime())) {
      throw new Error(`Nieprawidłowa data źródłowa meta.asOf: ${data.meta.asOf}`);
    }
  }
}
