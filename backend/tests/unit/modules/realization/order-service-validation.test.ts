import type { DataSource } from 'typeorm';
import type { RealizationActor } from '../../../../src/modules/realization/contracts';
import { RealizationError } from '../../../../src/modules/realization/errors';
import { RealizationOrderService } from '../../../../src/modules/realization/services/RealizationOrderService';
import { DomainEventBus } from '../../../../src/modules/events/DomainEventBus';

// Walidacja działa przed otwarciem transakcji, więc źródło danych nie jest używane.
const service = new RealizationOrderService({} as unknown as DataSource, new DomainEventBus());
const actor: RealizationActor = { id: 1, permissions: { realization: { plan: true } } };

async function expectValidationError(promise: Promise<unknown>): Promise<void> {
  const error = await promise.then(() => null, (reason: unknown) => reason);
  expect(error).toBeInstanceOf(RealizationError);
  expect(error).toMatchObject({ code: 'VALIDATION_FAILED', status: 400 });
}

describe('walidacja serwisu zleceń (identyfikatory i daty)', () => {
  it('contractId większy niż zakres int4 jest odrzucany jako VALIDATION_FAILED', async () => {
    await expectValidationError(service.create({ contractId: 9999999999, title: 'Zlecenie' }, actor));
  });

  it('contractId w postaci tekstu większego niż zakres int4 jest odrzucany', async () => {
    await expectValidationError(service.create({ contractId: '2147483648', title: 'Zlecenie' }, actor));
  });

  it('nieistniejąca data 2027-02-30 jest odrzucana', async () => {
    await expectValidationError(service.create({ contractId: 1, title: 'Zlecenie', plannedStartAt: '2027-02-30' }, actor));
  });

  it('nieistniejąca data 2027-02-29 (rok nieprzestępny) jest odrzucana w dacie zakończenia', async () => {
    await expectValidationError(service.create({ contractId: 1, title: 'Zlecenie', plannedEndAt: '2027-02-29T10:00:00Z' }, actor));
  });

  it('miesiąc 13 jest odrzucany', async () => {
    await expectValidationError(service.create({ contractId: 1, title: 'Zlecenie', plannedStartAt: '2027-13-01' }, actor));
  });
});
