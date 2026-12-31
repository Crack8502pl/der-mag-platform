// src/components/realization/AddTasksDialog.tsx
// Okno dodawania zadań kontraktu do zlecenia (wiele naraz, dostępne dla uprawnienia realization.plan)

import React, { useEffect, useMemo, useState } from 'react';
import { apiErrorMessage, apiErrorProblems, realizationService, type TaskProblem } from '../../services/realization.service';
import type { AvailableTaskView } from '../../types/realization.types';
import './Realization.css';

export interface AddTasksDialogProps {
  orderId: number;
  contractId: number;
  onClose(): void;
  onAdded(): void;
}

export const AddTasksDialog: React.FC<AddTasksDialogProps> = ({ orderId, contractId, onClose, onAdded }) => {
  const [tasks, setTasks] = useState<AvailableTaskView[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<number[]>([]);
  const [saving, setSaving] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [problems, setProblems] = useState<TaskProblem[]>([]);

  useEffect(() => {
    let cancelled = false;
    realizationService
      .availableTasks(contractId)
      .then(data => {
        if (!cancelled) setTasks(data);
      })
      .catch(err => {
        if (!cancelled) setLoadError(apiErrorMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, [contractId]);

  const visibleTasks = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!tasks) return [];
    if (!query) return tasks;
    return tasks.filter(
      task => task.taskNumber.toLowerCase().includes(query) || task.title.toLowerCase().includes(query),
    );
  }, [tasks, search]);

  const toggle = (taskId: number) => {
    setSelected(current => (current.includes(taskId) ? current.filter(id => id !== taskId) : [...current, taskId]));
  };

  const handleSubmit = async () => {
    if (selected.length === 0 || saving) return;
    setSaving(true);
    setSubmitError(null);
    setProblems([]);
    try {
      await realizationService.addTasks(orderId, selected);
      onAdded();
    } catch (err) {
      setSubmitError(apiErrorMessage(err));
      setProblems(apiErrorProblems(err));
      setSaving(false);
    }
  };

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-labelledby="add-tasks-title">
      <div className="realization-dialog">
        <h2 id="add-tasks-title">Dodaj zadania</h2>

        <div className="realization-form">
          <div className="realization-field">
            <label htmlFor="realization-task-search">Szukaj zadania</label>
            <input
              id="realization-task-search"
              type="search"
              value={search}
              onChange={event => setSearch(event.target.value)}
              placeholder="Numer lub nazwa zadania"
            />
          </div>

          {loadError && <p className="realization-error" role="alert">{loadError}</p>}
          {tasks === null && !loadError && <p>Wczytywanie zadań…</p>}
          {tasks !== null && tasks.length === 0 && <p>Brak zadań, które można dodać do zlecenia.</p>}

          <div className="realization-task-options">
            {visibleTasks.map(task => (
              <label key={task.taskId} className="realization-task-option">
                <input
                  type="checkbox"
                  checked={selected.includes(task.taskId)}
                  onChange={() => toggle(task.taskId)}
                />
                <span className="realization-task-option-body">
                  <span className="realization-card-title">{`${task.taskNumber} – ${task.title}`}</span>
                  <span className="realization-card-meta">Etap: {task.stageLabel}</span>
                  {task.missing.length > 0 && (
                    <span className="realization-card-meta realization-missing">
                      Czego brakuje: {task.missing.join('; ')}
                    </span>
                  )}
                </span>
              </label>
            ))}
          </div>

          {submitError && <div className="realization-error" role="alert">{submitError}</div>}
          {problems.length > 0 && (
            <div className="realization-task-section">
              <h4 className="realization-task-heading">Nie dodano:</h4>
              <ul className="realization-task-list realization-missing">
                {problems.map((item, index) => (
                  <li key={`${item.taskNumber ?? 'zadanie'}-${index}`}>
                    {`${item.taskNumber ?? 'Zadanie'}: ${item.problem}`}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="realization-form-actions">
            <button type="button" className="realization-btn" onClick={onClose} disabled={saving}>
              Anuluj
            </button>
            <button
              type="button"
              className="realization-btn realization-btn--primary"
              onClick={handleSubmit}
              disabled={selected.length === 0 || saving}
            >
              {saving ? 'Dodawanie…' : `Dodaj zaznaczone (${selected.length})`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
