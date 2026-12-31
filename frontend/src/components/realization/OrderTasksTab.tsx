import React, { useState } from 'react';
import { usePermissions } from '../../hooks/usePermissions';
import {
  apiErrorMessage,
  apiErrorProblems,
  realizationService,
  type ShortageAcceptanceInput,
  type TaskProblem,
} from '../../services/realization.service';
import {
  ORDER_TASK_STATUS_LABELS,
  type CandidateTaskView,
  type OrderDetail,
  type OrderTaskView,
  type RealizationStage,
  type ShortageView,
} from '../../types/realization.types';
import { AddTasksDialog } from './AddTasksDialog';
import { ReasonDialog } from './ReasonDialog';
import './Realization.css';

export interface OrderTasksTabProps {
  detail: OrderDetail;
  /** Wywoływane po zmianie danych zlecenia (dodanie, usunięcie, akceptacja, uzupełnienia). */
  onChanged(): void;
}

interface ActionMessage {
  tone: 'error' | 'info';
  text: string;
  problems: TaskProblem[];
}

interface DialogError {
  text: string;
  problems: TaskProblem[];
}

type DialogState =
  | { kind: 'add' }
  | { kind: 'release' }
  | { kind: 'remove'; task: OrderTaskView }
  | null;

interface ShortageChoice {
  taskIds: number[];
  substitute: string;
}

const EMPTY_CHOICE: ShortageChoice = { taskIds: [], substitute: '' };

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

const errorOf = (error: unknown): DialogError => ({
  text: apiErrorMessage(error),
  problems: apiErrorProblems(error),
});

const ProblemList: React.FC<{ problems: TaskProblem[] }> = ({ problems }) => {
  if (problems.length === 0) return null;
  return (
    <ul className="realization-task-list realization-missing">
      {problems.map((item, index) => (
        <li key={`${item.taskNumber ?? 'zadanie'}-${index}`}>
          {`${item.taskNumber ?? 'Zadanie'}: ${item.problem}`}
        </li>
      ))}
    </ul>
  );
};

interface ShortageListProps {
  shortages: ShortageView[];
  busy: boolean;
  onSupplement(completionItemId: number): void;
}

const ShortageList: React.FC<ShortageListProps> = ({ shortages, busy, onSupplement }) => (
  <div className="realization-task-section">
    <h4 className="realization-task-heading">Braki materiałowe</h4>
    <ul className="realization-task-list">
      {shortages.map(shortage => (
        <li key={shortage.completionItemId}>
          {shortage.materialName} – {shortageStatus(shortage)}
          {shortage.canSupplement && (
            <button
              type="button"
              className="realization-btn"
              disabled={busy}
              onClick={() => onSupplement(shortage.completionItemId)}
            >
              Potwierdź uzupełnienie
            </button>
          )}
        </li>
      ))}
    </ul>
  </div>
);

interface TaskCardProps {
  task: OrderTaskView;
  canPlan: boolean;
  busy: boolean;
  checked: boolean;
  message?: ActionMessage;
  onToggle(orderTaskId: number): void;
  onRemove(task: OrderTaskView): void;
  onSync(orderTaskId: number): void;
  onSupplement(orderTaskId: number, completionItemId: number): void;
}

const TaskCard: React.FC<TaskCardProps> = ({
  task,
  canPlan,
  busy,
  checked,
  message,
  onToggle,
  onRemove,
  onSync,
  onSupplement,
}) => {
  const progress = clampPercent(task.progressPercent);
  const canRemove = canPlan && task.status === 'PLANNED';
  const canSync = canPlan && (task.status === 'PLANNED' || task.status === 'IN_PROGRESS');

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

      {task.canRelease && (
        <label className="realization-task-option">
          <input
            type="checkbox"
            checked={checked}
            onChange={() => onToggle(task.orderTaskId)}
            aria-label={`Zaznacz zadanie ${task.taskNumber} do akceptacji`}
          />
          <span>Do akceptacji</span>
        </label>
      )}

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

      {task.shortages.length > 0 && (
        <ShortageList
          shortages={task.shortages}
          busy={busy}
          onSupplement={completionItemId => onSupplement(task.orderTaskId, completionItemId)}
        />
      )}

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

      {message && (
        <div
          className={message.tone === 'error' ? 'realization-error' : 'realization-card-meta'}
          role={message.tone === 'error' ? 'alert' : 'status'}
        >
          {message.text}
          <ProblemList problems={message.problems} />
        </div>
      )}

      {(canRemove || canSync) && (
        <div className="realization-action-row">
          {canSync && (
            <button type="button" className="realization-btn" disabled={busy} onClick={() => onSync(task.orderTaskId)}>
              Uzupełnij czynności
            </button>
          )}
          {canRemove && (
            <button type="button" className="realization-btn" disabled={busy} onClick={() => onRemove(task)}>
              Usuń ze zlecenia
            </button>
          )}
        </div>
      )}
    </article>
  );
};

export const OrderTasksTab: React.FC<OrderTasksTabProps> = ({ detail, onChanged }) => {
  const { hasPermission } = usePermissions();
  const canPlan = hasPermission('realization', 'plan');
  const { tasks } = detail;

  const [selected, setSelected] = useState<number[]>([]);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [dialogError, setDialogError] = useState<DialogError | null>(null);
  const [choices, setChoices] = useState<Record<number, ShortageChoice>>({});
  const [messages, setMessages] = useState<Record<number, ActionMessage>>({});
  const [busy, setBusy] = useState(false);

  // Niezaakceptowane braki zaznaczonych zadań, bez powtórzeń (klucz completionItemId)
  const openShortages = new Map<number, ShortageView>();
  for (const task of tasks) {
    if (!selected.includes(task.orderTaskId)) continue;
    for (const shortage of task.shortages) {
      if (!shortage.accepted && !openShortages.has(shortage.completionItemId)) {
        openShortages.set(shortage.completionItemId, shortage);
      }
    }
  }
  const choiceFor = (completionItemId: number): ShortageChoice => choices[completionItemId] ?? EMPTY_CHOICE;
  const releaseReady = [...openShortages.keys()].every(id => choiceFor(id).taskIds.length > 0);

  const runAction = async (action: () => Promise<void>, onError: (error: unknown) => void) => {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      onError(error);
    } finally {
      setBusy(false);
    }
  };

  const toggleSelected = (orderTaskId: number) => {
    setSelected(current =>
      current.includes(orderTaskId) ? current.filter(id => id !== orderTaskId) : [...current, orderTaskId],
    );
  };

  const openRelease = () => {
    setChoices({});
    setDialogError(null);
    setDialog({ kind: 'release' });
  };

  const updateChoice = (completionItemId: number, patch: Partial<ShortageChoice>) => {
    setChoices(current => ({
      ...current,
      [completionItemId]: { ...choiceFor(completionItemId), ...patch },
    }));
  };

  const toggleCandidate = (completionItemId: number, candidate: CandidateTaskView) => {
    const current = choiceFor(completionItemId).taskIds;
    const taskIds = current.includes(candidate.taskId)
      ? current.filter(id => id !== candidate.taskId)
      : [...current, candidate.taskId];
    updateChoice(completionItemId, { taskIds });
  };

  const handleRelease = (reason: string) => {
    const shortages: ShortageAcceptanceInput[] = [...openShortages.keys()].map(completionItemId => {
      const choice = choiceFor(completionItemId);
      const substitute = choice.substitute.trim();
      return { completionItemId, taskIds: choice.taskIds, substitute: substitute === '' ? null : substitute };
    });
    void runAction(
      async () => {
        await realizationService.releaseTasks(selected, reason, shortages);
        setSelected([]);
        setDialog(null);
        onChanged();
      },
      error => setDialogError(errorOf(error)),
    );
  };

  const handleRemove = (reason: string) => {
    if (dialog?.kind !== 'remove') return;
    const { task } = dialog;
    void runAction(
      async () => {
        await realizationService.removeOrderTask(task.orderTaskId, reason);
        setDialog(null);
        onChanged();
      },
      error => setDialogError(errorOf(error)),
    );
  };

  const handleSync = (orderTaskId: number) => {
    void runAction(
      async () => {
        const { added } = await realizationService.syncActivities(orderTaskId);
        setMessages(current => ({
          ...current,
          [orderTaskId]: { tone: 'info', text: `Dodano ${added} czynności`, problems: [] },
        }));
        onChanged();
      },
      error => setMessages(current => ({ ...current, [orderTaskId]: { tone: 'error', ...errorOf(error) } })),
    );
  };

  const handleSupplement = (orderTaskId: number, completionItemId: number) => {
    void runAction(
      async () => {
        await realizationService.confirmSupplement(orderTaskId, completionItemId);
        onChanged();
      },
      error => setMessages(current => ({ ...current, [orderTaskId]: { tone: 'error', ...errorOf(error) } })),
    );
  };

  const renderDialogs = () => {
    if (dialog?.kind === 'add') {
      return (
        <AddTasksDialog
          orderId={detail.order.id}
          contractId={detail.order.contractId}
          onClose={() => setDialog(null)}
          onAdded={() => {
            setDialog(null);
            setSelected([]);
            onChanged();
          }}
        />
      );
    }

    if (dialog?.kind === 'remove') {
      return (
        <ReasonDialog
          title="Usunąć zadanie ze zlecenia?"
          confirmLabel="Usuń ze zlecenia"
          description={`Zadanie ${dialog.task.taskNumber} wróci do listy zadań kontraktu, które można dodać do zlecenia.`}
          busy={busy}
          error={dialogError && (
            <>
              {dialogError.text}
              <ProblemList problems={dialogError.problems} />
            </>
          )}
          onConfirm={handleRemove}
          onCancel={() => setDialog(null)}
        />
      );
    }

    if (dialog?.kind === 'release') {
      return (
        <ReasonDialog
          title="Akceptacja braków i startu prac"
          confirmLabel={`Akceptuj (${selected.length})`}
          description="Akceptujesz start mimo braków. Braki bez zamiennika trzeba uzupełnić na obiekcie. Powód trafi do historii."
          confirmDisabled={!releaseReady}
          busy={busy}
          error={dialogError && (
            <>
              {dialogError.text}
              <ProblemList problems={dialogError.problems} />
            </>
          )}
          onConfirm={handleRelease}
          onCancel={() => setDialog(null)}
        >
          {[...openShortages.values()].map(shortage => {
            const choice = choiceFor(shortage.completionItemId);
            return (
              <fieldset key={shortage.completionItemId} className="realization-task-section">
                <legend className="realization-task-heading">{shortage.materialName}</legend>
                <p className="realization-card-meta">Których zadań dotyczy?</p>
                {shortage.candidateTasks.length === 0 && (
                  <p className="realization-card-meta">Brak zadań podsystemu do wskazania.</p>
                )}
                {shortage.candidateTasks.map(candidate => (
                  <label key={candidate.taskId} className="realization-task-option">
                    <input
                      type="checkbox"
                      checked={choice.taskIds.includes(candidate.taskId)}
                      onChange={() => toggleCandidate(shortage.completionItemId, candidate)}
                    />
                    <span>{candidate.taskNumber}</span>
                  </label>
                ))}
                <div className="realization-field">
                  <label htmlFor={`realization-substitute-${shortage.completionItemId}`}>Zamiennik (opcjonalnie)</label>
                  <input
                    id={`realization-substitute-${shortage.completionItemId}`}
                    type="text"
                    maxLength={500}
                    value={choice.substitute}
                    onChange={event => updateChoice(shortage.completionItemId, { substitute: event.target.value })}
                  />
                </div>
              </fieldset>
            );
          })}
        </ReasonDialog>
      );
    }

    return null;
  };

  return (
    <>
      {(canPlan || selected.length > 0) && (
        <div className="realization-toolbar">
          {canPlan && (
            <button
              type="button"
              className="realization-btn realization-btn--primary"
              disabled={busy}
              onClick={() => setDialog({ kind: 'add' })}
            >
              Dodaj zadania
            </button>
          )}
          {selected.length > 0 && (
            <button type="button" className="realization-btn realization-btn--primary" disabled={busy} onClick={openRelease}>
              {`Akceptuj (${selected.length})`}
            </button>
          )}
        </div>
      )}

      {tasks.length === 0 ? (
        <p>Brak zadań w zleceniu.</p>
      ) : (
        <div className="realization-list">
          {tasks.map(task => (
            <TaskCard
              key={task.orderTaskId}
              task={task}
              canPlan={canPlan}
              busy={busy}
              checked={selected.includes(task.orderTaskId)}
              message={messages[task.orderTaskId]}
              onToggle={toggleSelected}
              onRemove={target => {
                setDialogError(null);
                setDialog({ kind: 'remove', task: target });
              }}
              onSync={handleSync}
              onSupplement={handleSupplement}
            />
          ))}
        </div>
      )}

      {renderDialogs()}
    </>
  );
};
