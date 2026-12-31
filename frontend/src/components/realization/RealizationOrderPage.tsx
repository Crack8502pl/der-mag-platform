import React, { useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { BackButton } from '../common/BackButton';
import { apiErrorMessage, realizationService } from '../../services/realization.service';
import {
  ORDER_STATUS_LABELS,
  type OrderDetail,
} from '../../types/realization.types';
import { OrderTasksTab } from './OrderTasksTab';
import { ScheduleTab } from './ScheduleTab';
import { isOrderTabVisible } from '../../config/realizationFeatures';
import './Realization.css';
import '../modules/ModulePage.css';

const ALL_TABS = [
  { key: 'tasks', label: 'Zadania' },
  { key: 'schedule', label: 'Harmonogram' },
  { key: 'settlement', label: 'Rozliczenie' },
  { key: 'acceptance', label: 'Odbiór' },
  { key: 'history', label: 'Historia' },
  { key: 'report', label: 'Raport' },
] as const;

type TabKey = (typeof ALL_TABS)[number]['key'];

// Zakładki widoczne wg REALIZATION_FEATURES.orderTabs
const TABS = ALL_TABS.filter(tab => isOrderTabVisible(tab.key));

const DEFAULT_TAB: TabKey = 'tasks';

const formatDate = (value: string | null): string => (value ? new Date(value).toLocaleString('pl-PL') : '—');

const clampPercent = (value: number): number => Math.min(100, Math.max(0, value));

export const RealizationOrderPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const orderId = id && /^\d+$/.test(id) ? Number(id) : undefined;

  const tabParam = searchParams.get('tab');
  // Ukryta zakładka w adresie (?tab=) wraca do domyślnej
  const activeTab: TabKey = TABS.find(tab => tab.key === tabParam)?.key ?? DEFAULT_TAB;

  const [reloadToken, setReloadToken] = useState(0);
  // Ostatnio wczytane szczegóły; odświeżenie w tle nie wraca do ekranu „Wczytywanie…”
  const [loaded, setLoaded] = useState<{ orderId: number; detail: OrderDetail } | null>(null);
  const [loadError, setLoadError] = useState<{ orderId: number; text: string } | null>(null);
  const [refreshError, setRefreshError] = useState<{ orderId: number; text: string } | null>(null);
  // Identyfikator zlecenia, dla którego szczegóły są już wczytane (do rozróżnienia błędu startowego od odświeżenia)
  const loadedOrderRef = useRef<number | undefined>(undefined);

  const detail = loaded && loaded.orderId === orderId ? loaded.detail : null;
  const pageError = orderId === undefined
    ? 'Nieprawidłowy adres zlecenia.'
    : loadError && loadError.orderId === orderId ? loadError.text : null;
  const loading = orderId !== undefined && detail === null && pageError === null;
  const backgroundError = refreshError && refreshError.orderId === orderId ? refreshError.text : null;

  useEffect(() => {
    if (orderId === undefined) return;
    let cancelled = false;

    realizationService
      .getOrderDetail(orderId)
      .then((data: OrderDetail) => {
        if (cancelled) return;
        loadedOrderRef.current = orderId;
        setLoaded({ orderId, detail: data });
        setLoadError(null);
        setRefreshError(null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const text = apiErrorMessage(err);
        if (loadedOrderRef.current === orderId) {
          setRefreshError({ orderId, text });
        } else {
          setLoadError({ orderId, text });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [orderId, reloadToken]);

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
    if (activeTab === 'schedule') {
      return <ScheduleTab orderId={order.order.id} orderStatus={order.order.status} tasks={order.tasks} />;
    }
    return <p>Ta część będzie dostępna wkrótce.</p>;
  };

  const renderBody = () => {
    if (loading) return <p>Wczytywanie…</p>;
    if (pageError || !detail) return <p className="realization-error" role="alert">{pageError}</p>;
    return (
      <>
        {renderHeader(detail)}
        {backgroundError && <p className="realization-error" role="alert">{backgroundError}</p>}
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
