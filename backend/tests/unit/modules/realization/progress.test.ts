import { computeTaskProgress, computeOrderProgress, NO_ACTIVITIES_LABEL } from '../../../../src/modules/realization/logic/progress';
import type { TaskProgress } from '../../../../src/modules/realization/logic/progress';

describe('realization progress', () => {
  describe('computeTaskProgress', () => {
    it('zwraca 0 i brak czynności dla 0/0', () => {
      expect(computeTaskProgress({ orderTaskStatus: 'IN_PROGRESS', activitiesTotal: 0, activitiesCompleted: 0 }))
        .toEqual({ percent: 0, noActivities: true });
      expect(NO_ACTIVITIES_LABEL).toBe('Brak listy czynności');
    });

    it('zwraca 100 dla 0/0 gdy zadanie odebrane', () => {
      expect(computeTaskProgress({ orderTaskStatus: 'ACCEPTED', activitiesTotal: 0, activitiesCompleted: 0 }))
        .toEqual({ percent: 100, noActivities: true });
    });

    it('liczy procent z czynności', () => {
      expect(computeTaskProgress({ orderTaskStatus: 'IN_PROGRESS', activitiesTotal: 3, activitiesCompleted: 1 }).percent).toBe(33);
      expect(computeTaskProgress({ orderTaskStatus: 'IN_PROGRESS', activitiesTotal: 3, activitiesCompleted: 2 }).percent).toBe(67);
      expect(computeTaskProgress({ orderTaskStatus: 'IN_PROGRESS', activitiesTotal: 3, activitiesCompleted: 3 }))
        .toEqual({ percent: 100, noActivities: false });
    });

    it('ogranicza wykonane do liczby wszystkich czynności', () => {
      expect(computeTaskProgress({ orderTaskStatus: 'IN_PROGRESS', activitiesTotal: 2, activitiesCompleted: 5 }).percent).toBe(100);
    });

    it('traktuje ujemne wejścia jak 0', () => {
      expect(computeTaskProgress({ orderTaskStatus: 'IN_PROGRESS', activitiesTotal: 4, activitiesCompleted: -2 }).percent).toBe(0);
      expect(computeTaskProgress({ orderTaskStatus: 'IN_PROGRESS', activitiesTotal: -1, activitiesCompleted: 0 }))
        .toEqual({ percent: 0, noActivities: true });
    });
  });

  describe('computeOrderProgress', () => {
    const p = (percent: number): TaskProgress => ({ percent, noActivities: false });

    it('liczy średnią zadań', () => {
      expect(computeOrderProgress([
        { orderTaskStatus: 'IN_PROGRESS', progress: p(100) },
        { orderTaskStatus: 'PLANNED', progress: p(0) },
        { orderTaskStatus: 'IN_PROGRESS', progress: p(50) },
      ])).toBe(50);
    });

    it('pomija zadania usunięte', () => {
      expect(computeOrderProgress([
        { orderTaskStatus: 'IN_PROGRESS', progress: p(100) },
        { orderTaskStatus: 'REMOVED', progress: p(0) },
      ])).toBe(100);
    });

    it('zwraca 0 dla pustej listy', () => {
      expect(computeOrderProgress([])).toBe(0);
    });
  });
});
