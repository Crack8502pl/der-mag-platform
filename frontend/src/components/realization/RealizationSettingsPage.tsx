// src/components/realization/RealizationSettingsPage.tsx
// Ekran „Ustawienia realizacji”: typy systemów (R-20) i czynności dla typu zadania (R-21)

import React, { useEffect, useId, useState } from 'react';
import { BackButton } from '../common/BackButton';
import { usePermissions } from '../../hooks/usePermissions';
import { apiErrorMessage, realizationService } from '../../services/realization.service';
import type { CoverageRow, TypeSettingInput, TypeSettingView } from '../../types/realization.types';
import { ActivityTemplatesEditor } from './ActivityTemplatesEditor';
import './Realization.css';
import '../modules/ModulePage.css';

const GPS_TOLERANCE_MIN = 10;
const GPS_TOLERANCE_MAX = 100000;
const GPS_TOLERANCE_ERROR = 'Podaj odległość od 10 do 100 000 m';

interface TypeDraft {
  requiresPrefabrication: boolean;
  linearObject: boolean;
  gpsToleranceText: string;
  excluded: boolean;
}

const draftOf = (type: TypeSettingView): TypeDraft => ({
  requiresPrefabrication: type.requiresPrefabrication,
  linearObject: type.linearObject,
  gpsToleranceText: type.gpsToleranceM === null ? '' : String(type.gpsToleranceM),
  excluded: type.excluded,
});

/** Zamienia szkic na dane zapisu; dla obiektu liniowego odległość wysyłana jest jako null. */
const buildTypeInput = (draft: TypeDraft): { input: TypeSettingInput } | { error: string } => {
  if (draft.linearObject) {
    return {
      input: {
        requiresPrefabrication: draft.requiresPrefabrication,
        linearObject: true,
        gpsToleranceM: null,
        excluded: draft.excluded,
      },
    };
  }

  const trimmed = draft.gpsToleranceText.trim();
  const value = Number(trimmed);
  if (!/^\d+$/.test(trimmed) || value < GPS_TOLERANCE_MIN || value > GPS_TOLERANCE_MAX) {
    return { error: GPS_TOLERANCE_ERROR };
  }
  return {
    input: {
      requiresPrefabrication: draft.requiresPrefabrication,
      linearObject: false,
      gpsToleranceM: value,
      excluded: draft.excluded,
    },
  };
};

interface TypeCardProps {
  type: TypeSettingView;
  canSettings: boolean;
  onSaved(view: TypeSettingView): void;
}

const TypeCard: React.FC<TypeCardProps> = ({ type, canSettings, onSaved }) => {
  const idBase = useId();
  const [draft, setDraft] = useState<TypeDraft>(() => draftOf(type));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'error' | 'info'; text: string } | null>(null);

  // Po zapisaniu rodzic przekazuje nowy widok typu; szkic wraca do wartości z serwera
  useEffect(() => {
    setDraft(draftOf(type));
  }, [type]);

  const update = (patch: Partial<TypeDraft>) => setDraft(current => ({ ...current, ...patch }));
  const disabled = !canSettings || busy;

  const save = async () => {
    const result = buildTypeInput(draft);
    if ('error' in result) {
      setMessage({ tone: 'error', text: result.error });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const updated = await realizationService.updateTypeSetting(type.systemType, result.input);
      onSaved(updated);
      setMessage({ tone: 'info', text: 'Zapisano ustawienia.' });
    } catch (error) {
      setMessage({ tone: 'error', text: apiErrorMessage(error) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="realization-card realization-settings-card" aria-label={`Typ ${type.name}`}>
      <h3 className="realization-card-title">{type.name}</h3>

      <label className="realization-task-option">
        <input
          type="checkbox"
          checked={draft.requiresPrefabrication}
          disabled={disabled}
          onChange={event => update({ requiresPrefabrication: event.target.checked })}
        />
        <span>Wymaga prefabrykacji</span>
      </label>

      <label className="realization-task-option">
        <input
          type="checkbox"
          checked={draft.linearObject}
          disabled={disabled}
          onChange={event => update({ linearObject: event.target.checked })}
        />
        <span>Obiekt liniowy (bez progu odległości)</span>
      </label>

      {!draft.linearObject && (
        <div className="realization-field">
          <label htmlFor={`${idBase}-gps`}>Dopuszczalna odległość zdjęcia od zadania (m)</label>
          <input
            id={`${idBase}-gps`}
            type="text"
            inputMode="numeric"
            disabled={disabled}
            value={draft.gpsToleranceText}
            onChange={event => update({ gpsToleranceText: event.target.value })}
          />
        </div>
      )}

      <label className="realization-task-option">
        <input
          type="checkbox"
          checked={draft.excluded}
          disabled={disabled}
          onChange={event => update({ excluded: event.target.checked })}
        />
        <span>Wyłączony z realizacji</span>
      </label>

      {message && (
        <p className={message.tone === 'error' ? 'realization-error' : 'realization-card-meta'} role={message.tone === 'error' ? 'alert' : 'status'}>
          {message.text}
        </p>
      )}

      {canSettings && (
        <div className="realization-action-row">
          <button type="button" className="realization-btn realization-btn--primary" disabled={busy} onClick={() => void save()}>
            Zapisz
          </button>
        </div>
      )}
    </article>
  );
};

export const RealizationSettingsPage: React.FC = () => {
  const { hasPermission } = usePermissions();
  const canSettings = hasPermission('realization', 'settings');

  const [types, setTypes] = useState<TypeSettingView[] | null>(null);
  const [typesError, setTypesError] = useState<string | null>(null);
  const [coverage, setCoverage] = useState<CoverageRow[] | null>(null);
  const [coverageError, setCoverageError] = useState<string | null>(null);
  const [coverageToken, setCoverageToken] = useState(0);
  const [selectedTaskTypeId, setSelectedTaskTypeId] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    realizationService
      .listTypeSettings()
      .then((data: TypeSettingView[]) => {
        if (cancelled) return;
        setTypes(data);
        setTypesError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setTypesError(apiErrorMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    realizationService
      .getCoverage()
      .then((data: CoverageRow[]) => {
        if (cancelled) return;
        setCoverage(data);
        setCoverageError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setCoverageError(apiErrorMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, [coverageToken]);

  const handleSaved = (updated: TypeSettingView) => {
    setTypes(current => current?.map(type => (type.systemType === updated.systemType ? updated : type)) ?? null);
  };

  const effectiveTaskTypeId = selectedTaskTypeId ?? coverage?.[0]?.taskTypeId ?? null;
  const selectedRow = coverage?.find(row => row.taskTypeId === effectiveTaskTypeId) ?? null;

  const renderTypes = () => {
    if (typesError) return <p className="realization-error" role="alert">{typesError}</p>;
    if (types === null) return <p>Wczytywanie…</p>;
    if (types.length === 0) return <p>Brak typów systemów.</p>;
    return (
      <div className="realization-list">
        {types.map(type => (
          <TypeCard key={type.systemType} type={type} canSettings={canSettings} onSaved={handleSaved} />
        ))}
      </div>
    );
  };

  const renderTemplates = () => {
    if (coverageError) return <p className="realization-error" role="alert">{coverageError}</p>;
    if (coverage === null) return <p>Wczytywanie…</p>;
    if (coverage.length === 0 || effectiveTaskTypeId === null) return <p>Brak typów zadań.</p>;
    return (
      <>
        <div className="realization-field">
          <label htmlFor="realization-settings-task-type">Typ zadania</label>
          <select
            id="realization-settings-task-type"
            value={effectiveTaskTypeId}
            onChange={event => setSelectedTaskTypeId(Number(event.target.value))}
          >
            {coverage.map(row => (
              <option key={row.taskTypeId} value={row.taskTypeId}>
                {row.name}
              </option>
            ))}
          </select>
        </div>
        {selectedRow && selectedRow.activeTemplates === 0 && (
          <span className="realization-stage realization-stage--blocked">brak czynności</span>
        )}
        <ActivityTemplatesEditor
          key={effectiveTaskTypeId}
          taskTypeId={effectiveTaskTypeId}
          canSettings={canSettings}
          onChanged={() => setCoverageToken(token => token + 1)}
        />
      </>
    );
  };

  return (
    <div className="module-page">
      <BackButton to="/realization" />

      <div className="page-header">
        <div>
          <h1>Ustawienia realizacji</h1>
          <p className="page-subtitle">Typy systemów i czynności, które pojawiają się w nowych zadaniach.</p>
        </div>
      </div>

      <div className="module-content card">
        {!canSettings && (
          <p className="realization-card-meta">
            Brak uprawnienia „Ustawienia” – ekran służy tylko do podglądu.
          </p>
        )}

        <section className="realization-settings-section" aria-labelledby="realization-types-heading">
          <h2 id="realization-types-heading" className="realization-section-heading">Typy systemów</h2>
          {renderTypes()}
        </section>

        <section className="realization-settings-section" aria-labelledby="realization-templates-heading">
          <h2 id="realization-templates-heading" className="realization-section-heading">Czynności dla typu zadania</h2>
          {renderTemplates()}
        </section>
      </div>
    </div>
  );
};
