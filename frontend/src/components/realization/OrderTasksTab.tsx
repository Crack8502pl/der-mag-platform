import React from 'react';
import {
  ORDER_TASK_STATUS_LABELS,
  type OrderDetail,
  type OrderTaskView,
  type RealizationStage,
  type ShortageView,
} from '../../types/realization.types';
import './Realization.css';

export interface OrderTasksTabProps {
  detail: OrderDetail;
  /** Wywoływane po zmianie danych zlecenia (używane przez akcje z kolejnych zadań). */
  onChanged(): void;
}

const clampPercent = (value: number): number => Math.min(100, Math.max(0, value));

/** Klasa koloru znaczka etapu; kolory wyłącznie z motywu (zmienne CSS). */
const STAGE_CLASS: Record<RealizationStage, string> = {
  COMPLETION: 'realization-stage--neutral',
  PREFABRICATION: 'realization-stage--neutral',
  READY: 'realization-stage--ready',
  IN_PROGRESS: 'realization-stage--active',
  DONE: 'realization-stage--done',
  BLOCKED: 'realization-stage--blocked',
};

const shortageStatus = (shortage: ShortageView): string => {
  if (shortage.substitute) return `zamiennik: ${shortage.substitute}`;
  if (shortage.supplemented) return 'uzupełniono';
  if (shortage.accepted) return 'do uzupełnienia na obiekcie';
  return 'oczekuje na akceptację';
};

const ShortageList: React.FC<{ shortages: ShortageView[] }> = ({ shortages }) => (
  <div className="realization-task-section">
    <h4 className="realization-task-heading">Braki materiałowe</h4>
    <ul className="realization-task-list">
      {shortages.map(shortage => (
        <li key={shortage.completionItemId}>
          {shortage.materialName} – {shortageStatus(shortage)}
        </li>
      ))}
    </ul>
  </div>
);

const TaskCard: React.FC<{ task: OrderTaskView }> = ({ task }) => {
  const progress = clampPercent(task.progressPercent);

  return (
    <article className="realization-card realization-task-card" aria-label={`Zadanie ${task.taskNumber}`}>
      <div className="realization-card-header">
        <span className="realization-card-number">{task.taskNumber}</span>
        <span className={`realization-stage ${STAGE_CLASS[task.stage]}`}>{task.stageLabel}</span>
      </div>
      <h3 className="realization-card-title">{task.title}</h3>
      <p className="realization-card-meta">Lokalizacja: {task.location || '—'}</p>
      <p className="realization-card-meta">Status: {ORDER_TASK_STATUS_LABELS[task.status]}</p>
      {task.noLogistics && <span className="realization-tag">bez logistyki</span>}

      {task.missing.length > 0 && (
        <div className="realization-task-section">
          <h4 className="realization-task-heading">Czego brakuje</h4>
          <ul className="realization-task-list realization-missing">
            {task.missing.map(item => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      )}

      {task.warnings.length > 0 && (
        <div className="realization-task-section">
          <h4 className="realization-task-heading">Ostrzeżenia</h4>
          <ul className="realization-task-list">
            {task.warnings.map(item => (
              <li key={item} className="realization-warning">{item}</li>
            ))}
          </ul>
        </div>
      )}

      {task.shortages.length > 0 && <ShortageList shortages={task.shortages} />}

      {task.syncError && (
        <p className="realization-error" role="alert">
          Błąd aktualizacji statusów logistyki: {task.syncError}
        </p>
      )}

      <div className="realization-progress-row">
        <span>Postęp</span>
        <span>{`${progress}%`}</span>
      </div>
      <div
        className="realization-progress"
        role="progressbar"
        aria-label={`Postęp zadania ${task.taskNumber}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={progress}
      >
        <div className="realization-progress-bar" style={{ width: `${progress}%` }} />
      </div>
      {task.noActivities && <p className="realization-card-meta">Brak listy czynności</p>}
    </article>
  );
};

export const OrderTasksTab: React.FC<OrderTasksTabProps> = ({ detail }) => {
  if (detail.tasks.length === 0) {
    return <p>Brak zadań w zleceniu.</p>;
  }

  return (
    <div className="realization-list">
      {detail.tasks.map(task => (
        <TaskCard key={task.orderTaskId} task={task} />
      ))}
    </div>
  );
};
