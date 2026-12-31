import { DataSource, MigrationInterface, Table } from 'typeorm';
import { AppDataSource } from '../../../src/config/database';
import { User } from '../../../src/entities/User';
import { Role } from '../../../src/entities/Role';
import { Task } from '../../../src/entities/Task';
import { TaskType } from '../../../src/entities/TaskType';
import { TaskMaterial } from '../../../src/entities/TaskMaterial';
import { TaskActivity } from '../../../src/entities/TaskActivity';
import { ActivityTemplate } from '../../../src/entities/ActivityTemplate';
import { QualityPhoto } from '../../../src/entities/QualityPhoto';
import { Contract } from '../../../src/entities/Contract';
import { Subsystem } from '../../../src/entities/Subsystem';
import { SubsystemTask } from '../../../src/entities/SubsystemTask';
import { Brigade } from '../../../src/entities/Brigade';
import { BrigadeMember } from '../../../src/entities/BrigadeMember';
import { Document } from '../../../src/entities/Document';
import { TaskAssignment } from '../../../src/entities/TaskAssignment';
import { TaskMetric } from '../../../src/entities/TaskMetric';
import { Device } from '../../../src/entities/Device';
import { CompletionOrder } from '../../../src/entities/CompletionOrder';
import { CompletionItem } from '../../../src/entities/CompletionItem';
import { WorkflowGeneratedBomItem } from '../../../src/entities/WorkflowGeneratedBomItem';
import { CreateFormChecklistEngine1790971200000 } from '../../../src/migrations/20261002_create_form_checklist_engine';
import { CreateFormHeaderFooters1793454000000 } from '../../../src/migrations/20261031_create_form_header_footers';
import { CreateFormAuditLogs1793454000001 } from '../../../src/migrations/20261031_create_form_audit_logs';
import { CreateFunctionGroups1793553600000 } from '../../../src/migrations/20261101_create_function_groups';
import { CreateRealizationOrders1798632000000 } from '../../../src/migrations/20261230_create_realization_orders';
import { CreateRealizationSchedule1798632000001 } from '../../../src/migrations/20261230_create_realization_schedule';
import { CreateRealizationShortages1798632000004 } from '../../../src/migrations/20261230_create_realization_shortages';
import { CreateRealizationExtraWorkDays1798632000005 } from '../../../src/migrations/20261231_create_realization_extra_work_days';
import { AddRealizationLateReportPermission1798632000006 } from '../../../src/migrations/20261231_add_realization_late_report_permission';

export const databaseUrl = process.env.FORM_ENGINE_TEST_DATABASE_URL;
export const describePostgres = databaseUrl ? describe : describe.skip;

// Kolejne zadania migracji dopisują tutaj swoje.
export const REALIZATION_MIGRATIONS: MigrationInterface[] = [
  new CreateRealizationOrders1798632000000(),
  new CreateRealizationSchedule1798632000001(),
  new CreateRealizationShortages1798632000004(),
  new CreateRealizationExtraWorkDays1798632000005(),
  new AddRealizationLateReportPermission1798632000006(),
];

export interface TestDb {
  source: DataSource;
  schema: string;
  reset(): Promise<void>;
  destroy(): Promise<void>;
}

export async function createTestDb(name: string): Promise<TestDb> {
  const schema = `${name}_${process.pid}`;
  const source = new DataSource({
    type: 'postgres',
    url: databaseUrl,
    schema,
    entities: AppDataSource.options.entities,
    synchronize: false,
    extra: { options: `-c search_path=${schema}`, max: 10 },
  });

  await source.initialize();

  // Podmieniamy metody w AppDataSource
  jest.spyOn(AppDataSource, 'getRepository').mockImplementation(source.getRepository.bind(source));
  jest.spyOn(AppDataSource, 'transaction').mockImplementation(source.transaction.bind(source));
  jest.spyOn(AppDataSource, 'query').mockImplementation(source.query.bind(source));
  Object.assign(AppDataSource, { manager: source.manager });

  return {
    source,
    schema,
    async reset() {
      const runner = source.createQueryRunner();
      await runner.connect();
      try {
        await runner.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
        await runner.query(`CREATE SCHEMA "${schema}"`);

        // Zastane tabele domenowe tworzone z metadanych encji
        for (const entity of [User, Role, Task, TaskType, TaskMaterial, TaskActivity, ActivityTemplate, QualityPhoto, Contract, Subsystem, SubsystemTask, Brigade, BrigadeMember, Document, TaskAssignment, TaskMetric, Device, CompletionOrder, CompletionItem, WorkflowGeneratedBomItem]) {
          const metadata = source.getMetadata(entity);
          await runner.createTable(new Table({
            name: metadata.tableName,
            columns: metadata.columns.map(column => ({
              name: column.databaseName,
              type: source.driver.normalizeType(column),
              length: column.length || undefined,
              precision: column.precision,
              scale: column.scale,
              isPrimary: column.isPrimary,
              isGenerated: column.isGenerated,
              generationStrategy: column.isGenerated ? 'increment' as const : undefined,
              isNullable: !column.isPrimary,
              isArray: column.isArray,
            })),
          }));
        }

        // Atrapy tabel wymaganych przez migracje (bez tych, które powstały z encji)
        for (const table of ['assets', 'task_generated_bom_items', 'photos']) {
          await runner.query(`CREATE TABLE ${table} (id INTEGER PRIMARY KEY)`);
        }

        for (const migration of [
          new CreateFormChecklistEngine1790971200000(),
          new CreateFormHeaderFooters1793454000000(),
          new CreateFormAuditLogs1793454000001(),
          new CreateFunctionGroups1793553600000(),
          ...REALIZATION_MIGRATIONS,
        ]) {
          await migration.up(runner);
        }
      } finally {
        await runner.release();
      }
    },

    async destroy() {
      jest.restoreAllMocks();
      if (source?.isInitialized) {
        await source.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
        await source.destroy();
      }
    },
  };
}
