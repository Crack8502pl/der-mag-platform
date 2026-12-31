import type { RolePermissions } from '../../../entities/Role';

/** D-6: pracownik widzi tylko zlecenia swojej brygady. */
export function isBrigadeRestricted(permissions: RolePermissions): boolean {
  return !permissions.all && Boolean(permissions.realization?.execute) && !permissions.realization?.plan;
}
