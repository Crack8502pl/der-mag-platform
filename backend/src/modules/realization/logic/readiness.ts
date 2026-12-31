import type { OrderTaskStatus, ReleaseKind } from '../contracts';

export type RealizationStage = 'COMPLETION' | 'PREFABRICATION' | 'READY' | 'IN_PROGRESS' | 'DONE' | 'BLOCKED';

export interface AuxiliaryTaskInfo { taskNumber: string; taskType: string; status: string; }

export interface ReadinessInput {
  orderTaskStatus: OrderTaskStatus;
  subsystemTaskStatus: string | null; // null = zadanie bez SubsystemTask
  requiresPrefabrication: boolean;
  release: { kind: ReleaseKind; reason: string } | null;
  auxiliaryTasks: AuxiliaryTaskInfo[];
  shortages: Array<{ materialName: string; substitute: string | null; accepted: boolean; supplemented: boolean }>;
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

function shortageWarnings(shortages: ReadinessInput['shortages']): string[] {
  return shortages
    .filter((shortage) => !shortage.supplemented)
    .map((shortage) =>
      shortage.substitute
        ? `Brak materiału: ${shortage.materialName} – zamiennik: ${shortage.substitute}`
        : `Brak materiału: ${shortage.materialName} – do uzupełnienia na obiekcie`
    );
}

/** Akceptacja pasująca do zadania: NO_LOGISTICS tylko bez logistyki, OVERRIDE tylko z logistyką. */
function effectiveRelease(input: ReadinessInput): ReadinessInput['release'] {
  const expected = input.subsystemTaskStatus === null ? 'NO_LOGISTICS' : 'OVERRIDE';
  return input.release?.kind === expected ? input.release : null;
}

function isLogisticsReady(status: string, requiresPrefabrication: boolean): boolean {
  return (requiresPrefabrication ? AFTER_PREFABRICATION : AFTER_COMPLETION).includes(status);
}

function releaseWarnings(input: ReadinessInput): string[] {
  const { subsystemTaskStatus, requiresPrefabrication } = input;
  const release = effectiveRelease(input);
  if (!release || subsystemTaskStatus === 'CANCELLED') {
    return [];
  }
  if (subsystemTaskStatus === null) {
    return [`Zaakceptowano bez kompletacji: ${release.reason}`];
  }
  return isLogisticsReady(subsystemTaskStatus, requiresPrefabrication)
    ? []
    : [`Dopuszczone ręcznie mimo braków: ${release.reason}`];
}

export function computeReadiness(input: ReadinessInput): ReadinessResult {
  const { orderTaskStatus, shortages } = input;

  // a. Zadanie usunięte ze zlecenia – bez adnotacji
  if (orderTaskStatus === 'REMOVED') {
    return { ready: false, stage: 'BLOCKED', noLogistics: false, missing: ['Zadanie usunięte ze zlecenia'], warnings: [] };
  }

  // b. Zadanie odebrane, w realizacji lub w odbiorze – gotowość już nie jest oceniana
  if (orderTaskStatus !== 'PLANNED') {
    return {
      ready: true,
      stage: orderTaskStatus === 'ACCEPTED' ? 'DONE' : 'IN_PROGRESS',
      noLogistics: false,
      missing: [],
      warnings: [...releaseWarnings(input), ...shortageWarnings(shortages)]
    };
  }

  // c. Zadanie zaplanowane: logistyka, a potem niezaakceptowane braki
  const result = computePlannedReadiness(input);
  const blocking = shortages.filter((shortage) => !shortage.accepted && !shortage.supplemented);
  if (blocking.length === 0) {
    return result;
  }
  return {
    ...result,
    ready: false,
    stage: result.noLogistics ? 'BLOCKED' : result.stage,
    missing: [
      ...result.missing,
      ...blocking.map((shortage) => `Brak z magazynu: ${shortage.materialName} – wymaga akceptacji`)
    ]
  };
}

function computePlannedReadiness(input: ReadinessInput): ReadinessResult {
  const { subsystemTaskStatus, requiresPrefabrication, auxiliaryTasks, shortages } = input;
  const release = effectiveRelease(input);
  const annotations = [...releaseWarnings(input), ...shortageWarnings(shortages)];

  // Zadanie anulowane w logistyce – potwierdzenie gotowości nie pomaga
  if (subsystemTaskStatus === 'CANCELLED') {
    return { ready: false, stage: 'BLOCKED', noLogistics: false, missing: ['Zadanie anulowane w logistyce'], warnings: annotations };
  }

  // Zadanie bez SubsystemTask
  if (subsystemTaskStatus === null) {
    return {
      ready: release !== null,
      stage: release ? 'READY' : 'BLOCKED',
      noLogistics: true,
      missing: release ? [] : ['Zadanie bez logistyki – wymaga potwierdzenia gotowości przez kierownika'],
      warnings: [...annotations, ...auxiliaryWarnings(auxiliaryTasks)]
    };
  }

  // Zadanie z logistyką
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

  if (st === 'DEPLOYED' || st === 'VERIFIED') {
    warnings.push('Logistyka oznacza zadanie jako już zamontowane');
  }

  warnings.push(...annotations, ...auxiliaryWarnings(auxiliaryTasks));

  const ready = isLogisticsReady(st, requiresPrefabrication) || release !== null;

  return { ready, stage, noLogistics: false, missing, warnings };
}
