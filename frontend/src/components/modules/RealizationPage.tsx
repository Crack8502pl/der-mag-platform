import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { BackButton } from '../common/BackButton';
import { ModuleIcon } from '../common/ModuleIcon';
import { MODULE_ICONS } from '../../config/moduleIcons';
import { usePermissions } from '../../hooks/usePermissions';
import contractService from '../../services/contract.service';
import { apiErrorMessage, realizationService } from '../../services/realization.service';
import {
  ORDER_STATUSES,
  ORDER_STATUS_LABELS,
  type OrderFilters,
  type OrderStatus,
  type RealizationOrderListItem,
} from '../../types/realization.types';
import { CreateOrderDialog } from '../realization/CreateOrderDialog';
import { isShortcutVisible } from '../../config/realizationFeatures';
import '../realization/Realization.css';
import './ModulePage.css';

const formatDate = (value: string | null): string => (value ? new Date(value).toLocaleString('pl-PL') : '—');

const clampPercent = (value: number): number => Math.min(100, Math.max(0, value));

const OrderCard: React.FC<{ order: RealizationOrderListItem }> = ({ order }) => {
  const progress = clampPercent(order.progressPercent);
  const contractLabel = [order.contractNumber, order.contractName].filter(Boolean).join(' – ') || '—';

  return (
    <Link to={`/realization/orders/${order.id}`} className="realization-card">
      <div className="realization-card-header">
        <span className="realization-card-number">{order.orderNumber}</span>
        <span className="realization-status">{ORDER_STATUS_LABELS[order.status]}</span>
      </div>
      <h2 className="realization-card-title">{order.title}</h2>
      <p className="realization-card-meta">Kontrakt: {contractLabel}</p>
      <p className="realization-card-meta">
        Plan: {formatDate(order.plannedStartAt)} – {formatDate(order.plannedEndAt)}
      </p>
      <p className="realization-card-meta">Zadania: {order.taskCount}</p>
      <div className="realization-progress-row">
        <span>Postęp</span>
        <span>{`${progress}%`}</span>
      </div>
      <div
        className="realization-progress"
        role="progressbar"
        aria-label={`Postęp zlecenia ${order.orderNumber}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={progress}
      >
        <div className="realization-progress-bar" style={{ width: `${progress}%` }} />
      </div>
    </Link>
  );
};

export const RealizationPage: React.FC = () => {
  const { hasPermission } = usePermissions();
  const [searchParams, setSearchParams] = useSearchParams();
  const contractParam = searchParams.get('contractId');
  const contractId = contractParam && /^\d+$/.test(contractParam) ? Number(contractParam) : undefined;

  const [statusFilter, setStatusFilter] = useState<OrderStatus | ''>('');
  const [reloadToken, setReloadToken] = useState(0);
  const [dialogOpen, setDialogOpen] = useState(false);
  // Wynik zapytania zapisany z kluczem zapytania; bez kluczy zgodnego z bieżącymi filtrami trwa ładowanie
  const [result, setResult] = useState<{ key: string; orders: RealizationOrderListItem[]; error: string | null } | null>(
    null,
  );

  const requestKey = `${contractId ?? ''}|${statusFilter}|${reloadToken}`;
  const currentResult = result?.key === requestKey ? result : null;
  const loading = currentResult === null;
  const orders = currentResult?.orders ?? [];
  const error = currentResult?.error ?? null;

  useEffect(() => {
    let cancelled = false;
    const filters: OrderFilters = {};
    if (contractId !== undefined) filters.contractId = contractId;
    if (statusFilter) filters.status = statusFilter;

    realizationService
      .listOrders(filters)
      .then((data: RealizationOrderListItem[]) => {
        if (!cancelled) setResult({ key: requestKey, orders: data, error: null });
      })
      .catch((err: unknown) => {
        if (!cancelled) setResult({ key: requestKey, orders: [], error: apiErrorMessage(err) });
      });
    return () => {
      cancelled = true;
    };
  }, [contractId, statusFilter, reloadToken, requestKey]);

  const clearContractFilter = () => {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      next.delete('contractId');
      return next;
    });
  };

  // Numer kontraktu do filtra pobierany po id (lista zleceń może być pusta)
  const [contractInfo, setContractInfo] = useState<{ id: number; number: string | null } | null>(null);
  useEffect(() => {
    if (contractId === undefined) return;
    let cancelled = false;
    contractService
      .getContract(contractId)
      .then(contract => {
        if (!cancelled) setContractInfo({ id: contractId, number: contract.contractNumber });
      })
      .catch(() => {
        if (!cancelled) setContractInfo({ id: contractId, number: null });
      });
    return () => {
      cancelled = true;
    };
  }, [contractId]);

  const contractLabel = contractInfo?.id === contractId ? (contractInfo?.number ?? '—') : '…';

  const renderList = () => {
    if (loading) return <p>Wczytywanie…</p>;
    if (error) return <p className="realization-error" role="alert">{error}</p>;
    if (orders.length === 0) return <p>Brak zleceń realizacji.</p>;
    return (
      <div className="realization-list">
        {orders.map(order => (
          <OrderCard key={order.id} order={order} />
        ))}
      </div>
    );
  };

  return (
    <div className="module-page">
      <BackButton to="/dashboard" />

      <div className="page-header">
        <div className="module-icon">
          <ModuleIcon name="realization" emoji={MODULE_ICONS.realization} size={36} />
        </div>
        <div>
          <h1>Realizacja</h1>
          <p className="page-subtitle">Zarządzanie realizacją zleceń – planowanie, postęp i rozliczenie prac w terenie.</p>
        </div>
      </div>

      <div className="module-content card">
        <nav className="realization-shortcuts" aria-label="Skróty realizacji">
          {hasPermission('realization', 'execute') && isShortcutVisible('field') && (
            <Link className="realization-btn" to="/realization/field">
              Moje zadania
            </Link>
          )}
          {isShortcutVisible('acceptance') && (
            <Link className="realization-btn" to="/realization/acceptance">
              Do odbioru
            </Link>
          )}
          {hasPermission('realization', 'lateReport') && (
            <Link className="realization-btn" to="/realization/late-extra-days">
              Dodania po terminie
            </Link>
          )}
          {hasPermission('realization', 'settings') && (
            <Link className="realization-btn" to="/realization/settings">
              Ustawienia
            </Link>
          )}
        </nav>

        {contractId !== undefined && (
          <div className="realization-contract-info">
            <span>Kontrakt: {contractLabel}</span>
            <button type="button" className="realization-btn" onClick={clearContractFilter}>
              Pokaż wszystkie
            </button>
          </div>
        )}

        <div className="realization-toolbar">
          <div className="realization-field">
            <label htmlFor="realization-status-filter">Status</label>
            <select
              id="realization-status-filter"
              value={statusFilter}
              onChange={event => {
                const value = event.target.value;
                setStatusFilter(ORDER_STATUSES.find(status => status === value) ?? '');
              }}
            >
              <option value="">Wszystkie</option>
              {ORDER_STATUSES.map(status => (
                <option key={status} value={status}>
                  {ORDER_STATUS_LABELS[status]}
                </option>
              ))}
            </select>
          </div>
          {hasPermission('realization', 'plan') && (
            <button
              type="button"
              className="realization-btn realization-btn--primary"
              onClick={() => setDialogOpen(true)}
            >
              Nowe zlecenie
            </button>
          )}
        </div>

        {renderList()}

        <div className="module-cta">
          <p>Integracja ze starym portalem serwisowym (serwis.dermag.lan) zostanie dodana w późniejszym etapie.</p>
        </div>

        {dialogOpen && (
          <CreateOrderDialog
            initialContractId={contractId}
            onClose={() => setDialogOpen(false)}
            onCreated={() => {
              setDialogOpen(false);
              setReloadToken(token => token + 1);
            }}
          />
        )}
      </div>
    </div>
  );
};
