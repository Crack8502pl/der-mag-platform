import React, { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { BackButton } from '../common/BackButton';
import { apiErrorMessage, realizationService } from '../../services/realization.service';
import {
  ORDER_STATUS_LABELS,
  type OrderDetail,
} from '../../types/realization.types';
import { OrderTasksTab } from './OrderTasksTab';
import './Realization.css';
import '../modules/ModulePage.css';

const TABS = [
  { key: 'tasks', label: 'Zadania' },
  { key: 'schedule', label: 'Harmonogram' },
  { key: 'settlement', label: 'Rozliczenie' },
  { key: 'acceptance', label: 'Odbiór' },
  { key: 'history', label: 'Historia' },
  { key: 'report', label: 'Raport' },
] as const;

type TabKey = (typeof TABS)[number]['key'];

const DEFAULT_TAB: TabKey = 'tasks';

const formatDate = (value: string | null): string => (value ? new Date(value).toLocaleString('pl-PL') : '—');

const clampPercent = (value: number): number => Math.min(100, Math.max(0, value));

export const RealizationOrderPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const orderId = id && /^\d+$/.test(id) ? Number(id) : undefined;

  const tabParam = searchParams.get('tab');
  const activeTab: TabKey = TABS.find(tab => tab.key === tabParam)?.key ?? DEFAULT_TAB;

  const [reloadToken, setReloadToken] = useState(0);
  // Wynik zapisany z kluczem zapytania; bez zgodnego klucza trwa ładowanie
  const [result, setResult] = useState<{
    key: string;
    detail: OrderDetail | null;
    error: string | null;
  } | null>(null);

  const requestKey = `${orderId ?? ''}|${reloadToken}`;
  const currentResult = result?.key === requestKey ? result : null;
  const loading = currentResult === null;
  const detail = currentResult?.detail ?? null;
  const error = orderId === undefined ? 'Nieprawidłowy adres zlecenia.' : currentResult?.error ?? null;

  useEffect(() => {
    if (orderId === undefined) return;
    let cancelled = false;

    realizationService
      .getOrderDetail(orderId)
      .then((data: OrderDetail) => {
        if (!cancelled) setResult({ key: requestKey, detail: data, error: null });
      })
      .catch((err: unknown) => {
        if (!cancelled) setResult({ key: requestKey, detail: null, error: apiErrorMessage(err) });
      });
    return () => {
      cancelled = true;
    };
  }, [orderId, reloadToken, requestKey]);

  const selectTab = (key: TabKey) => {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      next.set('tab', key);
      return next;
    });
  };

  const renderHeader = (order: OrderDetail) => {
    const progress = clampPercent(order.progressPercent);
    const contractLabel = [order.order.contractNumber, order.order.contractName].filter(Boolean).join(' – ') || '—';

    return (
      <header className="realization-order-header">
        <div className="realization-card-header">
          <span className="realization-card-number">{order.order.orderNumber}</span>
          <span className="realization-status">{ORDER_STATUS_LABELS[order.order.status]}</span>
        </div>
        <h2 className="realization-card-title">{order.order.title}</h2>
        <p className="realization-card-meta">Kontrakt: {contractLabel}</p>
        <p className="realization-card-meta">
          Plan: {formatDate(order.order.plannedStartAt)} – {formatDate(order.order.plannedEndAt)}
        </p>
        <div className="realization-progress-row">
          <span>Postęp zlecenia</span>
          <span>{`${progress}%`}</span>
        </div>
        <div
          className="realization-progress"
          role="progressbar"
          aria-label={`Postęp zlecenia ${order.order.orderNumber}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress}
        >
          <div className="realization-progress-bar" style={{ width: `${progress}%` }} />
        </div>
      </header>
    );
  };

  const renderTabContent = (order: OrderDetail) => {
    if (activeTab === 'tasks') {
      return <OrderTasksTab detail={order} onChanged={() => setReloadToken(token => token + 1)} />;
    }
    return <p>Ta część będzie dostępna wkrótce.</p>;
  };

  const renderBody = () => {
    if (loading) return <p>Wczytywanie…</p>;
    if (error || !detail) return <p className="realization-error" role="alert">{error}</p>;
    return (
      <>
        {renderHeader(detail)}
        <div className="realization-tabs" role="tablist" aria-label="Sekcje zlecenia">
          {TABS.map(tab => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={tab.key === activeTab}
              className={`realization-btn realization-tab${tab.key === activeTab ? ' realization-tab--active' : ''}`}
              onClick={() => selectTab(tab.key)}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <div role="tabpanel">{renderTabContent(detail)}</div>
      </>
    );
  };

  return (
    <div className="module-page">
      <BackButton to="/realization" />
      <div className="module-content card">{renderBody()}</div>
    </div>
  );
};
