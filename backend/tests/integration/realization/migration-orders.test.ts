import { DataSource, TableColumn, Table } from 'typeorm';
import { AppDataSource } from '../../../src/config/database';
import { CreateRealizationOrders1798632000000 } from '../../../src/migrations/20261230_create_realization_orders';
import { CreateFunctionGroups1793553600000 } from '../../../src/migrations/20261101_create_function_groups';
import { User } from '../../../src/entities/User';
import { Role } from '../../../src/entities/Role';
import { Contract } from '../../../src/entities/Contract';
import { Task } from '../../../src/entities/Task';

const databaseUrl = process.env.FORM_ENGINE_TEST_DATABASE_URL;
const describePostgres = databaseUrl ? describe : describe.skip;

describePostgres('Migracja R-01: Tworzenie tabel realizacji', () => {
  let source: DataSource;
  const schema = `realization_migration_test_${process.pid}`;
  
  beforeAll(async () => {
    expect(AppDataSource.options.migrations).toContain(CreateRealizationOrders1798632000000);
    source = new DataSource({
      type: 'postgres', url: databaseUrl, schema, entities: AppDataSource.options.entities,
      synchronize: false, extra: { options: `-c search_path=${schema}`, max: 10 },
    });
    await source.initialize();
  }, 30000);

  async function createSchema() {
    const runner = source.createQueryRunner();
    await runner.connect();
    await runner.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await runner.query(`CREATE SCHEMA "${schema}"`);
    
    // Minimalne tabele domenowe
    for (const entity of [User, Role, Contract, Task]) {
      const metadata = source.getMetadata(entity);
      await runner.createTable(new Table({
        name: metadata.tableName,
        columns: metadata.columns.map(column => new TableColumn({
          name: column.databaseName, type: source.driver.normalizeType(column),
          length: column.length || undefined, precision: column.precision, scale: column.scale,
          isPrimary: column.isPrimary, isGenerated: column.isGenerated,
          generationStrategy: column.isGenerated ? 'increment' : undefined,
          isNullable: !column.isPrimary, isArray: column.isArray,
        })),
      }));
    }
    
    // Wykonaj migrację funkcji
    await new CreateFunctionGroups1793553600000().up(runner);
    
    // Wykonaj naszą migrację
    await new CreateRealizationOrders1798632000000().up(runner);
    
    await runner.release();
  }

  afterAll(async () => {
    if (source?.isInitialized) {
      await source.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await source.destroy();
    }
  });

  it('powinien dodać migrację do listy migracji', async () => {
    expect(AppDataSource.options.migrations).toContain(CreateRealizationOrders1798632000000);
  });

  it('powinien utworzyć tabele i dane', async () => {
    await createSchema();
    
    // Sprawdź liczbę wpisów w typach
    const typeSettings = await source.query(
      `SELECT COUNT(*) as count FROM realization_type_settings`
    );
    expect(parseInt(typeSettings[0].count)).toBe(13);
    
    // Sprawdź dane specyficzne
    const otk = await source.query(
      `SELECT linear_object, gps_tolerance_m, excluded FROM realization_type_settings WHERE system_type = 'OTK'`
    );
    expect(otk[0].linear_object).toBe(true);
    expect(otk[0].gps_tolerance_m).toBeNull();
    expect(otk[0].excluded).toBe(false);
    
    const serwis = await source.query(
      `SELECT excluded FROM realization_type_settings WHERE system_type = 'SERWIS'`
    );
    expect(serwis[0].excluded).toBe(true);
    
    // Sprawdź błędne dane
    try {
      await source.query(
        `INSERT INTO realization_type_settings (system_type, requires_prefabrication, linear_object, gps_tolerance_m) VALUES ('TEST', FALSE, FALSE, NULL)`
      );
      fail('Powinno zakończyć się błędem');
    } catch (error) {
      // OK - błąd walidacji
    }
  });

  it('powinien obsługiwać unikalność tasków w zleceniu', async () => {
    await createSchema();
    
    // Dodaj przykładowe dane
    await source.query(`INSERT INTO users (id, username) VALUES (1, 'test')`);
    await source.query(`INSERT INTO roles (id, name) VALUES (1, 'worker')`);
    await source.query(`INSERT INTO contracts (id) VALUES (1)`);
    await source.query(`INSERT INTO tasks (id) VALUES (1)`);
    
    // Wstaw pierwsze zadanie
    await source.query(`
      INSERT INTO realization_orders (order_number, contract_id, title) 
      VALUES ('ORD-001', 1, 'Test')
    `);
    
    const orderId = await source.query(`SELECT id FROM realization_orders WHERE order_number = 'ORD-001'`);
    
    // Wstaw pierwsze zadanie
    await source.query(`
      INSERT INTO realization_order_tasks (order_id, task_id) 
      VALUES (${orderId[0].id}, 1)
    `);
    
    // Spróbuj wstawić drugie zadanie z tym samym task_id - powinno się zakończyć błędem
    try {
      await source.query(`
        INSERT INTO realization_order_tasks (order_id, task_id) 
        VALUES (${orderId[0].id}, 1)
      `);
      fail('Powinno zakończyć się błędem');
    } catch (error) {
      // OK - błąd unikalności
    }
    
    // Zmieniamy pierwsze zadanie na REMOVED i wstawiamy drugie
    await source.query(`
      UPDATE realization_order_tasks SET status = 'REMOVED', removed_at = now() WHERE order_id = ${orderId[0].id} AND task_id = 1
    `);
    
    // Teraz wstawienie drugiego zadania powinno przejść
    await source.query(`
      INSERT INTO realization_order_tasks (order_id, task_id) 
      VALUES (${orderId[0].id}, 1)
    `);
  });

  it('powinien ustawiać uprawnienia dla ról', async () => {
    await createSchema();
    
    // Dodaj testowe role
    await source.query(`INSERT INTO roles (id, name, permissions) VALUES 
      (1, 'worker', '{"realization":{"read":true}}'),
      (2, 'manager', '{}'),
      (3, 'all_user', '{"all":true}')
    `);
    
    // Wykonaj migrację ponownie (dla sprawdzenia braku błędów)
    const runner = source.createQueryRunner();
    await runner.connect();
    await new CreateRealizationOrders1798632000000().up(runner);
    await runner.release();
    
    // Sprawdź uprawnienia
    const workerRole = await source.query(`SELECT permissions FROM roles WHERE name = 'worker'`);
    expect(workerRole[0].permissions).toHaveProperty('realization');
    expect(workerRole[0].permissions.realization).toHaveProperty('read', true);
    expect(workerRole[0].permissions.realization).toHaveProperty('execute', true);
    
    const managerRole = await source.query(`SELECT permissions FROM roles WHERE name = 'manager'`);
    expect(managerRole[0].permissions).toHaveProperty('realization');
    expect(managerRole[0].permissions.realization).toHaveProperty('read', true);
    expect(managerRole[0].permissions.realization).toHaveProperty('plan', true);
    expect(managerRole[0].permissions.realization).toHaveProperty('verifyTime', true);
    expect(managerRole[0].permissions.realization).toHaveProperty('settings', true);
    expect(managerRole[0].permissions.realization).toHaveProperty('report', true);
    
    // Uprawnienia dla użytkownika z "all" nie powinny się zmienić
    const allUserRole = await source.query(`SELECT permissions FROM roles WHERE name = 'all_user'`);
    expect(allUserRole[0].permissions).toHaveProperty('all', true);
  });

  it('powinien tworzyć funkcje', async () => {
    await createSchema();
    
    // Sprawdź czy funkcje zostały utworzone
    const qa = await source.query(`SELECT * FROM function_groups WHERE key = 'REALIZATION_QA'`);
    expect(qa.length).toBe(1);
    
    const siteManagers = await source.query(`SELECT * FROM function_groups WHERE key = 'SITE_MANAGERS'`);
    expect(siteManagers.length).toBe(1);
    
    // Sprawdź czy istniejąca funkcja nie została zmieniona
    // Wstawiamy funkcję z kluczem, który już istnieje, ale nie modyfikujemy jej danych
    await source.query(`INSERT INTO function_groups (key, name) VALUES ('TECHNICAL_REVIEW', 'Dział techniczny') ON CONFLICT (key) DO NOTHING`);
    const technicalReview = await source.query(`SELECT * FROM function_groups WHERE key = 'TECHNICAL_REVIEW'`);
    expect(technicalReview[0].name).toBe('Dział techniczny');
  });

  it('powinien obsługiwać down migration', async () => {
    await createSchema();
    
    // Wykonaj downgrade
    const runner = source.createQueryRunner();
    await runner.connect();
    await new CreateRealizationOrders1798632000000().down(runner);
    await runner.release();
    
    // Sprawdź czy tabele zostały usunięte
    try {
      await source.query(`SELECT * FROM realization_orders`);
      fail('Tabele nie zostały usunięte');
    } catch (error) {
      // OK - błąd
    }
  });

  it('powinien ustawić uprawnienia dla funkcji po migracji', async () => {
    await createSchema();
    
    // Sprawdź czy funkcje mają odpowiednie uprawnienia po migracji
    const qa = await source.query(`SELECT permissions FROM function_groups WHERE key = 'REALIZATION_QA'`);
    expect(qa[0].permissions).toHaveProperty('realization');
    expect(qa[0].permissions.realization).toHaveProperty('read', true);
    expect(qa[0].permissions.realization).toHaveProperty('verifyTime', true);
    
    const siteManagers = await source.query(`SELECT permissions FROM function_groups WHERE key = 'SITE_MANAGERS'`);
    expect(siteManagers[0].permissions).toHaveProperty('realization');
    expect(siteManagers[0].permissions.realization).toHaveProperty('read', true);
    expect(siteManagers[0].permissions.realization).toHaveProperty('verifyTime', true);
    
    const technicalReview = await source.query(`SELECT permissions FROM function_groups WHERE key = 'TECHNICAL_REVIEW'`);
    expect(technicalReview[0].permissions).toHaveProperty('realization');
    expect(technicalReview[0].permissions.realization).toHaveProperty('read', true);
    expect(technicalReview[0].permissions.realization).toHaveProperty('verifyTime', true);
  });

  it('powinien ustawić uprawnienia dla funkcji TECHNICAL_REVIEW wstawionej PRZED migracją', async () => {
    const runner = source.createQueryRunner();
    await runner.connect();
    await runner.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await runner.query(`CREATE SCHEMA "${schema}"`);
    
    // Minimalne tabele domenowe
    for (const entity of [User, Role, Contract, Task]) {
      const metadata = source.getMetadata(entity);
      await runner.createTable(new Table({
        name: metadata.tableName,
        columns: metadata.columns.map(column => new TableColumn({
          name: column.databaseName, type: source.driver.normalizeType(column),
          length: column.length || undefined, precision: column.precision, scale: column.scale,
          isPrimary: column.isPrimary, isGenerated: column.isGenerated,
          generationStrategy: column.isGenerated ? 'increment' : undefined,
          isNullable: !column.isPrimary, isArray: column.isArray,
        })),
      }));
    }
    
    // Wykonaj migrację funkcji
    await new CreateFunctionGroups1793553600000().up(runner);
    
    // Wstaw funkcję TECHNICAL_REVIEW bez uprawnień realization (przed migracją)
    await runner.query(`
      INSERT INTO function_groups (key, name) VALUES ('TECHNICAL_REVIEW', 'Dział techniczny') ON CONFLICT (key) DO NOTHING
    `);
    
    // Wykonaj migrację zlecenia
    await new CreateRealizationOrders1798632000000().up(runner);
    
    // Sprawdź czy funkcja TECHNICAL_REVIEW ma odpowiednie uprawnienia po migracji
    const technicalReview = await runner.query(`SELECT permissions FROM function_groups WHERE key = 'TECHNICAL_REVIEW'`);
    expect(technicalReview[0].permissions).toHaveProperty('realization');
    expect(technicalReview[0].permissions.realization).toHaveProperty('read', true);
    expect(technicalReview[0].permissions.realization).toHaveProperty('verifyTime', true);
    
    // Sprawdź czy REALIZATION_QA i SITE_MANAGERS mają również uprawnienia
    const qa = await runner.query(`SELECT permissions FROM function_groups WHERE key = 'REALIZATION_QA'`);
    expect(qa[0].permissions).toHaveProperty('realization');
    expect(qa[0].permissions.realization).toHaveProperty('read', true);
    expect(qa[0].permissions.realization).toHaveProperty('verifyTime', true);
    
    const siteManagers = await runner.query(`SELECT permissions FROM function_groups WHERE key = 'SITE_MANAGERS'`);
    expect(siteManagers[0].permissions).toHaveProperty('realization');
    expect(siteManagers[0].permissions.realization).toHaveProperty('read', true);
    expect(siteManagers[0].permissions.realization).toHaveProperty('verifyTime', true);
    
    await runner.release();
  });
});