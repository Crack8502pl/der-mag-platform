// src/components/realization/ScheduleTab.tsx
// Zakładka „Harmonogram” zlecenia: prace brygad pogrupowane po dniach (czas polski)

import React, { useEffect, useState } from 'react';
import { usePermissions } from '../../hooks/usePermissions';
import { apiErrorMessage, realizationService } from '../../services/realization.service';
import type {
  OrderStatus,
  OrderTaskView,
  ScheduleBrigadeOption,
  ScheduleEntryInput,
  ScheduleEntryView,
} from '../../types/realization.types';
import { ExtraDaysSection } from './ExtraDaysSection';
import { ScheduleEntryDialog } from './ScheduleEntryDialog';
import {
  formatPlainDay,
  formatWarsawDateTime,
  formatWarsawDay,
  warsawDayKey,
} from './scheduleTime';
import './Realization.css';

export interface ScheduleTabProps {
  orderId: number;
  orderStatus: OrderStatus;
  tasks: OrderTaskView[];
}

type DialogState = { kind: 'create' } | { kind: 'edit'; entry: ScheduleEntryView } | null;

interface Notice {
  tone: 'info' | 'warning';
  text: string;
}

/** Zmiany harmonogramu są możliwe tylko dla zleceń zaplanowanych lub w realizacji (jak w ScheduleService.ts). */
const EDITABLE_ORDER_STATUSES: OrderStatus[] = ['PLANNED', 'IN_PROGRESS'];

interface DayGroup {
  key: string;
  label: string;
  entries: ScheduleEntryView[];
}

const groupByDay = (entries: ScheduleEntryView[]): DayGroup[] => {
  const groups = new Map<string, DayGroup>();
  for (const entry of entries) {
    const key = warsawDayKey(entry.startsAt);
    const group = groups.get(key) ?? { key, label: formatWarsawDay(entry.startsAt), entries: [] };
    group.entries.push(entry);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => a.key.localeCompare(b.key));
};

interface EntryCardProps {
  entry: ScheduleEntryView;
  canEdit: boolean;
  busy: boolean;
  onEdit(entry: ScheduleEntryView): void;
  onRemove(entry: ScheduleEntryView): void;
}

const EntryCard: React.FC<EntryCardProps> = ({ entry, canEdit, busy, onEdit, onRemove }) => {
  const locked = entry.inactive || entry.archived;
  const hasConflict = entry.conflicts.length > 0;
  const classes = ['realization-card', 'realization-schedule-entry'];
  if (hasConflict) classes.push('realization-schedule-entry--conflict');
  if (entry.inactive) classes.push('realization-schedule-entry--muted');

  return (
    <article className={classes.join(' ')} aria-label={`Wpis ${entry.brigadeCode}, ${entry.orderNumber}`}>
      <div className="realization-card-header">
        <span className="realization-card-number">{`${entry.brigadeName} (${entry.brigadeCode})`}</span>
        <span className="realization-card-number">
          {`${formatWarsawDateTime(entry.startsAt)} – ${formatWarsawDateTime(entry.endsAt)}`}
        </span>
      </div>
      <p className="realization-card-title">
        {entry.orderTaskId !== null && entry.taskNumber ? `Zadanie ${entry.taskNumber}` : 'Całe zlecenie'}
      </p>
      {entry.note && <p className="realization-card-meta">{entry.note}</p>}

      {entry.inactive && <span className="realization-tag">Anulowane</span>}
      {entry.archived && <span className="realization-tag">Archiwum – brygada nieaktywna</span>}
      {hasConflict && (
        <p className="realization-warning" role="status">Brygada ma w tym czasie inne prace</p>
      )}
      {!entry.inactive && !entry.archived && entry.daysWithoutMembers.length > 0 && (
        <p className="realization-warning" role="status">
          {`Nikt z brygady nie pracuje w dniach: ${entry.daysWithoutMembers.map(formatPlainDay).join(', ')}`}
        </p>
      )}

      {canEdit && !locked && (
        <div className="realization-action-row">
          <button type="button" className="realization-btn" disabled={busy} onClick={() => onEdit(entry)}>
            Zmień
          </button>
          <button type="button" className="realization-btn" disabled={busy} onClick={() => onRemove(entry)}>
            Usuń
          </button>
        </div>
      )}
    </article>
  );
};

export const ScheduleTab: React.FC<ScheduleTabProps> = ({ orderId, orderStatus, tasks }) => {
  const { hasPermission } = usePermissions();
  const canPlan = hasPermission('realization', 'plan');
  const canEdit = canPlan && EDITABLE_ORDER_STATUSES.includes(orderStatus);
  const selectableTasks = tasks.filter(task => task.status !== 'REMOVED');

  const [entries, setEntries] = useState<ScheduleEntryView[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [brigades, setBrigades] = useState<ScheduleBrigadeOption[]>([]);
  const [brigadesError, setBrigadesError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [removeTarget, setRemoveTarget] = useState<ScheduleEntryView | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    realizationService
      .listOrderSchedule(orderId)
      .then(data => {
        if (cancelled) return;
        setEntries(data);
        setLoadError(null);
      })
      .catch((error: unknown) => {
        if (!cancelled) setLoadError(apiErrorMessage(error));
      });
    return () => {
      cancelled = true;
    };
  }, [orderId, reloadToken]);

  useEffect(() => {
    if (!canEdit) return;
    let cancelled = false;
    realizationService
      .listScheduleBrigades()
      .then(data => {
        if (!cancelled) setBrigades(data);
      })
      .catch((error: unknown) => {
        if (!cancelled) setBrigadesError(apiErrorMessage(error));
      });
    return () => {
      cancelled = true;
    };
  }, [canEdit]);

  const openCreate = () => {
    setDialogError(null);
    setNotice(null);
    setDialog({ kind: 'create' });
  };

  const openEdit = (entry: ScheduleEntryView) => {
    setDialogError(null);
    setNotice(null);
    setDialog({ kind: 'edit', entry });
  };

  const handleSave = (input: ScheduleEntryInput) => {
    if (dialog === null) return;
    setBusy(true);
    setDialogError(null);
    const request = dialog.kind === 'edit'
      ? realizationService.updateScheduleEntry(dialog.entry.id, input)
      : realizationService.createScheduleEntry(orderId, input);
    request
      .then(saved => {
        setDialog(null);
        setNotice(saved.conflicts.length > 0
          ? { tone: 'warning', text: 'Wpis zapisano. Brygada ma w tym czasie inne prace – sprawdź ostrzeżenia na liście.' }
          : { tone: 'info', text: 'Wpis zapisano.' });
        setReloadToken(token => token + 1);
      })
      .catch((error: unknown) => setDialogError(apiErrorMessage(error)))
      .finally(() => setBusy(false));
  };

  const handleRemove = () => {
    if (removeTarget === null) return;
    setBusy(true);
    realizationService
      .removeScheduleEntry(removeTarget.id)
      .then(() => {
        setRemoveTarget(null);
        setNotice({ tone: 'info', text: 'Wpis usunięto z harmonogramu.' });
        setReloadToken(token => token + 1);
      })
      .catch((error: unknown) => {
        setRemoveTarget(null);
        setNotice({ tone: 'warning', text: apiErrorMessage(error) });
      })
      .finally(() => setBusy(false));
  };

  if (loadError !== null) {
    return <p className="realization-error" role="alert">{loadError}</p>;
  }
  if (entries === null) {
    return <p>Wczytywanie harmonogramu…</p>;
  }

  const groups = groupByDay(entries);

  return (
    <>
      {!canEdit && (
        <p className="realization-card-meta">
          {canPlan ? 'Zlecenie zakończone lub anulowane – harmonogram jest tylko do odczytu.' : 'Harmonogram jest tylko do odczytu.'}
        </p>
      )}

      {canEdit && (
        <div className="realization-toolbar">
          <button type="button" className="realization-btn realization-btn--primary" disabled={busy} onClick={openCreate}>
            Dodaj wpis
          </button>
        </div>
      )}

      {notice && (
        <p className={notice.tone === 'warning' ? 'realization-warning' : 'realization-card-meta'} role="status">
          {notice.text}
        </p>
      )}

      {groups.length === 0 ? (
        <p>Brak wpisów w harmonogramie.</p>
      ) : (
        groups.map(group => (
          <section key={group.key} className="realization-schedule-day" aria-label={group.label}>
            <h3 className="realization-section-heading">{group.label}</h3>
            <div className="realization-list">
              {group.entries.map(entry => (
                <EntryCard
                  key={entry.id}
                  entry={entry}
                  canEdit={canEdit}
                  busy={busy}
                  onEdit={openEdit}
                  onRemove={target => {
                    setNotice(null);
                    setRemoveTarget(target);
                  }}
                />
              ))}
            </div>
          </section>
        ))
      )}

      <ExtraDaysSection
        orderId={orderId}
        canPlan={canPlan}
        canAdd={canEdit}
        onChanged={() => setReloadToken(token => token + 1)}
      />

      {dialog && (
        <ScheduleEntryDialog
          entry={dialog.kind === 'edit' ? dialog.entry : undefined}
          brigades={brigades}
          tasks={selectableTasks}
          busy={busy}
          error={brigadesError ?? dialogError}
          onSave={handleSave}
          onCancel={() => setDialog(null)}
        />
      )}

      {removeTarget && (
        <div className="modal-overlay" role="dialog" aria-modal="true" aria-labelledby="realization-schedule-remove-title">
          <div className="realization-dialog">
            <h2 id="realization-schedule-remove-title">Usunąć wpis z harmonogramu?</h2>
            <div className="realization-form-actions">
              <button type="button" className="realization-btn" disabled={busy} onClick={() => setRemoveTarget(null)}>
                Anuluj
              </button>
              <button type="button" className="realization-btn realization-btn--primary" disabled={busy} onClick={handleRemove}>
                {busy ? 'Usuwanie…' : 'Usuń'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
