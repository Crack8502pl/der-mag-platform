import { QueryRunner } from 'typeorm';
import { AddRailwayReferenceData1796040000000 } from '../../../src/migrations/20261130_add_railway_reference_data';

describe('Railway reference data migration', () => {
  it('creates schema idempotently and records legacy codes before renaming', async () => {
    const queryRunner = { query: jest.fn().mockResolvedValue(undefined) } as unknown as QueryRunner;

    await new AddRailwayReferenceData1796040000000().up(queryRunner);

    const queries = jest.mocked(queryRunner.query).mock.calls.map(([sql]) => sql as string);
    expect(queries[0]).toContain('ADD COLUMN IF NOT EXISTS km_from_plk');
    expect(queries[0]).toContain('CREATE TABLE IF NOT EXISTS railway_corridor_segments');
    expect(queries[1]).toContain("WHERE code ~ '^LK-[0-9]+$'");
    expect(queries[1]).toContain('railway_line_code_migration_1796040000000');
    expect(queries[1]).toContain('UPDATE railway_stations SET line_code = target_code');
  });

  it('restores only codes changed by this migration and removes added schema on rollback', async () => {
    const queryRunner = { query: jest.fn().mockResolvedValue(undefined) } as unknown as QueryRunner;

    await new AddRailwayReferenceData1796040000000().down(queryRunner);

    const sql = jest.mocked(queryRunner.query).mock.calls[0][0] as string;
    expect(sql).toContain('FROM railway_line_code_migration_1796040000000');
    expect(sql).toContain('SET line_code = migration_record.original_code');
    expect(sql).toContain('DROP COLUMN IF EXISTS km_from_plk');
    expect(sql).toContain('DROP TABLE IF EXISTS railway_corridor_segments');
  });
});
