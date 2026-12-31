import { computeReadiness, ReadinessInput, STAGE_LABELS } from '../../../../src/modules/realization/logic/readiness';

const base: ReadinessInput = {
  orderTaskStatus: 'PLANNED',
  subsystemTaskStatus: 'CREATED',
  requiresPrefabrication: false,
  release: null,
  auxiliaryTasks: [],
  shortages: []
};

const run = (overrides: Partial<ReadinessInput>) => computeReadiness({ ...base, ...overrides });

describe('computeReadiness', () => {
  it('zwraca etap DONE dla zadania odebranego', () => {
    const result = run({ orderTaskStatus: 'ACCEPTED', subsystemTaskStatus: 'CREATED' });
    expect(result.stage).toBe('DONE');
    expect(result.ready).toBe(true);
  });

  it.each(['IN_PROGRESS', 'SUBMITTED', 'REJECTED'] as const)('zwraca IN_PROGRESS i gotowość dla statusu %s', (status) => {
    const result = run({ orderTaskStatus: status });
    expect(result.stage).toBe('IN_PROGRESS');
    expect(result.ready).toBe(true);
  });

  it('blokuje zadanie usunięte ze zlecenia', () => {
    const result = run({ orderTaskStatus: 'REMOVED', subsystemTaskStatus: 'READY_FOR_DEPLOYMENT' });
    expect(result.stage).toBe('BLOCKED');
    expect(result.ready).toBe(false);
    expect(result.missing).toEqual(['Zadanie usunięte ze zlecenia']);
  });

  it('blokuje zadanie anulowane w logistyce także z potwierdzeniem', () => {
    const result = run({
      subsystemTaskStatus: 'CANCELLED',
      release: { kind: 'OVERRIDE', reason: 'Potwierdzenie kierownika' }
    });
    expect(result.stage).toBe('BLOCKED');
    expect(result.ready).toBe(false);
    expect(result.missing).toEqual(['Zadanie anulowane w logistyce']);
  });

  it('blokuje zadanie bez logistyki bez potwierdzenia', () => {
    const result = run({ subsystemTaskStatus: null, release: null });
    expect(result.stage).toBe('BLOCKED');
    expect(result.ready).toBe(false);
    expect(result.noLogistics).toBe(true);
    expect(result.missing).toEqual(['Zadanie bez logistyki – wymaga potwierdzenia gotowości przez kierownika']);
  });

  it('zadanie bez logistyki z potwierdzeniem jest gotowe z ostrzeżeniem', () => {
    const result = run({
      subsystemTaskStatus: null,
      release: { kind: 'NO_LOGISTICS', reason: 'Montaż ręczny' }
    });
    expect(result.stage).toBe('READY');
    expect(result.ready).toBe(true);
    expect(result.noLogistics).toBe(true);
    expect(result.warnings).toContain('Zaakceptowano bez kompletacji: Montaż ręczny');
  });

  it('zwraca ostrzeżenia pomocnicze także dla zadania bez logistyki i bez potwierdzenia', () => {
    const result = run({
      subsystemTaskStatus: null,
      release: null,
      auxiliaryTasks: [
        { taskNumber: 'S-1', taskType: 'KOMPLETACJA_SZAF', status: 'CREATED' },
        { taskNumber: 'W-2', taskType: 'KOMPLETACJA_WYSYLKI', status: 'CREATED' }
      ]
    });
    expect(result.ready).toBe(false);
    expect(result.stage).toBe('BLOCKED');
    expect(result.warnings).toEqual([
      'Kompletacja szafy S-1 niezakończona',
      'Wysyłka W-2 niezakończona'
    ]);
  });

  it('wymaga prefabrykacji: CREATED daje etap kompletacji', () => {
    const result = run({ requiresPrefabrication: true, subsystemTaskStatus: 'CREATED' });
    expect(result.stage).toBe('COMPLETION');
    expect(result.ready).toBe(false);
  });

  it('wymaga prefabrykacji: po kompletacji etap prefabrykacji', () => {
    const result = run({ requiresPrefabrication: true, subsystemTaskStatus: 'COMPLETION_COMPLETED' });
    expect(result.stage).toBe('PREFABRICATION');
    expect(result.ready).toBe(false);
    expect(result.missing).toContain('Prefabrykacja niezakończona');
  });

  it('wymaga prefabrykacji: po prefabrykacji zadanie gotowe', () => {
    const result = run({ requiresPrefabrication: true, subsystemTaskStatus: 'PREFABRICATION_COMPLETED' });
    expect(result.stage).toBe('READY');
    expect(result.ready).toBe(true);
    expect(result.missing).toEqual([]);
  });

  it('bez prefabrykacji: po kompletacji zadanie gotowe', () => {
    const result = run({ requiresPrefabrication: false, subsystemTaskStatus: 'COMPLETION_COMPLETED' });
    expect(result.stage).toBe('READY');
    expect(result.ready).toBe(true);
  });

  it('bez prefabrykacji: w trakcie kompletacji etap COMPLETION', () => {
    const result = run({ requiresPrefabrication: false, subsystemTaskStatus: 'COMPLETION_IN_PROGRESS' });
    expect(result.stage).toBe('COMPLETION');
    expect(result.ready).toBe(false);
    expect(result.missing).toContain('Kompletacja niezakończona');
  });

  it('READY_FOR_DEPLOYMENT jest gotowe w obu wariantach prefabrykacji', () => {
    const withPrefab = run({ requiresPrefabrication: true, subsystemTaskStatus: 'READY_FOR_DEPLOYMENT' });
    const withoutPrefab = run({ requiresPrefabrication: false, subsystemTaskStatus: 'READY_FOR_DEPLOYMENT' });
    expect(withPrefab.ready).toBe(true);
    expect(withoutPrefab.ready).toBe(true);
  });

  it('DEPLOYED jest gotowe z ostrzeżeniem o zamontowaniu', () => {
    const result = run({ subsystemTaskStatus: 'DEPLOYED' });
    expect(result.ready).toBe(true);
    expect(result.warnings).toContain('Logistyka oznacza zadanie jako już zamontowane');
  });

  it('potwierdzenie (OVERRIDE) dopuszcza zadanie mimo braków', () => {
    const result = run({
      subsystemTaskStatus: 'COMPLETION_IN_PROGRESS',
      release: { kind: 'OVERRIDE', reason: 'Materiał dostarczony osobiście' }
    });
    expect(result.ready).toBe(true);
    expect(result.missing).toContain('Kompletacja niezakończona');
    expect(result.warnings).toContain('Dopuszczone ręcznie mimo braków: Materiał dostarczony osobiście');
  });

  it('niezakończona kompletacja szafy i wysyłki daje dwa ostrzeżenia bez blokady', () => {
    const result = run({
      subsystemTaskStatus: 'COMPLETION_COMPLETED',
      auxiliaryTasks: [
        { taskNumber: 'S-1', taskType: 'KOMPLETACJA_SZAF', status: 'CREATED' },
        { taskNumber: 'W-2', taskType: 'KOMPLETACJA_WYSYLKI', status: 'COMPLETION_IN_PROGRESS' }
      ]
    });
    expect(result.ready).toBe(true);
    expect(result.warnings).toEqual([
      'Kompletacja szafy S-1 niezakończona',
      'Wysyłka W-2 niezakończona'
    ]);
  });

  it('zakończone lub anulowane zadania pomocnicze nie dają ostrzeżeń', () => {
    const result = run({
      subsystemTaskStatus: 'COMPLETION_COMPLETED',
      auxiliaryTasks: [
        { taskNumber: 'S-1', taskType: 'KOMPLETACJA_SZAF', status: 'COMPLETION_COMPLETED' },
        { taskNumber: 'W-2', taskType: 'KOMPLETACJA_WYSYLKI', status: 'CANCELLED' }
      ]
    });
    expect(result.warnings).toEqual([]);
  });

  it('wynik zawsze zawiera tablice missing i warnings', () => {
    const result = run({ subsystemTaskStatus: 'VERIFIED' });
    expect(Array.isArray(result.missing)).toBe(true);
    expect(Array.isArray(result.warnings)).toBe(true);
  });

  describe('rodzaj akceptacji', () => {
    const noLogistics = { kind: 'NO_LOGISTICS', reason: 'Montaż ręczny' } as const;
    const override = { kind: 'OVERRIDE', reason: 'Materiał na obiekcie' } as const;

    it('NO_LOGISTICS nie działa, gdy zadanie ma logistykę', () => {
      const result = run({ subsystemTaskStatus: 'CREATED', release: noLogistics });
      expect(result.ready).toBe(false);
      expect(result.warnings).toEqual([]);
    });

    it('OVERRIDE nie działa dla zadania bez logistyki', () => {
      const result = run({ subsystemTaskStatus: null, release: override });
      expect(result.ready).toBe(false);
      expect(result.stage).toBe('BLOCKED');
      expect(result.warnings).toEqual([]);
    });

    it('nie dodaje adnotacji OVERRIDE, gdy logistyka jest gotowa', () => {
      expect(run({ subsystemTaskStatus: 'COMPLETION_COMPLETED', release: override }).warnings).toEqual([]);
    });

    it.each(['IN_PROGRESS', 'ACCEPTED'] as const)('pokazuje adnotacje akceptacji w statusie %s', (orderTaskStatus) => {
      expect(run({ orderTaskStatus, subsystemTaskStatus: null, release: noLogistics }).warnings)
        .toEqual(['Zaakceptowano bez kompletacji: Montaż ręczny']);
      expect(run({ orderTaskStatus, release: override }).warnings)
        .toEqual(['Dopuszczone ręcznie mimo braków: Materiał na obiekcie']);
    });
  });

  describe('braki z magazynu', () => {
    const shortage = { materialName: 'Kabel', substitute: null, accepted: false, supplemented: false };
    const blockingText = 'Brak z magazynu: Kabel – wymaga akceptacji';
    const onSiteText = 'Brak materiału: Kabel – do uzupełnienia na obiekcie';

    it('blokuje mimo zakończonej kompletacji, bez zmiany etapu', () => {
      const result = run({ subsystemTaskStatus: 'COMPLETION_COMPLETED', shortages: [shortage] });
      expect(result.ready).toBe(false);
      expect(result.stage).toBe('READY');
      expect(result.missing).toEqual([blockingText]);
      expect(result.warnings).toEqual([onSiteText]);
    });

    it('blokuje mimo wcześniejszej akceptacji OVERRIDE', () => {
      const result = run({ release: { kind: 'OVERRIDE', reason: 'Zgoda kierownika' }, shortages: [shortage] });
      expect(result.ready).toBe(false);
      expect(result.missing).toContain(blockingText);
    });

    it('bez logistyki ustawia etap BLOCKED mimo akceptacji', () => {
      const result = run({
        subsystemTaskStatus: null,
        release: { kind: 'NO_LOGISTICS', reason: 'Montaż ręczny' },
        shortages: [shortage]
      });
      expect(result.ready).toBe(false);
      expect(result.stage).toBe('BLOCKED');
      expect(result.missing).toEqual([blockingText]);
    });

    it('zaakceptowany brak nie blokuje i zostaje w adnotacji', () => {
      const result = run({ subsystemTaskStatus: 'COMPLETION_COMPLETED', shortages: [{ ...shortage, accepted: true }] });
      expect(result.ready).toBe(true);
      expect(result.missing).toEqual([]);
      expect(result.warnings).toEqual([onSiteText]);
    });

    it('adnotacja podaje zamiennik', () => {
      const result = run({ shortages: [{ ...shortage, accepted: true, substitute: 'Przewód' }] });
      expect(result.warnings).toEqual(['Brak materiału: Kabel – zamiennik: Przewód']);
    });

    it.each(['IN_PROGRESS', 'SUBMITTED', 'REJECTED', 'ACCEPTED'] as const)('adnotacja jest widoczna w statusie %s', (orderTaskStatus) => {
      const result = run({ orderTaskStatus, shortages: [shortage] });
      expect(result.ready).toBe(true);
      expect(result.missing).toEqual([]);
      expect(result.warnings).toEqual([onSiteText]);
    });

    it('zadanie usunięte nie ma adnotacji', () => {
      expect(run({ orderTaskStatus: 'REMOVED', shortages: [shortage] }).warnings).toEqual([]);
    });

    it.each(['PLANNED', 'IN_PROGRESS'] as const)('uzupełniony brak nie blokuje i nie ma adnotacji (%s)', (orderTaskStatus) => {
      const result = run({
        orderTaskStatus,
        subsystemTaskStatus: 'COMPLETION_COMPLETED',
        shortages: [{ ...shortage, supplemented: true }]
      });
      expect(result.ready).toBe(true);
      expect(result.missing).toEqual([]);
      expect(result.warnings).toEqual([]);
    });
  });

  it('każdy etap ma etykietę', () => {
    for (const label of Object.values(STAGE_LABELS)) {
      expect(label).not.toBe('');
    }
  });
});
