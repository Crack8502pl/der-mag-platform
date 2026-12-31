import 'reflect-metadata';
import type { Request, Response } from 'express';
import { BrigadeController } from '../../../src/controllers/BrigadeController';
import { BrigadeService } from '../../../src/services/BrigadeService';
import { createTestDb, describePostgres, TestDb } from './realizationTestDb';

describePostgres('usuwanie brygady z wpisami harmonogramu (R-27c)', () => {
  let db: TestDb;
  let service: BrigadeService;

  const brigadeExists = async (id: number) =>
    (await db.source.query('SELECT id FROM brigades WHERE id = $1', [id])).length === 1;

  beforeAll(async () => {
    db = await createTestDb('brigade_delete');
  });
  afterAll(async () => {
    await db?.destroy();
  });

  beforeEach(async () => {
    await db.reset();
    service = new BrigadeService();
    await db.source.query(`INSERT INTO contracts (id) VALUES (1)`);
    await db.source.query(`INSERT INTO brigades (id, code, name, active) VALUES
      (1, 'B1', 'Pierwsza', TRUE), (2, 'B2', 'Druga', TRUE)`);
    await db.source.query(
      `INSERT INTO realization_orders (id, order_number, contract_id, title) VALUES (1, 'ORD-001', 1, 'Test')`,
    );
  });

  it('nie usuwa brygady z historią członków (zakończone członkostwo) i zwraca 409', async () => {
    await db.source.query(`INSERT INTO users (id, first_name, last_name, email, active)
      VALUES (1, 'A', 'A', 'a@x.pl', true)`);
    await db.source.query(
      `INSERT INTO brigade_members (brigade_id, user_id, active, valid_from, valid_to, "workDays")
       VALUES (2, 1, true, '2020-01-01', '2020-02-01', '[1]')`,
    );

    await expect(service.deleteBrigade(2)).rejects.toThrow(
      'Brygada ma historię członków. Oznacz ją jako nieaktywną.',
    );
    expect(await brigadeExists(2)).toBe(true);

    const json = jest.fn();
    const status = jest.fn().mockReturnThis();
    await new BrigadeController().deleteBrigade(
      { params: { id: '2' } } as unknown as Request,
      { json, status } as unknown as Response,
    );
    expect(status).toHaveBeenCalledWith(409);
    expect(json).toHaveBeenCalledWith({
      success: false,
      message: 'Brygada ma historię członków. Oznacz ją jako nieaktywną.',
    });
  });

  it('usuwa brygadę bez wpisów harmonogramu', async () => {
    await service.deleteBrigade(2);

    expect(await brigadeExists(2)).toBe(false);
  });

  it('nie usuwa brygady z aktywnym wpisem harmonogramu', async () => {
    await db.source.query(
      `INSERT INTO realization_schedule_entries (order_id, brigade_id, starts_at, ends_at)
       VALUES (1, 1, '2027-01-05T07:00:00Z', '2027-01-05T11:00:00Z')`,
    );

    await expect(service.deleteBrigade(1)).rejects.toThrow(
      'Brygada ma wpisy w harmonogramie. Oznacz ją jako nieaktywną.',
    );
    expect(await brigadeExists(1)).toBe(true);
  });

  it('nie usuwa brygady, której wpis harmonogramu jest już usunięty (deleted_at)', async () => {
    await db.source.query(
      `INSERT INTO realization_schedule_entries (order_id, brigade_id, starts_at, ends_at, deleted_at)
       VALUES (1, 1, '2027-01-05T07:00:00Z', '2027-01-05T11:00:00Z', now())`,
    );

    await expect(service.deleteBrigade(1)).rejects.toThrow('Brygada ma wpisy w harmonogramie');
    expect(await brigadeExists(1)).toBe(true);
  });

  it('wpis innej brygady nie blokuje usunięcia', async () => {
    await db.source.query(
      `INSERT INTO realization_schedule_entries (order_id, brigade_id, starts_at, ends_at)
       VALUES (1, 1, '2027-01-05T07:00:00Z', '2027-01-05T11:00:00Z')`,
    );

    await service.deleteBrigade(2);

    expect(await brigadeExists(2)).toBe(false);
    expect(await brigadeExists(1)).toBe(true);
  });

  it('kontroler zwraca 409 z komunikatem po polsku dla brygady z wpisami', async () => {
    await db.source.query(
      `INSERT INTO realization_schedule_entries (order_id, brigade_id, starts_at, ends_at)
       VALUES (1, 1, '2027-01-05T07:00:00Z', '2027-01-05T11:00:00Z')`,
    );
    const json = jest.fn();
    const status = jest.fn().mockReturnThis();
    const response = { json, status } as unknown as Response;
    const request = { params: { id: '1' } } as unknown as Request;

    await new BrigadeController().deleteBrigade(request, response);

    expect(status).toHaveBeenCalledWith(409);
    expect(json).toHaveBeenCalledWith({
      success: false,
      message: 'Brygada ma wpisy w harmonogramie. Oznacz ją jako nieaktywną.',
    });
    expect(await brigadeExists(1)).toBe(true);
  });
});
