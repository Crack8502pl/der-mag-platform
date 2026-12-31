import 'reflect-metadata';
import { Table } from 'typeorm';
import type { Request, Response } from 'express';
import { MapController } from '../../../src/controllers/MapController';
import { BrigadeMember } from '../../../src/entities/BrigadeMember';
import { ServiceTask } from '../../../src/entities/ServiceTask';
import brigadeNotifications, { BrigadeNotificationService } from '../../../src/services/BrigadeNotificationService';
import { BrigadeService } from '../../../src/services/BrigadeService';
import { createTestDb, describePostgres, TestDb } from './realizationTestDb';
import { scopeFormInstances } from '../../../src/controllers/FormsController';
import { FormInstance } from '../../../src/entities/FormInstance';
import { WorkflowStepRun } from '../../../src/modules/workflow/entities/WorkflowStepRun';
import { WorkflowInstanceService } from '../../../src/modules/workflow/services/WorkflowInstanceService';
import EmailQueueService from '../../../src/services/EmailQueueService';
import { NotificationSchedulerService } from '../../../src/services/NotificationSchedulerService';
import { warsawDay } from '../../../src/utils/warsawDay';

jest.mock('../../../src/services/EmailQueueService', () => ({
  __esModule: true,
  default: { addToQueue: jest.fn() },
}));
// Harmonogram raportów importuje je, a StockNotificationService otwiera połączenie z Redisem
jest.mock('../../../src/services/StockNotificationService', () => ({ __esModule: true, default: {} }));
jest.mock('../../../src/services/ContractNotificationService', () => ({ __esModule: true, default: {} }));

const day = (offset: number) => {
  const date = new Date(`${warsawDay()}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
};

// Podmieniamy tylko zegar; timery muszą działać dla połączeń z bazą
const freezeClock = (now: string) => jest.useFakeTimers({
  now: new Date(now),
  doNotFake: [
    'hrtime', 'nextTick', 'performance', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame',
    'requestIdleCallback', 'cancelIdleCallback', 'setImmediate', 'clearImmediate', 'setInterval',
    'clearInterval', 'setTimeout', 'clearTimeout',
  ],
});

describePostgres('historia członkostwa w brygadach', () => {
  let db: TestDb;
  let service: BrigadeService;

  const members = () => db.source.query(
    'SELECT id, brigade_id, user_id, active, valid_from::text, valid_to::text FROM brigade_members ORDER BY id',
  );
  const userIds = (list: BrigadeMember[]) => list.map((member) => member.userId).sort();

  beforeAll(async () => {
    db = await createTestDb('brigade_membership');
  });
  afterEach(() => {
    jest.useRealTimers();
  });
  afterAll(async () => {
    await db?.destroy();
  });

  beforeEach(async () => {
    await db.reset();
    const metadata = db.source.getMetadata(ServiceTask);
    const runner = db.source.createQueryRunner();
    try {
      await runner.createTable(new Table({
        name: metadata.tableName,
        columns: metadata.columns.map((column) => ({
          name: column.databaseName,
          type: db.source.driver.normalizeType(column),
          isPrimary: column.isPrimary,
          isNullable: !column.isPrimary,
          isArray: column.isArray,
        })),
      }));
    } finally {
      await runner.release();
    }
    service = new BrigadeService();

    await db.source.query(`INSERT INTO users (id, first_name, last_name, email, active)
      VALUES (1,'A','A','a@x.pl',true), (2,'B','B','b@x.pl',true), (3,'C','C','c@x.pl',true),
        (9,'Admin','A','admin@x.pl',true)`);
    await db.source.query(`INSERT INTO brigades (id, code, name, active)
      VALUES (1,'B1','Pierwsza',true), (2,'B2','Druga',true)`);
    // 1 = obowiązujący, 2 = zakończony, 3 = przyszły
    await db.source.query(
      `INSERT INTO brigade_members (brigade_id, user_id, active, valid_from, valid_to, "workDays")
       VALUES (1,1,true,'2020-01-01',NULL,'[1]'), (1,2,true,'2020-01-01','2020-02-01','[1]'), (1,3,true,$1,NULL,'[1]')`,
      [day(10)],
    );
  });

  it('listy i liczniki pomijają zakończonych, zostawiają przyszłych i puste brygady', async () => {
    expect(userIds((await service.getBrigadeById(1))!.members)).toEqual([1, 3]);
    const { brigades, total } = await service.getBrigades();
    expect(total).toBe(2);
    expect(userIds(brigades.find((brigade) => brigade.id === 1)!.members)).toEqual([1, 3]);
    expect(brigades.find((brigade) => brigade.id === 2)!.members).toEqual([]);
    expect(userIds(await service.getBrigadeMembers(1))).toEqual([1, 3]);
    expect(await service.getUserBrigades(2)).toEqual([]);
    expect(await service.getUserBrigades(3)).toHaveLength(1);
    expect(await service.getBrigadeStatistics(1)).toMatchObject({ totalMembers: 2, activeMembers: 2 });

    // Brygada, w której wszyscy zakończyli, nadal jest na liście
    await db.source.query('UPDATE brigade_members SET valid_to = $1', [day(-1)]);
    expect((await service.getBrigades()).brigades.map((brigade) => brigade.members)).toEqual([[], []]);
  });

  it('edycja brygady z zakończonym członkiem przechodzi i nie zmienia wierszy członków', async () => {
    const before = await members();

    const updated = await service.updateBrigade(1, { name: 'Nowa nazwa' });

    expect(updated!.name).toBe('Nowa nazwa');
    expect(userIds(updated!.members)).toEqual([1, 3]);
    expect(await members()).toEqual(before);
  });

  it('po zakończeniu członkostwa można dodać osobę do innej brygady od dziś', async () => {
    // Domyślna instancja powstała przed podmianą bazy
    jest.spyOn(brigadeNotifications, 'notifyMemberAdded').mockResolvedValue();
    await service.removeMember(1, 9);
    await service.addMember({ brigadeId: 2, userId: 1, workDays: [1], validFrom: new Date(day(0)) }, 9);

    const rows = await members();
    expect(rows[0]).toMatchObject({ brigade_id: 1, active: true, valid_to: day(-1) });
    expect(rows[3]).toMatchObject({ brigade_id: 2, user_id: 1 });
  });

  it('nie usuwa brygady, która ma tylko zakończonych członków', async () => {
    await db.source.query('UPDATE brigade_members SET valid_to = $1', [day(-1)]);

    await expect(service.deleteBrigade(1)).rejects.toThrow('Brygada ma historię członków');
    expect(await members()).toHaveLength(3);
  });

  it('powiadomienia dostają tylko członkowie obowiązujący dziś', async () => {
    const notifications = new BrigadeNotificationService();

    const recipients: BrigadeMember[] = await (notifications as any).getMembersWithEmails(1);

    expect(userIds(recipients)).toEqual([1]);
  });

  const audit = () => db.source.query(
    'SELECT event_type, user_id, details, created_at FROM audit_logs ORDER BY id',
  );

  it('dodanie, edycja i zakończenie zapisują po jednym wpisie audytu z aktorem (także admina)', async () => {
    jest.spyOn(brigadeNotifications, 'notifyMemberAdded').mockResolvedValue();
    // Aktor 9 to admin: serwis nie ma dla niego wyjątku
    const added = await service.addMember(
      { brigadeId: 2, userId: 2, workDays: [1, 2], validFrom: new Date('2030-01-01') }, 9,
    );
    // Zmiana brygady jest odrzucana i nie zostawia wpisu w audycie
    await expect(service.updateMember(added.id, { brigadeId: 1 }, 9)).rejects.toThrow(/Nie można zmienić brygady/);
    await service.updateMember(added.id, { id: 1, workDays: [3] }, 9);
    await service.updateMember(added.id, { workDays: [3] }, 9);
    await service.removeMember(added.id, 9);
    await service.removeMember(added.id, 9);

    const entries = await audit();
    expect(entries.map((entry: any) => entry.event_type)).toEqual(
      ['BRIGADE_MEMBER_ADDED', 'BRIGADE_MEMBER_UPDATED', 'BRIGADE_MEMBER_ENDED'],
    );
    for (const entry of entries) {
      expect(entry.user_id).toBe(9);
      expect(entry.created_at).toBeTruthy();
      expect(entry.details).toMatchObject({
        targetType: 'brigade_member', targetId: added.id, brigadeId: 2, memberUserId: 2,
      });
    }
    expect(entries[0].details.changes).toEqual([
      { field: 'validFrom', previousValue: null, newValue: '2030-01-01' },
      { field: 'validTo', previousValue: null, newValue: null },
      { field: 'active', previousValue: null, newValue: true },
      { field: 'workDays', previousValue: null, newValue: [1, 2] },
      { field: 'brigadeId', previousValue: null, newValue: 2 },
      { field: 'userId', previousValue: null, newValue: 2 },
    ]);
    expect(entries[1].details.changes).toEqual([{ field: 'workDays', previousValue: [1, 2], newValue: [3] }]);
    expect(entries[2].details.changes).toEqual([{ field: 'validTo', previousValue: null, newValue: day(-1) }]);
  });

  it('błąd zapisu audytu cofa zmianę członkostwa i nie wysyła powiadomienia', async () => {
    const added = jest.spyOn(brigadeNotifications, 'notifyMemberAdded').mockResolvedValue();
    const removed = jest.spyOn(brigadeNotifications, 'notifyMemberRemoved').mockResolvedValue();
    added.mockClear();
    removed.mockClear();
    await db.source.query(`INSERT INTO service_tasks (id, task_number, title, brigade_id) VALUES (1,'S1','Serwis',1)`);
    await db.source.query('DROP TABLE audit_logs');
    const before = await members();

    await expect(service.addMember(
      { brigadeId: 2, userId: 2, workDays: [1], validFrom: new Date('2030-01-01') }, 9,
    )).rejects.toThrow(/audit_logs/);
    await expect(service.updateMember(1, { workDays: [5] }, 9)).rejects.toThrow(/audit_logs/);
    await expect(service.removeMember(1, 9)).rejects.toThrow(/audit_logs/);

    expect(await members()).toEqual(before);
    expect((await service.getBrigadeById(1))!.members.find((member) => member.id === 1)!.workDays).toEqual([1]);
    expect(added).not.toHaveBeenCalled();
    expect(removed).not.toHaveBeenCalled();
  });

  it('powiadamia o usunięciu tylko raz', async () => {
    const removed = jest.spyOn(brigadeNotifications, 'notifyMemberRemoved').mockResolvedValue();
    removed.mockClear();
    await db.source.query(`INSERT INTO service_tasks (id, task_number, title, brigade_id) VALUES (1,'S1','Serwis',1)`);

    await service.removeMember(1, 9);
    await service.removeMember(1, 9);

    expect(removed).toHaveBeenCalledTimes(1);
  });

  const reportCounts = async () => {
    const queue = EmailQueueService.addToQueue as jest.Mock;
    queue.mockClear();
    const scheduler = new NotificationSchedulerService();
    jest.spyOn(scheduler as any, 'getEmailsByRoles').mockResolvedValue(['k@x.pl']);
    await scheduler.sendDailyBrigadeReport();
    const { context } = queue.mock.calls[0][0];
    return Object.fromEntries(context.brigades.map((brigade: any) => [brigade.brigadeCode, brigade.activeMembers]));
  };

  it('raport dzienny liczy tylko członkostwo obejmujące dzień raportu', async () => {
    await db.source.query('DELETE FROM brigade_members');
    await db.source.query(
      `INSERT INTO brigade_members (brigade_id, user_id, active, valid_from, valid_to, "workDays")
       VALUES (1,1,true,$1,NULL,'[1]'), (1,2,true,'2020-01-01',$1,'[1]'), (1,3,true,'2020-01-01',NULL,'[1]'),
              (2,1,true,'2020-01-01',$2,'[1]'), (2,2,true,$3,NULL,'[1]'), (2,3,false,'2020-01-01',NULL,'[1]')`,
      [day(0), day(-1), day(1)],
    );

    expect(await reportCounts()).toEqual({ B1: 3, B2: 0 });
  });

  it.each([
    ['zimą', '2026-01-14T23:30:00Z', '2026-01-15', '2026-01-14'],
    ['latem', '2026-07-14T22:30:00Z', '2026-07-15', '2026-07-14'],
  ])('o 00:30 czasu polskiego %s „dziś” to nowy dzień', async (_season, now, today, yesterday) => {
    await db.source.query('DELETE FROM brigade_members');
    // 1 zaczyna dziś, 2 skończył wczoraj (wg UTC to jeszcze „dziś”)
    await db.source.query(
      `INSERT INTO brigade_members (id, brigade_id, user_id, active, valid_from, valid_to, "workDays")
       VALUES (11,1,1,true,$1,NULL,'[1]'), (12,1,2,true,'2020-01-01',$2,'[1]')`,
      [today, yesterday],
    );
    await db.source.query(`INSERT INTO service_tasks (id, task_number, title, brigade_id, gps_latitude, gps_longitude)
      VALUES (1,'S1','Serwis',1,52,21)`);
    await db.source.query('UPDATE users SET active = true');
    freezeClock(now);

    expect(warsawDay()).toBe(today);
    expect(userIds((await service.getBrigadeById(1))!.members)).toEqual([1]);
    expect(userIds((await service.getBrigades()).brigades.find((brigade) => brigade.id === 1)!.members)).toEqual([1]);
    expect(userIds(await service.getBrigadeMembers(1))).toEqual([1]);
    expect(await service.getUserBrigades(2)).toEqual([]);
    expect(await service.getBrigadeStatistics(1)).toMatchObject({ totalMembers: 1 });
    const recipients = await (new BrigadeNotificationService() as any).getMembersWithEmails(1);
    expect(userIds(recipients)).toEqual([1]);
    expect(await reportCounts()).toMatchObject({ B1: 1 });

    const isAssignee = (userId: number) => new WorkflowInstanceService().isAssignee(
      db.source.manager,
      { assignedUserId: null, assignedGroupType: 'BRIGADE', assignedGroupRef: '1' } as WorkflowStepRun,
      userId,
    );
    expect([await isAssignee(1), await isAssignee(2)]).toEqual([true, false]);

    const formsScope = async (userId: number) => {
      const query = db.source.getRepository(FormInstance).createQueryBuilder('instance');
      scopeFormInstances(query, { userId, user: { permissions: {} } } as unknown as Request);
      const [sql, params] = query.getQueryAndParameters();
      return { sql, params };
    };
    const { sql, params } = await formsScope(1);
    expect(sql).not.toContain('CURRENT_DATE');
    expect(params).toContain(today);

    const markers = async (userId: number) => {
      const json = jest.fn();
      const response = { json, status: jest.fn().mockReturnThis() } as unknown as Response;
      await MapController.getMarkers({ user: { id: userId, permissions: {} } } as unknown as Request, response);
      return json.mock.calls[0][0].data as unknown[];
    };
    expect(await markers(1)).toHaveLength(1);
    expect(await markers(2)).toHaveLength(0);

    await service.removeMember(11, 9);
    expect((await members())[0]).toMatchObject({ valid_to: yesterday });
  });

  it('mapa pokazuje zadania brygady tylko przy obowiązującym członkostwie', async () => {
    await db.source.query(`INSERT INTO service_tasks (id, task_number, title, brigade_id, gps_latitude, gps_longitude)
      VALUES (1,'S1','Serwis',1,52,21)`);
    const markers = async (userId: number) => {
      const json = jest.fn();
      const response = { json, status: jest.fn().mockReturnThis() } as unknown as Response;
      await MapController.getMarkers({ user: { id: userId, permissions: {} } } as unknown as Request, response);
      return json.mock.calls[0][0].data as unknown[];
    };

    expect(await markers(1)).toHaveLength(1);
    expect(await markers(2)).toHaveLength(0);
    expect(await markers(3)).toHaveLength(0);
  });
});
