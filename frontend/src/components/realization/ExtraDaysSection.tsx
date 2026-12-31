// src/components/realization/ExtraDaysSection.tsx
// Dodatkowe dni pracy zlecenia (sobota, niedziela, święto) w zakładce „Harmonogram”

import React, { useEffect, useId, useState } from 'react';
import { apiErrorMessage, realizationService } from '../../services/realization.service';
import type { ExtraDayCandidate, ExtraWorkDayInput, ExtraWorkDayView } from '../../types/realization.types';
import { isAfterDeadline, isFreeDay } from './extraDayRules';
import { formatPlainDay, formatWarsawDateTime, warsawDayKey } from './scheduleTime';
import './Realization.css';

/** Jak MIN_REASON_LENGTH w backendzie. */
const MIN_REASON_LENGTH = 10;

export interface ExtraDaysSectionProps {
  orderId: number;
  canPlan: boolean;
  /** Dodawanie tylko dla zleceń zaplanowanych lub w realizacji. */
  canAdd: boolean;
  /** Po dodaniu lub wycofaniu (zmieniają się dni bez pracowników we wpisach). */
  onChanged(): void;
}

const todayKey = (): string => warsawDayKey(new Date().toISOString());

const candidateLabel = (candidate: ExtraDayCandidate): string => {
  const name = [candidate.firstName, candidate.lastName].filter(Boolean).join(' ') || 'Osoba bez nazwiska';
  return `${name} – ${candidate.brigadeName}`;
};

/** Komunikat o brakującym albo za krótkim opisie po terminie; null, gdy opis wystarcza. */
const reasonProblem = (date: string, reason: string): string | null =>
  isAfterDeadline(date) && reason.trim().length < MIN_REASON_LENGTH
    ? `Po terminie wymagany jest opis (co najmniej ${MIN_REASON_LENGTH} znaków).`
    : null;

const ReasonField: React.FC<{ id: string; date: string; value: string; onChange(value: string): void }> = ({
  id,
  date,
  value,
  onChange,
}) => (
  <div className="realization-field">
    <label htmlFor={id}>{`Opis (${date && isAfterDeadline(date) ? 'wymagany' : 'zalecany'})`}</label>
    <textarea id={id} value={value} onChange={event => onChange(event.target.value)} />
  </div>
);

interface DialogProps {
  busy: boolean;
  error: string | null;
  onCancel(): void;
}

const AddDialog: React.FC<DialogProps & { orderId: number; onSave(input: ExtraWorkDayInput): void }> = ({
  orderId,
  busy,
  error,
  onSave,
  onCancel,
}) => {
  const [candidates, setCandidates] = useState<ExtraDayCandidate[] | null>(null);
  const [candidatesError, setCandidatesError] = useState<string | null>(null);
  const [memberId, setMemberId] = useState('');
  const [date, setDate] = useState('');
  const [reason, setReason] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const titleId = useId();

  useEffect(() => {
    let cancelled = false;
    realizationService
      .listExtraDayCandidates(orderId)
      .then(data => {
        if (!cancelled) setCandidates(data);
      })
      .catch((failure: unknown) => {
        if (!cancelled) setCandidatesError(apiErrorMessage(failure));
      });
    return () => {
      cancelled = true;
    };
  }, [orderId]);

  const validate = (): string | null => {
    if (!memberId) return 'Wybierz osobę.';
    if (!date) return 'Podaj datę.';
    if (!isFreeDay(date)) return 'Dodatkowy dzień można dodać tylko na sobotę, niedzielę lub święto.';
    if (date < todayKey()) return 'Nie można dodać dnia z przeszłości.';
    return reasonProblem(date, reason);
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const problem = validate();
    setValidationError(problem);
    if (problem) return;
    onSave({ brigadeMemberId: Number(memberId), date, reason: reason.trim() || undefined });
  };

  const shownError = validationError ?? candidatesError ?? error;

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <div className="realization-dialog">
        <h2 id={titleId}>Dodaj dzień pracy</h2>
        <form className="realization-form" onSubmit={handleSubmit} noValidate>
          <div className="realization-field">
            <label htmlFor={`${titleId}-member`}>Osoba</label>
            <select id={`${titleId}-member`} value={memberId} onChange={event => setMemberId(event.target.value)}>
              <option value="">{candidates === null && !candidatesError ? 'Wczytywanie…' : 'Wybierz osobę'}</option>
              {candidates?.map(candidate => (
                <option key={candidate.brigadeMemberId} value={candidate.brigadeMemberId}>
                  {candidateLabel(candidate)}
                </option>
              ))}
            </select>
          </div>
          <div className="realization-field">
            <label htmlFor={`${titleId}-date`}>Data (sobota, niedziela lub święto)</label>
            <input
              id={`${titleId}-date`}
              type="date"
              min={todayKey()}
              value={date}
              onChange={event => setDate(event.target.value)}
            />
          </div>
          <ReasonField id={`${titleId}-reason`} date={date} value={reason} onChange={setReason} />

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

const RemoveDialog: React.FC<DialogProps & { day: ExtraWorkDayView; onConfirm(reason?: string): void }> = ({
  day,
  busy,
  error,
  onConfirm,
  onCancel,
}) => {
  const [reason, setReason] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const titleId = useId();

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const problem = reasonProblem(day.date, reason);
    setValidationError(problem);
    if (!problem) onConfirm(reason.trim() || undefined);
  };

  const shownError = validationError ?? error;

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <div className="realization-dialog">
        <h2 id={titleId}>Wycofać dodatkowy dzień?</h2>
        <p className="realization-card-meta">{`${day.memberName ?? 'Osoba bez nazwiska'}, ${formatPlainDay(day.date)}`}</p>
        <form className="realization-form" onSubmit={handleSubmit} noValidate>
          <ReasonField id={`${titleId}-reason`} date={day.date} value={reason} onChange={setReason} />
          {shownError && <div className="realization-error" role="alert">{shownError}</div>}
          <div className="realization-form-actions">
            <button type="button" className="realization-btn" onClick={onCancel} disabled={busy}>
              Anuluj
            </button>
            <button type="submit" className="realization-btn realization-btn--primary" disabled={busy}>
              {busy ? 'Zapisywanie…' : 'Wycofaj dzień'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export const ExtraDaysSection: React.FC<ExtraDaysSectionProps> = ({ orderId, canPlan, canAdd, onChanged }) => {
  const [days, setDays] = useState<ExtraWorkDayView[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [adding, setAdding] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<ExtraWorkDayView | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    realizationService
      .listExtraDays(orderId)
      .then(data => {
        if (cancelled) return;
        setDays(data);
        setLoadError(null);
      })
      .catch((error: unknown) => {
        if (!cancelled) setLoadError(apiErrorMessage(error));
      });
    return () => {
      cancelled = true;
    };
  }, [orderId, reloadToken]);

  const closeDialogs = () => {
    setAdding(false);
    setRemoveTarget(null);
    setDialogError(null);
  };

  const submit = (request: Promise<unknown>, message: string) => {
    setBusy(true);
    setDialogError(null);
    request
      .then(() => {
        closeDialogs();
        setNotice(message);
        setReloadToken(token => token + 1);
        onChanged();
      })
      .catch((error: unknown) => setDialogError(apiErrorMessage(error)))
      .finally(() => setBusy(false));
  };

  const renderList = () => {
    if (loadError !== null) return <p className="realization-error" role="alert">{loadError}</p>;
    if (days === null) return <p>Wczytywanie dodatkowych dni…</p>;
    if (days.length === 0) return <p>Brak dodatkowych dni.</p>;
    return (
      <div className="realization-list">
        {days.map(day => (
          <article
            key={day.id}
            className={`realization-card realization-schedule-entry${day.removedAt ? ' realization-schedule-entry--muted' : ''}`}
            aria-label={`Dodatkowy dzień ${day.memberName}, ${formatPlainDay(day.date)}`}
          >
            <div className="realization-card-header">
              <span className="realization-card-title">{day.memberName ?? 'Osoba bez nazwiska'}</span>
              <span className="realization-card-number">{formatPlainDay(day.date)}</span>
            </div>
            <p className="realization-card-meta">{day.brigadeName}</p>
            <p className="realization-card-meta">
              {`Dodano: ${formatWarsawDateTime(day.createdAt)}, ${day.createdByName ?? '—'}`}
            </p>
            {day.reason && <p className="realization-card-meta">{`Opis: ${day.reason}`}</p>}
            {day.late && <span className="realization-tag">Dodano po terminie</span>}
            {day.removedAt && (
              <>
                <p className="realization-card-meta">
                  {`Wycofano: ${formatWarsawDateTime(day.removedAt)}, ${day.removedByName ?? '—'}`}
                </p>
                {day.removalReason && <p className="realization-card-meta">{`Opis wycofania: ${day.removalReason}`}</p>}
                {day.removalLate && <span className="realization-tag">Wycofano po terminie</span>}
              </>
            )}
            {canPlan && !day.removedAt && (
              <div className="realization-action-row">
                <button
                  type="button"
                  className="realization-btn"
                  disabled={busy}
                  onClick={() => {
                    setNotice(null);
                    setDialogError(null);
                    setRemoveTarget(day);
                  }}
                >
                  Wycofaj
                </button>
              </div>
            )}
          </article>
        ))}
      </div>
    );
  };

  return (
    <section className="realization-schedule-day" aria-label="Dodatkowe dni pracy">
      <h3 className="realization-section-heading">Dodatkowe dni pracy</h3>
      {canAdd && (
        <div className="realization-toolbar">
          <button
            type="button"
            className="realization-btn"
            disabled={busy}
            onClick={() => {
              setNotice(null);
              setDialogError(null);
              setAdding(true);
            }}
          >
            Dodaj dzień
          </button>
        </div>
      )}
      {notice && <p className="realization-card-meta" role="status">{notice}</p>}
      {renderList()}

      {adding && (
        <AddDialog
          orderId={orderId}
          busy={busy}
          error={dialogError}
          onCancel={closeDialogs}
          onSave={input => submit(realizationService.addExtraDay(orderId, input), 'Dodano dzień pracy.')}
        />
      )}
      {removeTarget && (
        <RemoveDialog
          day={removeTarget}
          busy={busy}
          error={dialogError}
          onCancel={closeDialogs}
          onConfirm={reason =>
            submit(realizationService.removeExtraDay(removeTarget.id, reason), 'Wycofano dzień pracy.')
          }
        />
      )}
    </section>
  );
};
