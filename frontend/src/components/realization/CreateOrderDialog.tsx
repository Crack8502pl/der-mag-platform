// src/components/realization/CreateOrderDialog.tsx
// Okno tworzenia nowego zlecenia realizacji (dostępne dla uprawnienia realization.plan)

import React, { useEffect, useMemo, useState } from 'react';
import contractService from '../../services/contract.service';
import type { Contract } from '../../services/contract.service';
import { apiErrorMessage, realizationService } from '../../services/realization.service';
import type { CreateOrderInput } from '../../types/realization.types';
import './Realization.css';

const MIN_TITLE_LENGTH = 3;

interface CreateOrderDialogProps {
  initialContractId?: number;
  onClose: () => void;
  onCreated: () => void;
}

interface FormErrors {
  contract?: string;
  title?: string;
  end?: string;
}

export const CreateOrderDialog: React.FC<CreateOrderDialogProps> = ({ initialContractId, onClose, onCreated }) => {
  const [contracts, setContracts] = useState<Contract[]>([]);
  const [contractsError, setContractsError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [contractId, setContractId] = useState(initialContractId !== undefined ? String(initialContractId) : '');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [plannedStartAt, setPlannedStartAt] = useState('');
  const [plannedEndAt, setPlannedEndAt] = useState('');
  const [errors, setErrors] = useState<FormErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    contractService
      .getContracts()
      .then(response => {
        if (!cancelled) setContracts(response.data);
      })
      .catch(() => {
        if (!cancelled) setContractsError('Nie udało się wczytać listy kontraktów.');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const visibleContracts = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return contracts;
    return contracts.filter(
      contract =>
        contract.contractNumber.toLowerCase().includes(query) || contract.customName.toLowerCase().includes(query),
    );
  }, [contracts, search]);

  // Wybrany kontrakt zawsze na liście, nawet gdy nie pasuje do wyszukiwania
  const selectedContract = contracts.find(contract => String(contract.id) === contractId);
  const contractOptions =
    selectedContract && !visibleContracts.includes(selectedContract)
      ? [selectedContract, ...visibleContracts]
      : visibleContracts;

  const validate = (): FormErrors => {
    const found: FormErrors = {};
    if (!contractId) {
      found.contract = 'Wybierz kontrakt.';
    }
    if (title.trim().length < MIN_TITLE_LENGTH) {
      found.title = 'Tytuł musi mieć co najmniej 3 znaki.';
    }
    if (plannedStartAt && plannedEndAt && new Date(plannedEndAt) < new Date(plannedStartAt)) {
      found.end = 'Planowany koniec nie może być wcześniejszy niż początek.';
    }
    return found;
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const found = validate();
    setErrors(found);
    setSubmitError(null);
    if (Object.keys(found).length > 0) return;

    const input: CreateOrderInput = {
      contractId: Number(contractId),
      title: title.trim(),
    };
    if (description.trim()) input.description = description.trim();
    if (plannedStartAt) input.plannedStartAt = new Date(plannedStartAt).toISOString();
    if (plannedEndAt) input.plannedEndAt = new Date(plannedEndAt).toISOString();

    setSaving(true);
    try {
      await realizationService.createOrder(input);
      onCreated();
    } catch (error) {
      setSubmitError(apiErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-labelledby="create-order-title">
      <div className="realization-dialog">
        <h2 id="create-order-title">Nowe zlecenie</h2>

        <form className="realization-form" onSubmit={handleSubmit} noValidate>
          <div className="realization-field">
            <label htmlFor="realization-contract-search">Szukaj kontraktu</label>
            <input
              id="realization-contract-search"
              type="search"
              value={search}
              onChange={event => setSearch(event.target.value)}
              placeholder="Numer lub nazwa kontraktu"
            />
          </div>

          <div className="realization-field">
            <label htmlFor="realization-contract">Kontrakt</label>
            <select
              id="realization-contract"
              value={contractId}
              onChange={event => setContractId(event.target.value)}
            >
              <option value="">Wybierz kontrakt</option>
              {contractOptions.map(contract => (
                <option key={contract.id} value={String(contract.id)}>
                  {contract.contractNumber} – {contract.customName}
                </option>
              ))}
            </select>
            {contractsError && <p className="realization-error" role="alert">{contractsError}</p>}
            {errors.contract && <p className="realization-error" role="alert">{errors.contract}</p>}
          </div>

          <div className="realization-field">
            <label htmlFor="realization-title">Tytuł</label>
            <input id="realization-title" type="text" value={title} onChange={event => setTitle(event.target.value)} />
            {errors.title && <p className="realization-error" role="alert">{errors.title}</p>}
          </div>

          <div className="realization-field">
            <label htmlFor="realization-description">Opis</label>
            <textarea
              id="realization-description"
              value={description}
              onChange={event => setDescription(event.target.value)}
            />
          </div>

          <div className="realization-field">
            <label htmlFor="realization-start">Planowany początek</label>
            <input
              id="realization-start"
              type="datetime-local"
              value={plannedStartAt}
              onChange={event => setPlannedStartAt(event.target.value)}
            />
          </div>

          <div className="realization-field">
            <label htmlFor="realization-end">Planowany koniec</label>
            <input
              id="realization-end"
              type="datetime-local"
              value={plannedEndAt}
              onChange={event => setPlannedEndAt(event.target.value)}
            />
            {errors.end && <p className="realization-error" role="alert">{errors.end}</p>}
          </div>

          {submitError && <p className="realization-error" role="alert">{submitError}</p>}

          <div className="realization-form-actions">
            <button type="button" className="realization-btn" onClick={onClose} disabled={saving}>
              Anuluj
            </button>
            <button type="submit" className="realization-btn realization-btn--primary" disabled={saving}>
              {saving ? 'Zapisywanie…' : 'Utwórz zlecenie'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
