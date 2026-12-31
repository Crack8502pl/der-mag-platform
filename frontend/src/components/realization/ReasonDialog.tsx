// src/components/realization/ReasonDialog.tsx
// Wspólne okno z polem „Powód” (min. 10 znaków) dla akcji wymagających uzasadnienia

import React, { useId, useState } from 'react';
import './Realization.css';

export const MIN_REASON_LENGTH = 10;

export interface ReasonDialogProps {
  title: string;
  confirmLabel: string;
  /** Opis pod tytułem (zwykły tekst po polsku). */
  description?: string;
  /** Dodatkowe pola okna (np. wybór zadań przy akceptacji). */
  children?: React.ReactNode;
  /** Blokuje przycisk potwierdzenia mimo poprawnego powodu (np. brakujący wybór zadania). */
  confirmDisabled?: boolean;
  busy?: boolean;
  /** Błąd z odpowiedzi API, wyświetlany w oknie. */
  error?: React.ReactNode;
  onConfirm(reason: string): void;
  onCancel(): void;
}

export const ReasonDialog: React.FC<ReasonDialogProps> = ({
  title,
  confirmLabel,
  description,
  children,
  confirmDisabled = false,
  busy = false,
  error,
  onConfirm,
  onCancel,
}) => {
  const [reason, setReason] = useState('');
  const fieldId = useId();
  const trimmedLength = reason.trim().length;
  const reasonValid = trimmedLength >= MIN_REASON_LENGTH;

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!reasonValid || confirmDisabled || busy) return;
    onConfirm(reason.trim());
  };

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-labelledby={`${fieldId}-title`}>
      <div className="realization-dialog">
        <h2 id={`${fieldId}-title`}>{title}</h2>
        {description && <p className="realization-card-meta">{description}</p>}

        <form className="realization-form" onSubmit={handleSubmit} noValidate>
          {children}

          <div className="realization-field">
            <label htmlFor={fieldId}>Powód</label>
            <textarea id={fieldId} value={reason} onChange={event => setReason(event.target.value)} />
            <p className="realization-card-meta">
              {`Wpisano ${trimmedLength} z ${MIN_REASON_LENGTH} wymaganych znaków`}
            </p>
          </div>

          {error && <div className="realization-error" role="alert">{error}</div>}

          <div className="realization-form-actions">
            <button type="button" className="realization-btn" onClick={onCancel} disabled={busy}>
              Anuluj
            </button>
            <button
              type="submit"
              className="realization-btn realization-btn--primary"
              disabled={!reasonValid || confirmDisabled || busy}
            >
              {busy ? 'Zapisywanie…' : confirmLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
