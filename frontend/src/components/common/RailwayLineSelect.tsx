// frontend/src/components/common/RailwayLineSelect.tsx
// Autocomplete select for PKP PLK railway lines.
// Returns the canonical railway line code via onChange.

import React, { useState, useRef } from 'react';
import { useLineSearch } from '../../hooks/useRailwayAutocomplete';
import { formatLiniaKolejowa } from '../contracts/wizard/utils/validation';

interface RailwayLineSelectProps {
  value: string;
  onChange: (code: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  required?: boolean;
}

export const RailwayLineSelect: React.FC<RailwayLineSelectProps> = ({
  value,
  onChange,
  onBlur,
  placeholder = 'np. 1, E 20',
  required,
}) => {
  const [inputDraft, setInputDraft] = useState<{ baseValue: string; value: string } | null>(null);
  const inputValue = inputDraft?.baseValue === value ? inputDraft.value : value;
  const [open, setOpen] = useState(false);
  const [corridorFilter, setCorridorFilter] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);

  const { lines, loading, error, retry } = useLineSearch(open ? inputValue : '', corridorFilter || undefined);

  const handleSelect = (line: (typeof lines)[number]) => {
    setInputDraft({ baseValue: value, value: line.code });
    onChange(line.code);
    setOpen(false);
  };

  const handleBlur = () => {
    // Short delay so click on dropdown item fires first
    setTimeout(() => {
      if (!containerRef.current?.contains(document.activeElement)) {
        // Fallback: apply formatLiniaKolejowa normalization when input is unrecognized
        if (inputValue.trim()) {
          const formatted = formatLiniaKolejowa(inputValue.trim());
          setInputDraft({ baseValue: value, value: formatted });
          onChange(formatted);
        }
        setOpen(false);
        onBlur?.();
      }
    }, 150);
  };

  const corridors = Array.from(new Map(
    lines.flatMap((line) => (line.corridorSegments ?? []).map(({ corridor }) => [corridor.code, corridor]))
  ).values()).sort((left, right) => left.code.localeCompare(right.code));
  const visibleLines = corridorFilter
    ? lines.filter((line) => line.corridorSegments?.some(({ corridor }) => corridor.code === corridorFilter))
    : lines;

  return (
    <div className="railway-line-select" ref={containerRef} style={{ position: 'relative' }}>
      <input
        type="text"
        value={inputValue}
        placeholder={placeholder}
        required={required}
        onChange={(e) => {
          setInputDraft({ baseValue: value, value: e.target.value });
          onChange(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={handleBlur}
        autoComplete="off"
      />

      {open && (inputValue.length > 0 || lines.length > 0 || loading || error) && (
        <div className="railway-dropdown">
          <label className="railway-dropdown-filter">
            Korytarz{' '}
            <select
              aria-label="Filtruj po korytarzu"
              value={corridorFilter}
              onChange={(event) => setCorridorFilter(event.target.value)}
            >
              <option value="">Wszystkie korytarze</option>
              {corridors.map((corridor) => (
                <option key={corridor.code} value={corridor.code}>{corridor.code}</option>
              ))}
            </select>
          </label>
          {error && (
            <div className="railway-dropdown-item railway-dropdown-error" role="alert">
              <span>{error}</span>{' '}
              <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={retry}>
                Ponów
              </button>
            </div>
          )}
          {loading && (
            <div className="railway-dropdown-item railway-dropdown-loading">
              Wyszukiwanie…
            </div>
          )}
          {!loading && !error && visibleLines.length === 0 && inputValue.trim().length > 0 && (
            <div className="railway-dropdown-item railway-dropdown-empty">
              Brak wyników — wpisz kod ręcznie
            </div>
          )}
          {visibleLines.slice(0, 50).map((line) => (
            <button
              key={line.code}
              type="button"
              className="railway-dropdown-item"
              onMouseDown={(e) => {
                e.preventDefault(); // prevent blur before click
                handleSelect(line);
              }}
            >
              <span className="railway-line-code">{line.code}</span>
              <span className="railway-line-name"> — {line.name}</span>
              {line.corridorSegments?.map(({ corridor }) => (
                <span key={corridor.code} className="railway-line-corridor"> {corridor.code}</span>
              ))}
              {line.active === false && <span className="railway-line-inactive"> Nieaktywna</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
