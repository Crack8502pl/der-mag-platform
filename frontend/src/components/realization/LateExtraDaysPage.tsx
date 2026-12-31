// src/components/realization/LateExtraDaysPage.tsx
// Widok „Dodania po terminie” (uprawnienie realization.lateReport)

import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { BackButton } from '../common/BackButton';
import { apiErrorMessage, realizationService } from '../../services/realization.service';
import type { LateExtraDayReport } from '../../types/realization.types';
import { formatPlainDay, formatWarsawDateTime, warsawDayKey } from './scheduleTime';
import './Realization.css';
import '../modules/ModulePage.css';

/** Pierwszy i ostatni dzień bieżącego miesiąca wg czasu polskiego. */
const currentMonth = (): { from: string; to: string } => {
  const today = warsawDayKey(new Date().toISOString());
  const [year, month] = today.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { from: `${today.slice(0, 8)}01`, to: `${today.slice(0, 8)}${lastDay}` };
};

export const LateExtraDaysPage: React.FC = () => {
  const [range, setRange] = useState(currentMonth);
  const [report, setReport] = useState<LateExtraDayReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setReport(null);
    if (!range.from || !range.to) {
      setError('Podaj obie daty.');
      return;
    }
    if (range.to < range.from) {
      setError('Koniec zakresu nie może być wcześniejszy niż początek.');
      return;
    }
    setError(null);
    setLoading(true);
    realizationService
      .getLateExtraDays(range.from, range.to)
      .then(setReport)
      .catch((failure: unknown) => setError(apiErrorMessage(failure)))
      .finally(() => setLoading(false));
  };

  return (
    <div className="module-page">
      <BackButton to="/realization" />
      <div className="page-header">
        <div>
          <h1>Dodania po terminie</h1>
          <p className="page-subtitle">Dodatkowe dni pracy dodane lub wycofane po terminie.</p>
        </div>
      </div>

      <div className="module-content card">
        <form className="realization-toolbar" onSubmit={handleSubmit} noValidate>
          <div className="realization-field">
            <label htmlFor="late-from">Dzień pracy od</label>
            <input
              id="late-from"
              type="date"
              value={range.from}
              onChange={event => setRange(current => ({ ...current, from: event.target.value }))}
            />
          </div>
          <div className="realization-field">
            <label htmlFor="late-to">Dzień pracy do</label>
            <input
              id="late-to"
              type="date"
              value={range.to}
              onChange={event => setRange(current => ({ ...current, to: event.target.value }))}
            />
          </div>
          <button type="submit" className="realization-btn realization-btn--primary" disabled={loading}>
            {loading ? 'Wczytywanie…' : 'Pokaż'}
          </button>
        </form>

        {error && <p className="realization-error" role="alert">{error}</p>}
        {report && report.events.length === 0 && <p>Brak zmian po terminie w tym zakresie.</p>}

        {report && report.counts.length > 0 && (
          <section className="realization-schedule-day" aria-label="Liczba dodań na osobę">
            <h2 className="realization-section-heading">Liczba dodań na osobę</h2>
            <ul className="realization-task-list">
              {report.counts.map(item => (
                <li key={item.userId ?? 'brak'}>{`${item.userName ?? '—'}: ${item.count}`}</li>
              ))}
            </ul>
          </section>
        )}

        {report && report.events.length > 0 && (
          <section className="realization-schedule-day" aria-label="Zmiany po terminie">
            <h2 className="realization-section-heading">Zmiany po terminie</h2>
            <div className="realization-list">
              {report.events.map(item => (
                <article key={`${item.extraDayId}-${item.action}`} className="realization-card">
                  <div className="realization-card-header">
                    <span className="realization-card-title">{item.action === 'add' ? 'Dodanie' : 'Wycofanie'}</span>
                    <Link className="realization-btn" to={`/realization/orders/${item.orderId}`}>
                      {item.orderNumber}
                    </Link>
                  </div>
                  <p className="realization-card-meta">{`Osoba: ${item.memberName ?? '—'}`}</p>
                  <p className="realization-card-meta">{`Dzień pracy: ${formatPlainDay(item.date)}`}</p>
                  <p className="realization-card-meta">{`Kto: ${item.userName ?? '—'}`}</p>
                  <p className="realization-card-meta">{`Kiedy: ${formatWarsawDateTime(item.at)}`}</p>
                  <p className="realization-card-meta">{`Opis: ${item.reason ?? '—'}`}</p>
                </article>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
};
