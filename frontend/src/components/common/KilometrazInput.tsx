import React, { useEffect, useState } from 'react';
import { cleanKilometrazInput } from '../contracts/wizard/utils/validation';
import { railwayService, type RailwayLineDto } from '../../services/railway.service';

interface KilometrazInputProps {
  value: string;
  onChange: (value: string) => void;
  onBlur?: (value: string) => void;
  lineCode?: string;
  required?: boolean;
  placeholder?: string;
}

const formatKm = (value: number | null): string => {
  if (value === null || !Number.isFinite(Number(value))) return '';
  return new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 3 }).format(Number(value));
};

const parseKm = (raw: string): number | null => {
  const normalized = raw.trim().replace(',', '.').replace('+', '.');
  if (!/^-?(?:\d+(?:\.\d{0,3})?|\.\d{1,3})$/.test(normalized)) return null;
  const km = Number(normalized);
  return Number.isFinite(km) ? km : null;
};

export const KilometrazInput: React.FC<KilometrazInputProps> = ({
  value,
  onChange,
  onBlur,
  lineCode,
  required,
  placeholder = 'np. 123,456 lub -0,305',
}) => {
  const [line, setLine] = useState<RailwayLineDto | null>(null);
  const [lineRequest, setLineRequest] = useState<{
    code: string;
    loading: boolean;
    error: string | null;
  } | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [lastValidated, setLastValidated] = useState<{ km: number; code: string } | null>(null);
  const [lineRetryCount, setLineRetryCount] = useState(0);
  const lineError = lineCode && lineRequest?.code === lineCode ? lineRequest.error : null;
  const loadingLine = Boolean(lineCode && lineRequest?.code === lineCode && lineRequest.loading);

  useEffect(() => {
    let active = true;
    if (!lineCode) return () => { active = false; };

    void Promise.resolve().then(async () => {
      if (!active) return;
      setLineRequest({ code: lineCode, loading: true, error: null });
      setLine(null);
      try {
        const result = await railwayService.getLineByCode(lineCode);
        if (!active) return;
        if (!result) {
          setLineRequest({
            code: lineCode,
            loading: false,
            error: `Nie znaleziono linii ${lineCode}.`,
          });
          return;
        }
        setLine(result);
        setLineRequest({ code: lineCode, loading: false, error: null });
      } catch (error) {
        console.error('KilometrazInput: nie udało się pobrać zakresu linii.', { lineCode, error });
        if (active) {
          setLineRequest({
            code: lineCode,
            loading: false,
            error: 'Nie udało się pobrać zakresu linii.',
          });
        }
      }
    });

    return () => {
      active = false;
    };
  }, [lineCode, lineRetryCount]);

  const validate = async (km: number, code: string) => {
    setLastValidated({ km, code });
    setValidationError(null);
    try {
      const result = await railwayService.validateKilometraz(km, code);
      if (!result.valid) {
        setWarning(result.message ?? (
          result.min !== null && result.max !== null
            ? `Kilometraż ${formatKm(km)} poza zakresem linii ${code} (${formatKm(result.min)}–${formatKm(result.max)} km).`
            : `Nie można zweryfikować kilometrażu dla linii ${code}.`
        ));
      } else {
        setWarning(null);
      }
    } catch (error) {
      console.error('KilometrazInput: nie udało się zweryfikować kilometrażu.', { km, lineCode: code, error });
      setValidationError('Nie udało się zweryfikować kilometrażu. Sprawdź połączenie i spróbuj ponownie.');
    }
  };

  const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    onChange(cleanKilometrazInput(event.target.value));
    setWarning(null);
    setValidationError(null);
  };

  const handleBlur = (event: React.FocusEvent<HTMLInputElement>) => {
    const raw = event.target.value;
    onBlur?.(raw);
    if (!lineCode || !raw.trim()) return;

    const km = parseKm(raw);
    if (km === null) {
      setWarning('Wpisz poprawny kilometraż, np. 123,456 lub -0,305.');
      return;
    }
    void validate(km, lineCode);
  };

  const retryValidation = () => {
    if (lastValidated) void validate(lastValidated.km, lastValidated.code);
  };

  return (
    <div className="kilometraz-input-wrapper">
      <input
        type="text"
        inputMode="decimal"
        value={value}
        placeholder={placeholder}
        required={required}
        onChange={handleChange}
        onBlur={handleBlur}
        aria-invalid={Boolean(warning || validationError || lineError)}
      />
      {loadingLine && <small className="form-help">Pobieranie zakresu kilometrażu…</small>}
      {line && line.kmFrom !== null && line.kmTo !== null && (
        <small className="form-help">
          Dozwolony zakres linii {line.code}: {formatKm(line.kmFrom)}–{formatKm(line.kmTo)} km
        </small>
      )}
      {lineError && (
        <small className="form-help text-error" role="alert">
          {lineError}{' '}
          <button type="button" onClick={() => setLineRetryCount((count) => count + 1)}>Ponów</button>
        </small>
      )}
      {warning && (
        <small
          className="form-help text-warning"
          role="alert"
          style={{ color: 'var(--warning-color, #f59e0b)' }}
        >
          {warning}
        </small>
      )}
      {validationError && (
        <small className="form-help text-error" role="alert">
          {validationError}{' '}
          <button type="button" onClick={retryValidation}>Ponów</button>
        </small>
      )}
    </div>
  );
};
