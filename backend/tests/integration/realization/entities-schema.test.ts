import { DataSource } from 'typeorm';
import { createTestDb, describePostgres } from './realizationTestDb';
import { RealizationOrder } from '../../../src/modules/realization/entities/RealizationOrder';
import { RealizationOrderTask } from '../../../src/modules/realization/entities/RealizationOrderTask';
import { RealizationTypeSetting } from '../../../src/modules/realization/entities/RealizationTypeSetting';
import { RealizationShortage } from '../../../src/modules/realization/entities/RealizationShortage';
import { RealizationShortageTask } from '../../../src/modules/realization/entities/RealizationShortageTask';
import { RealizationScheduleEntry } from '../../../src/modules/realization/entities/RealizationScheduleEntry';
import { RealizationExtraWorkDay } from '../../../src/modules/realization/entities/RealizationExtraWorkDay';

describePostgres('Sprawdzenie zgodności schematów encji z migracjami', () => {
  let testDb: any;
  
  beforeAll(async () => {
    const db = await createTestDb('realization_schema_test');
    testDb = db;
    await testDb.reset();
  });
  
  afterAll(async () => {
    await testDb.destroy();
  });

  it('Sprawdza zgodność encji RealizationOrder z migracjami', async () => {
    const metadata = testDb.source.getMetadata(RealizationOrder);
    const columns = await testDb.source.query(
      `SELECT column_name, data_type, is_nullable, column_default 
       FROM information_schema.columns 
       WHERE table_schema = $1 AND table_name = $2`,
      [testDb.schema, 'realization_orders']
    );
    
    // Sprawdzamy czy wszystkie kolumny encji istnieją w bazie
    for (const column of metadata.columns) {
      const foundColumn = columns.find((c: any) => c.column_name === column.databaseName);
      expect(foundColumn).toBeDefined();
      if (column.type === 'timestamptz') {
        expect(foundColumn.data_type).toBe('timestamp with time zone');
      }
    }
    
    // Sprawdzamy czy w bazie nie ma kolumn, których nie ma w encji
    const entityColumns = metadata.columns.map((c: any) => c.databaseName);
    for (const column of columns) {
      expect(entityColumns).toContain(column.column_name);
    }
  });

  it('Sprawdza zgodność encji RealizationOrderTask z migracjami', async () => {
    const metadata = testDb.source.getMetadata(RealizationOrderTask);
    const columns = await testDb.source.query(
      `SELECT column_name, data_type, is_nullable, column_default 
       FROM information_schema.columns 
       WHERE table_schema = $1 AND table_name = $2`,
      [testDb.schema, 'realization_order_tasks']
    );
    
    // Sprawdzamy czy wszystkie kolumny encji istnieją w bazie
    for (const column of metadata.columns) {
      const foundColumn = columns.find((c: any) => c.column_name === column.databaseName);
      expect(foundColumn).toBeDefined();
      if (column.type === 'timestamptz') {
        expect(foundColumn.data_type).toBe('timestamp with time zone');
      }
    }
    
    // Sprawdzamy czy w bazie nie ma kolumn, których nie ma w encji
    const entityColumns = metadata.columns.map((c: any) => c.databaseName);
    for (const column of columns) {
      expect(entityColumns).toContain(column.column_name);
    }
  });

  it('Sprawdza zgodność encji RealizationTypeSetting z migracjami', async () => {
    const metadata = testDb.source.getMetadata(RealizationTypeSetting);
    const columns = await testDb.source.query(
      `SELECT column_name, data_type, is_nullable, column_default 
       FROM information_schema.columns 
       WHERE table_schema = $1 AND table_name = $2`,
      [testDb.schema, 'realization_type_settings']
    );
    
    // Sprawdzamy czy wszystkie kolumny encji istnieją w bazie
    for (const column of metadata.columns) {
      const foundColumn = columns.find((c: any) => c.column_name === column.databaseName);
      expect(foundColumn).toBeDefined();
      if (column.type === 'timestamptz') {
        expect(foundColumn.data_type).toBe('timestamp with time zone');
      }
    }
    
    // Sprawdzamy czy w bazie nie ma kolumn, których nie ma w encji
    const entityColumns = metadata.columns.map((c: any) => c.databaseName);
    for (const column of columns) {
      expect(entityColumns).toContain(column.column_name);
    }
  });

  it.each([
    ['RealizationShortage', RealizationShortage, 'realization_shortages'],
    ['RealizationShortageTask', RealizationShortageTask, 'realization_shortage_tasks'],
    ['RealizationScheduleEntry', RealizationScheduleEntry, 'realization_schedule_entries'],
    ['RealizationExtraWorkDay', RealizationExtraWorkDay, 'realization_extra_work_days'],
  ])('Sprawdza zgodność encji %s z migracjami', async (_name, entity, table) => {
    const metadata = testDb.source.getMetadata(entity);
    const columns = await testDb.source.query(
      `SELECT column_name, data_type FROM information_schema.columns
       WHERE table_schema = $1 AND table_name = $2`,
      [testDb.schema, table]
    );

    expect(columns.map((c: any) => c.column_name).sort())
      .toEqual(metadata.columns.map((c: any) => c.databaseName).sort());
    for (const column of metadata.columns) {
      if (column.type === 'timestamptz') {
        const found = columns.find((c: any) => c.column_name === column.databaseName);
        expect(found.data_type).toBe('timestamp with time zone');
      }
    }
  });
});