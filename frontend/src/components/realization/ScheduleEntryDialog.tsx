// src/components/realization/ScheduleEntryDialog.tsx
// Okno dodawania i zmiany wpisu harmonogramu brygady

import React, { useId, useState } from 'react';
import type {
  OrderTaskView,
  ScheduleBrigadeOption,
  ScheduleEntryInput,
  ScheduleEntryView,
} from '../../types/realization.types';
import {
  dateToWarsawInput,
  MAX_SCHEDULE_ENTRY_MS,
  warsawInputToDate,
} from './scheduleTime';
import './Realization.css';

export interface ScheduleEntryDialogProps {
  /** Wpis do zmiany; brak oznacza dodawanie nowego wpisu. */
  entry?: ScheduleEntryView;
  brigades: ScheduleBrigadeOption[];
  /** Zadania zlecenia, które można wskazać (bez usuniętych). */
  tasks: OrderTaskView[];
  busy: boolean;
  error: string | null;
  onSave(input: ScheduleEntryInput): void;
  onCancel(): void;
}

interface FormState {
  brigadeId: string;
  /** Pusta wartość oznacza całe zlecenie. */
  orderTaskId: string;
  startsAt: string;
  endsAt: string;
  note: string;
}

const NOTE_MAX_LENGTH = 500;

const initialState = (entry?: ScheduleEntryView): FormState => ({
  brigadeId: entry ? String(entry.brigadeId) : '',
  orderTaskId: entry?.orderTaskId !== null && entry?.orderTaskId !== undefined ? String(entry.orderTaskId) : '',
  startsAt: entry ? dateToWarsawInput(entry.startsAt) : '',
  endsAt: entry ? dateToWarsawInput(entry.endsAt) : '',
  note: entry?.note ?? '',
});

/** Walidacja zgodna z ScheduleService.ts; zwraca komunikat albo null. */
const validate = (form: FormState): { message: string } | { input: ScheduleEntryInput } => {
  const brigadeId = Number(form.brigadeId);
  if (!form.brigadeId || !Number.isInteger(brigadeId) || brigadeId <= 0) {
    return { message: 'Wybierz brygadę.' };
  }
  const startsAt = warsawInputToDate(form.startsAt);
  if (!startsAt) return { message: 'Podaj datę i godzinę rozpoczęcia.' };
  const endsAt = warsawInputToDate(form.endsAt);
  if (!endsAt) return { message: 'Podaj datę i godzinę zakończenia.' };
  if (endsAt.getTime() <= startsAt.getTime()) {
    return { message: 'Koniec musi być późniejszy niż początek.' };
  }
  if (endsAt.getTime() - startsAt.getTime() > MAX_SCHEDULE_ENTRY_MS) {
    return { message: 'Wpis może trwać najwyżej 14 dni.' };
  }
  const note = form.note.trim();
  return {
    input: {
      brigadeId,
      orderTaskId: form.orderTaskId === '' ? null : Number(form.orderTaskId),
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
      note: note === '' ? null : note,
    },
  };
};

export const ScheduleEntryDialog: React.FC<ScheduleEntryDialogProps> = ({
  entry,
  brigades,
  tasks,
  busy,
  error,
  onSave,
  onCancel,
}) => {
  const [form, setForm] = useState<FormState>(() => initialState(entry));
  const [validationError, setValidationError] = useState<string | null>(null);
  const titleId = useId();

  const update = (patch: Partial<FormState>) => setForm(current => ({ ...current, ...patch }));

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const result = validate(form);
    if ('message' in result) {
      setValidationError(result.message);
      return;
    }
    setValidationError(null);
    onSave(result.input);
  };

  const shownError = validationError ?? error;

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <div className="realization-dialog">
        <h2 id={titleId}>{entry ? 'Zmień wpis harmonogramu' : 'Dodaj wpis do harmonogramu'}</h2>

        <form className="realization-form" onSubmit={handleSubmit} noValidate>
          <div className="realization-field">
            <label htmlFor={`${titleId}-brigade`}>Brygada</label>
            <select
              id={`${titleId}-brigade`}
              value={form.brigadeId}
              onChange={event => update({ brigadeId: event.target.value })}
            >
              <option value="">Wybierz brygadę</option>
              {brigades.map(brigade => (
                <option key={brigade.id} value={brigade.id}>
                  {`${brigade.name} (${brigade.code})`}
                </option>
              ))}
            </select>
          </div>

          <div className="realization-field">
            <label htmlFor={`${titleId}-task`}>Zadanie</label>
            <select
              id={`${titleId}-task`}
              value={form.orderTaskId}
              onChange={event => update({ orderTaskId: event.target.value })}
            >
              <option value="">Całe zlecenie</option>
              {tasks.map(task => (
                <option key={task.orderTaskId} value={task.orderTaskId}>
                  {task.taskNumber}
                </option>
              ))}
            </select>
          </div>

          <div className="realization-field">
            <label htmlFor={`${titleId}-start`}>Od (czas polski)</label>
            <input
              id={`${titleId}-start`}
              type="datetime-local"
              value={form.startsAt}
              onChange={event => update({ startsAt: event.target.value })}
            />
          </div>

          <div className="realization-field">
            <label htmlFor={`${titleId}-end`}>Do (czas polski)</label>
            <input
              id={`${titleId}-end`}
              type="datetime-local"
              value={form.endsAt}
              onChange={event => update({ endsAt: event.target.value })}
            />
          </div>

          <div className="realization-field">
            <label htmlFor={`${titleId}-note`}>Notatka (opcjonalnie)</label>
            <textarea
              id={`${titleId}-note`}
              maxLength={NOTE_MAX_LENGTH}
              value={form.note}
              onChange={event => update({ note: event.target.value })}
            />
          </div>

          {shownError && <div className="realization-error" role="alert">{shownError}</div>}

          <div className="realization-form-actions">
            <button type="button" className="realization-btn" onClick={onCancel} disabled={busy}>
              Anuluj
            </button>
            <button type="submit" className="realization-btn realization-btn--primary" disabled={busy}>
              {busy ? 'Zapisywanie…' : 'Zapisz'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
