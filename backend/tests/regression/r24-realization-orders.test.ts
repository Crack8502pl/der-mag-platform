// R24 – Zlecenia realizacji: tworzenie, lista, uprawnienia, anulowanie.
import { createContract, createUser, expectStatus, login, loginAdmin, unique } from './helpers';

describe('R24: zlecenia realizacji', () => {
  it('admin tworzy zlecenie z numerem RZ-RRRR-NNNNN; pojawia się na liście kontraktu z 0%', async () => {
    const admin = await loginAdmin();
    const contract = await createContract(admin);
    const title = unique('Zlecenie');

    const created = expectStatus(await admin.post('/api/realization/orders', {
      contractId: contract.id,
      title,
    }), 201, 'POST /api/realization/orders').data;
    expect(created.orderNumber).toMatch(/^RZ-\d{4}-\d{5}$/);

    const list = expectStatus(await admin.get(`/api/realization/orders?contractId=${contract.id}`), 200,
      'GET /api/realization/orders?contractId=').data;
    const item = list.find((order: { id: number }) => order.id === created.id);
    expect(item).toBeDefined();
    expect(item.orderNumber).toBe(created.orderNumber);
    expect(item.title).toBe(title);
    expect(item.progressPercent).toBe(0);
  });

  it('viewer widzi listę (200), ale nie tworzy zlecenia (403)', async () => {
    const admin = await loginAdmin();
    const contract = await createContract(admin);
    const viewer = await createUser(admin, 'viewer');
    const { session, response } = await login(viewer.username, viewer.password);
    expect(response.status).toBe(200);
    session.accessToken = response.body.data.accessToken;

    expectStatus(await session.get(`/api/realization/orders?contractId=${contract.id}`), 200,
      'GET /api/realization/orders (viewer)');
    expectStatus(await session.post('/api/realization/orders', {
      contractId: contract.id,
      title: unique('Zlecenie'),
    }), 403, 'POST /api/realization/orders (viewer)');
  });

  it('nieistniejący kontrakt = 404', async () => {
    const admin = await loginAdmin();
    expectStatus(await admin.post('/api/realization/orders', {
      contractId: 999999999,
      title: unique('Zlecenie'),
    }), 404, 'POST /api/realization/orders (brak kontraktu)');
  });

  it('anulowanie bez powodu = 400; z powodem 10+ znaków = 200 i status CANCELLED', async () => {
    const admin = await loginAdmin();
    const contract = await createContract(admin);
    const order = expectStatus(await admin.post('/api/realization/orders', {
      contractId: contract.id,
      title: unique('Zlecenie'),
    }), 201, 'POST /api/realization/orders (do anulowania)').data;

    expectStatus(await admin.post(`/api/realization/orders/${order.id}/cancel`, { reason: '' }), 400,
      'POST /api/realization/orders/:id/cancel (pusty powód)');

    const cancelled = expectStatus(await admin.post(`/api/realization/orders/${order.id}/cancel`, {
      reason: 'Zlecenie testowe regresji R24',
    }), 200, 'POST /api/realization/orders/:id/cancel').data;
    expect(cancelled.status).toBe('CANCELLED');
  });
});
