/* eslint-disable @typescript-eslint/no-explicit-any */
// src/types/permissions.types.ts
// Types for granular permissions matching backend RolePermissions structure
// 15 modules, 27 actions

export interface DashboardPermissions {
  read?: boolean;
}

export interface ContractPermissions {
  read?: boolean;
  create?: boolean;
  update?: boolean;
  delete?: boolean;
  approve?: boolean;
  import?: boolean;
}

export interface SubsystemPermissions {
  read?: boolean;
  create?: boolean;
  update?: boolean;
  delete?: boolean;
  generateBom?: boolean;
  allocateNetwork?: boolean;
}

export interface TaskPermissions {
  read?: boolean;
  create?: boolean | string; // true | 'SERWIS' (conditional: coordinator can only create SERWIS tasks)
  update?: boolean | string; // true | 'OWN' (conditional: worker can only edit own tasks)
  delete?: boolean;
  assign?: boolean;
}

export interface CompletionPermissions {
  read?: boolean;
  scan?: boolean;
  assignPallet?: boolean;
  reportMissing?: boolean;
  decideContinue?: boolean;
  complete?: boolean;
}

export interface PrefabricationPermissions {
  read?: boolean;
  receiveOrder?: boolean;
  configure?: boolean;
  verify?: boolean;
  assignSerial?: boolean;
  complete?: boolean;
}

export interface RealizationPermissions {
  read?: boolean;
  plan?: boolean;
  execute?: boolean;
  verifyTime?: boolean;
  settings?: boolean;
  report?: boolean;
  lateReport?: boolean;
}

export interface NetworkPermissions {
  read?: boolean;
  createPool?: boolean;
  updatePool?: boolean;
  deletePool?: boolean;
  allocate?: boolean;
  viewMatrix?: boolean;
}

export interface BOMPermissions {
  read?: boolean;
  create?: boolean;
  update?: boolean;
  delete?: boolean;
}

export interface DevicePermissions {
  read?: boolean;
  create?: boolean;
  update?: boolean;
  verify?: boolean;
}

export interface UserPermissions {
  read?: boolean;
  create?: boolean;
  update?: boolean;
  delete?: boolean;
}

export interface ReportPermissions {
  read?: boolean;
  create?: boolean;
  export?: boolean;
}

export interface SettingsPermissions {
  read?: boolean;
  update?: boolean;
}

export interface PhotoPermissions {
  read?: boolean;
  create?: boolean;
  approve?: boolean;
}

export interface DocumentPermissions {
  read?: boolean;
  create?: boolean;
  delete?: boolean;
}

export interface NotificationPermissions {
  receiveAlerts?: boolean;
  sendManual?: boolean;
  configureTriggers?: boolean;
}

export interface WarehouseStockPermissions {
  read?: boolean;
  create?: boolean;
  update?: boolean;
  delete?: boolean;
  manage_locations?: boolean;
  adjust_stock?: boolean;
  view_history?: boolean;
  view_prices?: boolean;
  export?: boolean;
  import?: boolean;
  reserve_stock?: boolean;
  release_stock?: boolean;
  auto_assign?: boolean;
  scan_material?: boolean;
}

export interface BrigadePermissions {
  read?: boolean;
  create?: boolean;
  update?: boolean;
  delete?: boolean;
  assignMembers?: boolean;
  viewMembers?: boolean;
}

export interface CarsPermissions {
  read?: boolean;
  update?: boolean;
}

export interface AssetPermissions {
  read?: boolean;
  create?: boolean;
  update?: boolean;
  delete?: boolean;
}

export interface FormsPermissions {
  read?: boolean;
  create?: boolean;
  update?: boolean;
  publish?: boolean;
  complete?: boolean;
  approve?: boolean;
  assign?: boolean;
  readAll?: boolean;
}

export interface MapPermissions {
  read?: boolean;
  viewAll?: boolean;
}

export interface AutomationPermissions {
  read?: boolean;
  build?: boolean;
  run?: boolean;
}

export interface WorkflowPermissions {
  read?: boolean;
  build?: boolean;
}

export interface RolePermissions {
  all?: boolean; // Admin - pełny dostęp
  dashboard?: DashboardPermissions;
  contracts?: ContractPermissions;
  subsystems?: SubsystemPermissions;
  tasks?: TaskPermissions;
  completion?: CompletionPermissions;
  prefabrication?: PrefabricationPermissions;
  realization?: RealizationPermissions;
  network?: NetworkPermissions;
  bom?: BOMPermissions;
  devices?: DevicePermissions;
  users?: UserPermissions;
  reports?: ReportPermissions;
  settings?: SettingsPermissions;
  photos?: PhotoPermissions;
  documents?: DocumentPermissions;
  notifications?: NotificationPermissions;
  warehouse_stock?: WarehouseStockPermissions;
  brigades?: BrigadePermissions;
  cars?: CarsPermissions;
  assets?: AssetPermissions;
  forms?: FormsPermissions;
  map?: MapPermissions;
  automation?: AutomationPermissions;
  workflow?: WorkflowPermissions;
  [key: string]: any;
}

export type PermissionModule = 
  | 'all' 
  | 'dashboard'
  | 'contracts' 
  | 'subsystems' 
  | 'tasks'
  | 'completion'
  | 'prefabrication'
  | 'realization'
  | 'network'
  | 'bom'
  | 'devices'
  | 'users'
  | 'reports'
  | 'settings'
  | 'photos'
  | 'documents'
  | 'notifications'
  | 'warehouse_stock'
  | 'brigades'
  | 'cars'
  | 'assets'
  | 'forms'
  | 'map'
  | 'automation'
  | 'workflow';

export type PermissionAction = 
  | 'read'
  | 'create'
  | 'update'
  | 'delete'
  | 'approve'
  | 'assign'
  | 'scan'
  | 'export'
  | 'import'
  | 'verify'
  | 'configure'
  | 'complete'
  | 'viewMatrix'
  | 'allocate'
  | 'generateBom'
  | 'receiveAlerts'
  | 'sendManual'
  | 'allocateNetwork'
  | 'assignPallet'
  | 'assignSerial'
  | 'configureTriggers'
  | 'createPool'
  | 'decideContinue'
  | 'deletePool'
  | 'receiveOrder'
  | 'publish'
  | 'readAll'
  | 'reportMissing'
  | 'updatePool'
  | 'viewAll'
  | 'access'; // Used for admin-only routes with module: 'all'
