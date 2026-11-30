import { AppDataSource } from '../../../src/config/database';
import { RailwayLine } from '../../../src/entities/RailwayLine.entity';
import { RailwayCorridor } from '../../../src/entities/RailwayCorridor.entity';
import { RailwayCorridorSegment } from '../../../src/entities/RailwayCorridorSegment.entity';
import { RailwayReferenceDataSeed } from '../../../src/seeds/RailwayReferenceDataSeed';

jest.mock('../../../src/config/database', () => ({
  AppDataSource: { transaction: jest.fn() },
}));

type Row = Record<string, unknown> & { id: number };

const makeRepository = () => {
  const rows: Row[] = [];
  let nextId = 1;
  return {
    rows,
    upsert: jest.fn(async (values: Array<Record<string, unknown>>) => {
      for (const value of values) {
        const existing = rows.find((row) => row.code === value.code);
        if (existing) Object.assign(existing, value);
        else rows.push({ ...value, id: nextId++ });
      }
    }),
    find: jest.fn(async () => rows),
    update: jest.fn(async (id: number, values: Record<string, unknown>) => {
      const row = rows.find((item) => item.id === id);
      if (row) Object.assign(row, values);
    }),
    delete: jest.fn(async () => {
      rows.splice(0, rows.length);
    }),
    insert: jest.fn(async (values: Array<Record<string, unknown>>) => {
      for (const value of values) rows.push({ ...value, id: nextId++ });
    }),
  };
};

describe('RailwayReferenceDataSeed', () => {
  const lineRepo = makeRepository();
  const corridorRepo = makeRepository();
  const segmentRepo = makeRepository();

  beforeEach(() => {
    for (const repository of [lineRepo, corridorRepo, segmentRepo]) {
      repository.rows.splice(0, repository.rows.length);
      repository.upsert.mockClear();
      repository.find.mockClear();
      repository.update.mockClear();
      repository.delete.mockClear();
      repository.insert.mockClear();
    }

    const repositories = new Map<unknown, unknown>([
      [RailwayLine, lineRepo],
      [RailwayCorridor, corridorRepo],
      [RailwayCorridorSegment, segmentRepo],
    ]);
    (AppDataSource.transaction as jest.Mock).mockImplementation(
      (callback: (manager: { getRepository: (entity: unknown) => unknown }) => Promise<void>) =>
        callback({
          getRepository: (entity: unknown) => repositories.get(entity),
        })
    );
  });

  it('loads the official row counts and remains idempotent on repeated runs', async () => {
    await RailwayReferenceDataSeed.seed();
    const initialIds = lineRepo.rows.map((line) => line.id);
    await RailwayReferenceDataSeed.seed();

    expect(lineRepo.rows).toHaveLength(730);
    expect(corridorRepo.rows).toHaveLength(8);
    expect(segmentRepo.rows).toHaveLength(56);
    expect(lineRepo.upsert).toHaveBeenCalledTimes(2);
    expect(corridorRepo.upsert).toHaveBeenCalledTimes(2);
    expect(segmentRepo.delete).toHaveBeenCalledTimes(2);
    expect(lineRepo.rows.map((line) => line.id)).toEqual(initialIds);
    expect(lineRepo.rows.find((line) => line.code === '1')).toMatchObject({
      kmFrom: 2.405,
      kmTo: 318.686,
      source: expect.stringContaining('PLK Regulamin sieci 2026/2027'),
    });
  });

  it('keeps lines absent from the source and deactivates them with a log entry', async () => {
    lineRepo.rows.push({ id: 900, code: 'E-20', active: true });
    const warning = jest.spyOn(console, 'warn').mockImplementation();

    await RailwayReferenceDataSeed.seed();

    expect(lineRepo.rows.find((line) => line.code === 'E-20')).toMatchObject({ active: false });
    expect(warning).toHaveBeenCalledWith(expect.stringContaining('E-20'));
    warning.mockRestore();
  });
});
