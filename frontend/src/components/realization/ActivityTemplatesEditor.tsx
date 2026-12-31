// src/components/realization/ActivityTemplatesEditor.tsx
// Lista i edycja szablonów czynności wybranego typu zadania (R-21)

import React, { useEffect, useId, useState } from 'react';
import { apiErrorMessage, realizationService } from '../../services/realization.service';
import type { ActivityTemplateInput, ActivityTemplateView } from '../../types/realization.types';
import './Realization.css';

const NAME_MIN_LENGTH = 3;
const NAME_MAX_LENGTH = 200;
const DESCRIPTION_MAX_LENGTH = 2000;
const MIN_PHOTOS_MAX = 20;

export interface ActivityTemplatesEditorProps {
  taskTypeId: number;
  /** Bez uprawnienia `settings` lista jest tylko do podglądu. */
  canSettings: boolean;
  /** Wywoływane po zmianie szablonów (np. aby odświeżyć pokrycie typów). */
  onChanged(): void;
}

type FormState = { mode: 'create' } | { mode: 'edit'; template: ActivityTemplateView };

interface FormValues {
  name: string;
  description: string;
  requiresPhoto: boolean;
  minPhotos: string;
  isMandatory: boolean;
}

const emptyValues = (): FormValues => ({
  name: '',
  description: '',
  requiresPhoto: false,
  minPhotos: '1',
  isMandatory: false,
});

const valuesOf = (template: ActivityTemplateView): FormValues => ({
  name: template.name,
  description: template.description ?? '',
  requiresPhoto: template.requiresPhoto,
  minPhotos: String(template.requiresPhoto ? template.minPhotos : 1),
  isMandatory: template.isMandatory,
});

/** Walidacja po stronie interfejsu; komunikaty zgodne z backendem (ActivityTemplateService). */
const buildInput = (values: FormValues): { input: ActivityTemplateInput } | { error: string } => {
  const name = values.name.trim();
  if (name.length < NAME_MIN_LENGTH || name.length > NAME_MAX_LENGTH) {
    return { error: 'Nazwa czynności musi mieć od 3 do 200 znaków.' };
  }
  if (values.description.length > DESCRIPTION_MAX_LENGTH) {
    return { error: 'Opis czynności może mieć najwyżej 2000 znaków.' };
  }

  let minPhotos = 0;
  if (values.requiresPhoto) {
    const trimmed = values.minPhotos.trim();
    const parsed = Number(trimmed);
    if (!/^\d+$/.test(trimmed) || parsed > MIN_PHOTOS_MAX) {
      return { error: 'Liczba wymaganych zdjęć musi być liczbą od 1 do 20.' };
    }
    if (parsed < 1) {
      return { error: 'Czynność wymagająca zdjęcia musi mieć co najmniej 1 wymagane zdjęcie.' };
    }
    minPhotos = parsed;
  }

  return {
    input: {
      name,
      description: values.description.trim() === '' ? null : values.description.trim(),
      requiresPhoto: values.requiresPhoto,
      minPhotos,
      isMandatory: values.isMandatory,
    },
  };
};

interface TemplateFormProps {
  initial: FormValues;
  busy: boolean;
  error: string | null;
  submitLabel: string;
  onSubmit(input: ActivityTemplateInput): void;
  onCancel(): void;
}

const TemplateForm: React.FC<TemplateFormProps> = ({ initial, busy, error, submitLabel, onSubmit, onCancel }) => {
  const idBase = useId();
  const [values, setValues] = useState<FormValues>(initial);
  const [localError, setLocalError] = useState<string | null>(null);

  const update = (patch: Partial<FormValues>) => setValues(current => ({ ...current, ...patch }));

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const result = buildInput(values);
    if ('error' in result) {
      setLocalError(result.error);
      return;
    }
    setLocalError(null);
    onSubmit(result.input);
  };

  const shownError = localError ?? error;

  return (
    <form className="realization-card realization-form" onSubmit={handleSubmit} noValidate>
      <div className="realization-field">
        <label htmlFor={`${idBase}-name`}>Nazwa</label>
        <input
          id={`${idBase}-name`}
          type="text"
          maxLength={NAME_MAX_LENGTH}
          value={values.name}
          onChange={event => update({ name: event.target.value })}
        />
      </div>

      <div className="realization-field">
        <label htmlFor={`${idBase}-description`}>Opis</label>
        <textarea
          id={`${idBase}-description`}
          maxLength={DESCRIPTION_MAX_LENGTH}
          value={values.description}
          onChange={event => update({ description: event.target.value })}
        />
      </div>

      <label className="realization-task-option">
        <input
          type="checkbox"
          checked={values.requiresPhoto}
          onChange={event => update({ requiresPhoto: event.target.checked })}
        />
        <span>Wymaga zdjęcia</span>
      </label>

      {values.requiresPhoto && (
        <div className="realization-field">
          <label htmlFor={`${idBase}-min-photos`}>Minimalna liczba zdjęć</label>
          <input
            id={`${idBase}-min-photos`}
            type="text"
            inputMode="numeric"
            value={values.minPhotos}
            onChange={event => update({ minPhotos: event.target.value })}
          />
        </div>
      )}

      <label className="realization-task-option">
        <input
          type="checkbox"
          checked={values.isMandatory}
          onChange={event => update({ isMandatory: event.target.checked })}
        />
        <span>Obowiązkowa</span>
      </label>

      {shownError && <div className="realization-error" role="alert">{shownError}</div>}

      <div className="realization-form-actions">
        <button type="button" className="realization-btn" onClick={onCancel} disabled={busy}>
          Anuluj
        </button>
        <button type="submit" className="realization-btn realization-btn--primary" disabled={busy}>
          {busy ? 'Zapisywanie…' : submitLabel}
        </button>
      </div>
    </form>
  );
};

interface Message {
  tone: 'error' | 'info';
  text: string;
}

export const ActivityTemplatesEditor: React.FC<ActivityTemplatesEditorProps> = ({ taskTypeId, canSettings, onChanged }) => {
  const [templates, setTemplates] = useState<ActivityTemplateView[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [form, setForm] = useState<FormState | null>(null);
  const [confirmTemplate, setConfirmTemplate] = useState<ActivityTemplateView | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    realizationService
      .listActivityTemplates(taskTypeId, false)
      .then((data: ActivityTemplateView[]) => {
        if (cancelled) return;
        setTemplates(data);
        setLoadError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setLoadError(apiErrorMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, [taskTypeId, reloadToken]);

  const reload = () => setReloadToken(token => token + 1);

  const runAction = async (action: () => Promise<void>, onError?: (text: string) => void) => {
    setBusy(true);
    setMessage(null);
    try {
      await action();
    } catch (error) {
      const text = apiErrorMessage(error);
      if (onError) onError(text);
      else setMessage({ tone: 'error', text });
    } finally {
      setBusy(false);
    }
  };

  const move = (index: number, delta: -1 | 1) => {
    if (!templates) return;
    const target = index + delta;
    if (target < 0 || target >= templates.length) return;
    const ids = templates.map(template => template.id);
    const moved = ids[index];
    ids[index] = ids[target];
    ids[target] = moved;
    void runAction(async () => {
      const reordered = await realizationService.reorderActivityTemplates(taskTypeId, ids);
      setTemplates(reordered);
      onChanged();
    });
  };

  const handleCreate = (input: ActivityTemplateInput) => {
    void runAction(
      async () => {
        await realizationService.createActivityTemplate(taskTypeId, input);
        setForm(null);
        setFormError(null);
        setMessage({ tone: 'info', text: 'Zapisano czynność.' });
        reload();
        onChanged();
      },
      text => setFormError(text),
    );
  };

  const handleUpdate = (id: number, input: ActivityTemplateInput) => {
    void runAction(
      async () => {
        await realizationService.updateActivityTemplate(id, input);
        setForm(null);
        setFormError(null);
        setMessage({ tone: 'info', text: 'Zapisano czynność.' });
        reload();
        onChanged();
      },
      text => setFormError(text),
    );
  };

  const handleDeactivate = (template: ActivityTemplateView) => {
    void runAction(async () => {
      await realizationService.deactivateActivityTemplate(template.id);
      setConfirmTemplate(null);
      setMessage({ tone: 'info', text: 'Wyłączono czynność.' });
      reload();
      onChanged();
    });
  };

  const openForm = (next: FormState) => {
    setFormError(null);
    setMessage(null);
    setForm(next);
  };

  const renderForm = () => {
    if (!form || !canSettings) return null;
    if (form.mode === 'create') {
      return (
        <TemplateForm
          key="create"
          initial={emptyValues()}
          busy={busy}
          error={formError}
          submitLabel="Zapisz czynność"
          onSubmit={handleCreate}
          onCancel={() => setForm(null)}
        />
      );
    }
    const { template } = form;
    return (
      <TemplateForm
        key={template.id}
        initial={valuesOf(template)}
        busy={busy}
        error={formError}
        submitLabel="Zapisz czynność"
        onSubmit={input => handleUpdate(template.id, input)}
        onCancel={() => setForm(null)}
      />
    );
  };

  const renderConfirm = () => {
    if (!confirmTemplate) return null;
    return (
      <div className="modal-overlay" role="dialog" aria-modal="true" aria-labelledby="realization-deactivate-title">
        <div className="realization-dialog">
          <h2 id="realization-deactivate-title">Wyłączyć czynność?</h2>
          <p className="realization-card-meta">
            {`Czynność „${confirmTemplate.name}” nie będzie dodawana do nowych zadań. Zmiana dotyczy nowych zadań i zadań dodawanych do zleceń.`}
          </p>
          <div className="realization-form-actions">
            <button type="button" className="realization-btn" onClick={() => setConfirmTemplate(null)} disabled={busy}>
              Anuluj
            </button>
            <button
              type="button"
              className="realization-btn realization-btn--primary"
              onClick={() => handleDeactivate(confirmTemplate)}
              disabled={busy}
            >
              Wyłącz
            </button>
          </div>
        </div>
      </div>
    );
  };

  const renderList = () => {
    if (loadError) return <p className="realization-error" role="alert">{loadError}</p>;
    if (templates === null) return <p>Wczytywanie…</p>;
    if (templates.length === 0) return <p>Brak aktywnych czynności dla tego typu.</p>;

    return (
      <ol className="realization-template-list">
        {templates.map((template, index) => (
          <li key={template.id} className="realization-card realization-template-card">
            <div className="realization-card-header">
              <span className="realization-card-number">{`${index + 1}.`}</span>
              {template.isMandatory && <span className="realization-tag">Obowiązkowa</span>}
            </div>
            <h3 className="realization-card-title">{template.name}</h3>
            {template.description && <p className="realization-card-meta">{template.description}</p>}
            <p className="realization-card-meta">
              {template.requiresPhoto ? `Wymaga zdjęcia (min. ${template.minPhotos})` : 'Bez wymogu zdjęcia'}
            </p>
            {canSettings && (
              <div className="realization-action-row">
                <button
                  type="button"
                  className="realization-btn"
                  disabled={busy || index === 0}
                  onClick={() => move(index, -1)}
                >
                  W górę
                </button>
                <button
                  type="button"
                  className="realization-btn"
                  disabled={busy || index === templates.length - 1}
                  onClick={() => move(index, 1)}
                >
                  W dół
                </button>
                <button
                  type="button"
                  className="realization-btn"
                  disabled={busy}
                  onClick={() => openForm({ mode: 'edit', template })}
                >
                  Edytuj
                </button>
                <button
                  type="button"
                  className="realization-btn"
                  disabled={busy}
                  onClick={() => setConfirmTemplate(template)}
                >
                  Wyłącz
                </button>
              </div>
            )}
          </li>
        ))}
      </ol>
    );
  };

  return (
    <div className="realization-settings-section">
      {canSettings && !form && (
        <div className="realization-toolbar">
          <button
            type="button"
            className="realization-btn realization-btn--primary"
            disabled={busy || templates === null}
            onClick={() => openForm({ mode: 'create' })}
          >
            Dodaj czynność
          </button>
        </div>
      )}

      {renderForm()}

      {message && (
        <p className={message.tone === 'error' ? 'realization-error' : 'realization-card-meta'} role={message.tone === 'error' ? 'alert' : 'status'}>
          {message.text}
        </p>
      )}

      {renderList()}

      <p className="realization-card-meta">
        Zmiany dotyczą nowych zadań i zadań dodawanych do zleceń. W istniejącym zleceniu użyj „Uzupełnij czynności”.
      </p>

      {renderConfirm()}
    </div>
  );
};
