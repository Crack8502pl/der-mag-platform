import { RealizationOrderTask } from '../../../../src/modules/realization/entities/RealizationOrderTask';
import { ORDER_TASK_STATUSES, RELEASE_KINDS } from '../../../../src/modules/realization/contracts';

describe('RealizationOrderTask – typy pól zgodne z bazą i kontraktami', () => {
  it('status przyjmuje wartości z ORDER_TASK_STATUSES, w tym REMOVED i SUBMITTED', () => {
    const removed: Pick<RealizationOrderTask, 'status'> = { status: 'REMOVED' };
    const submitted: Pick<RealizationOrderTask, 'status'> = { status: 'SUBMITTED' };

    expect(ORDER_TASK_STATUSES).toContain(removed.status);
    expect(ORDER_TASK_STATUSES).toContain(submitted.status);
  });

  it('releaseKind przyjmuje wartości NO_LOGISTICS i OVERRIDE', () => {
    const noLogistics: Pick<RealizationOrderTask, 'releaseKind'> = { releaseKind: 'NO_LOGISTICS' };
    const override: Pick<RealizationOrderTask, 'releaseKind'> = { releaseKind: 'OVERRIDE' };

    expect(RELEASE_KINDS).toContain(noLogistics.releaseKind);
    expect(RELEASE_KINDS).toContain(override.releaseKind);
  });

  it('typy encji są tymi samymi typami co w contracts (zbiory wartości się zgadzają)', () => {
    expect([...ORDER_TASK_STATUSES]).toEqual(['PLANNED', 'IN_PROGRESS', 'SUBMITTED', 'REJECTED', 'ACCEPTED', 'REMOVED']);
    expect([...RELEASE_KINDS]).toEqual(['NO_LOGISTICS', 'OVERRIDE']);
  });
});
