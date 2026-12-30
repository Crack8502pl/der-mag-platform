import type { OrderTaskStatus, ReleaseKind } from '../contracts';

export type RealizationStage = 'COMPLETION' | 'PREFABRICATION' | 'READY' | 'IN_PROGRESS' | 'DONE' | 'BLOCKED';

export interface AuxiliaryTaskInfo { taskNumber: string; taskType: string; status: string; }

export interface ReadinessInput {
  orderTaskStatus: OrderTaskStatus;
  subsystemTaskStatus: string | null; // null = zadanie bez SubsystemTask
  requiresPrefabrication: boolean;
  release: { kind: ReleaseKind; reason: string } | null;
  auxiliaryTasks: AuxiliaryTaskInfo[];
}

export interface ReadinessResult {
  ready: boolean;
  stage: RealizationStage;
  noLogistics: boolean;
  missing: string[];
  warnings: string[];
}

export const STAGE_LABELS: Record<RealizationStage, string> = {
  COMPLETION: 'Kompletacja',
  PREFABRICATION: 'Prefabrykacja',
  READY: 'Gotowe',
  IN_PROGRESS: 'W realizacji',
  DONE: 'Zrealizowane',
  BLOCKED: 'Zablokowane'
};

const AFTER_COMPLETION: string[] = [
  'COMPLETION_COMPLETED',
  'PREFABRICATION_ASSIGNED',
  'PREFABRICATION_IN_PROGRESS',
  'PREFABRICATION_COMPLETED',
  'READY_FOR_DEPLOYMENT',
  'DEPLOYED',
  'VERIFIED'
];

const AFTER_PREFABRICATION: string[] = [
  'PREFABRICATION_COMPLETED',
  'READY_FOR_DEPLOYMENT',
  'DEPLOYED',
  'VERIFIED'
];

function auxiliaryWarnings(auxiliaryTasks: AuxiliaryTaskInfo[]): string[] {
  const warnings: string[] = [];
  for (const aux of auxiliaryTasks) {
    if (AFTER_COMPLETION.includes(aux.status) || aux.status === 'CANCELLED') {
      continue;
    }
    if (aux.taskType === 'KOMPLETACJA_SZAF') {
      warnings.push(`Kompletacja szafy ${aux.taskNumber} niezakończona`);
    } else if (aux.taskType === 'KOMPLETACJA_WYSYLKI') {
      warnings.push(`Wysyłka ${aux.taskNumber} niezakończona`);
    }
  }
  return warnings;
}

export function computeReadiness(input: ReadinessInput): ReadinessResult {
  const { orderTaskStatus, subsystemTaskStatus, requiresPrefabrication, release, auxiliaryTasks } = input;

  // a. Zadanie odebrane
  if (orderTaskStatus === 'ACCEPTED') {
    return { ready: true, stage: 'DONE', noLogistics: false, missing: [], warnings: [] };
  }

  // b. Prace rozpoczęte lub w odbiorze
  if (orderTaskStatus === 'IN_PROGRESS' || orderTaskStatus === 'SUBMITTED' || orderTaskStatus === 'REJECTED') {
    return { ready: true, stage: 'IN_PROGRESS', noLogistics: false, missing: [], warnings: [] };
  }

  // c. Zadanie usunięte ze zlecenia
  if (orderTaskStatus === 'REMOVED') {
    return { ready: false, stage: 'BLOCKED', noLogistics: false, missing: ['Zadanie usunięte ze zlecenia'], warnings: [] };
  }

  // d. Zadanie anulowane w logistyce – potwierdzenie gotowości nie pomaga
  if (subsystemTaskStatus === 'CANCELLED') {
    return { ready: false, stage: 'BLOCKED', noLogistics: false, missing: ['Zadanie anulowane w logistyce'], warnings: [] };
  }

  // e. Zadanie bez SubsystemTask
  if (subsystemTaskStatus === null) {
    if (release) {
      return {
        ready: true,
        stage: 'READY',
        noLogistics: true,
        missing: [],
        warnings: [
          `Bez logistyki – gotowość potwierdził kierownik: ${release.reason}`,
          ...auxiliaryWarnings(auxiliaryTasks)
        ]
      };
    }
    return {
      ready: false,
      stage: 'BLOCKED',
      noLogistics: true,
      missing: ['Zadanie bez logistyki – wymaga potwierdzenia gotowości przez kierownika'],
      warnings: auxiliaryWarnings(auxiliaryTasks)
    };
  }

  // f. Zadanie z logistyką
  const st = subsystemTaskStatus;
  const completionDone = AFTER_COMPLETION.includes(st);
  const prefabDone = AFTER_PREFABRICATION.includes(st);

  let stage: RealizationStage;
  if (!completionDone) {
    stage = 'COMPLETION';
  } else if (requiresPrefabrication && !prefabDone) {
    stage = 'PREFABRICATION';
  } else {
    stage = 'READY';
  }

  const missing: string[] = [];
  const warnings: string[] = [];

  if (!completionDone) {
    missing.push('Kompletacja niezakończona');
  }
  if (requiresPrefabrication && completionDone && !prefabDone) {
    missing.push('Prefabrykacja niezakończona');
  }

  const logisticsReady = requiresPrefabrication ? prefabDone : completionDone;

  if (st === 'DEPLOYED' || st === 'VERIFIED') {
    warnings.push('Logistyka oznacza zadanie jako już zamontowane');
  }

  let ready: boolean;
  if (!logisticsReady && release) {
    ready = true;
    warnings.push(`Dopuszczone ręcznie mimo braków: ${release.reason}`);
  } else {
    ready = logisticsReady;
  }

  warnings.push(...auxiliaryWarnings(auxiliaryTasks));

  return { ready, stage, noLogistics: false, missing, warnings };
}
