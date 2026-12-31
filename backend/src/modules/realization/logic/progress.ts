import type { OrderTaskStatus } from '../contracts';

export interface TaskProgressInput { orderTaskStatus: OrderTaskStatus; activitiesTotal: number; activitiesCompleted: number; }
export interface TaskProgress { percent: number; noActivities: boolean; }

export const NO_ACTIVITIES_LABEL = 'Brak listy czynności';

export function computeTaskProgress(input: TaskProgressInput): TaskProgress {
  const total = Math.max(0, input.activitiesTotal);
  const noActivities = total <= 0;

  if (input.orderTaskStatus === 'ACCEPTED') {
    return { percent: 100, noActivities };
  }
  if (noActivities) {
    return { percent: 0, noActivities: true };
  }

  const completed = Math.min(Math.max(0, input.activitiesCompleted), total);
  const percent = Math.min(100, Math.max(0, Math.round((completed * 100) / total)));
  return { percent, noActivities: false };
}

export function computeOrderProgress(tasks: Array<{ orderTaskStatus: OrderTaskStatus; progress: TaskProgress }>): number {
  const active = tasks.filter(task => task.orderTaskStatus !== 'REMOVED');
  if (active.length === 0) {
    return 0;
  }
  const sum = active.reduce((acc, task) => acc + task.progress.percent, 0);
  return Math.round(sum / active.length);
}
