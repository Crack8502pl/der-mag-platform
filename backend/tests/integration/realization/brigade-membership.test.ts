import 'reflect-metadata';
import { Table } from 'typeorm';
import type { Request, Response } from 'express';
import { MapController } from '../../../src/controllers/MapController';
import { BrigadeMember } from '../../../src/entities/BrigadeMember';
import { ServiceTask } from '../../../src/entities/ServiceTask';
import brigadeNotifications, { BrigadeNotificationService } from '../../../src/services/BrigadeNotificationService';
import { BrigadeService } from '../../../src/services/BrigadeService';
import { createTestDb, describePostgres, TestDb } from './realizationTestDb';

jest.mock('../../../src/services/EmailQueueService', () => ({
  __esModule: true,
  default: { addToQueue: jest.fn() },
}));

const day = (offset: number) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);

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
      VALUES (1,'A','A','a@x.pl',true), (2,'B','B','b@x.pl',true), (3,'C','C','c@x.pl',true)`);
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
    await service.removeMember(1);
    await service.addMember({ brigadeId: 2, userId: 1, workDays: [1], validFrom: new Date(day(0)) });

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
