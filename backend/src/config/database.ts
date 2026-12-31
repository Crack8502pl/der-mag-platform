// src/config/database.ts
import * as dotenv from 'dotenv';
dotenv.config();
// Konfiguracja połączenia z bazą danych PostgreSQL

import { DataSource } from 'typeorm';
import { TypeOrmLogger } from '../utils/typeormLogger';
import { User } from '../entities/User';
import { Role } from '../entities/Role';
import { Task } from '../entities/Task';
import { TaskType } from '../entities/TaskType';
import { BOMTemplate } from '../entities/BOMTemplate';
import { TaskMaterial } from '../entities/TaskMaterial';
import { Device } from '../entities/Device';
import { IPPool } from '../entities/IPPool';
import { ActivityTemplate } from '../entities/ActivityTemplate';
import { TaskActivity } from '../entities/TaskActivity';
import { QualityPhoto } from '../entities/QualityPhoto';
import { TaskAssignment } from '../entities/TaskAssignment';
import { TaskMetric } from '../entities/TaskMetric';
import { RefreshToken } from '../entities/RefreshToken';
import { MaterialStock } from '../entities/MaterialStock';
import { MaterialImportLog } from '../entities/MaterialImportLog';
// New workflow entities
import { Contract } from '../entities/Contract';
import { Subsystem } from '../entities/Subsystem';
import { NetworkPool } from '../entities/NetworkPool';
import { NetworkAllocation } from '../entities/NetworkAllocation';
import { DeviceIPAssignment } from '../entities/DeviceIPAssignment';
import { WorkflowBomTemplate } from '../entities/WorkflowBomTemplate';
import { WorkflowBomTemplateItem } from '../entities/WorkflowBomTemplateItem';
import { WorkflowGeneratedBom } from '../entities/WorkflowGeneratedBom';
import { WorkflowGeneratedBomItem } from '../entities/WorkflowGeneratedBomItem';
import { CompletionOrder } from '../entities/CompletionOrder';
import { CompletionItem } from '../entities/CompletionItem';
import { Pallet } from '../entities/Pallet';
import { PrefabricationTask } from '../entities/PrefabricationTask';
import { PrefabricationDevice } from '../entities/PrefabricationDevice';
import { BomTrigger } from '../entities/BomTrigger';
import { BomTriggerLog } from '../entities/BomTriggerLog';
import { SubsystemDocument } from '../entities/SubsystemDocument';
import { SubsystemTask } from '../entities/SubsystemTask';
// Warehouse Stock entities
import { WarehouseStock } from '../entities/WarehouseStock';
import { WarehouseStockHistory } from '../entities/WarehouseStockHistory';
import { WarehouseStockBomMapping } from '../entities/WarehouseStockBomMapping';
import { WarehouseStockWorkflowBomMapping } from '../entities/WarehouseStockWorkflowBomMapping';
import { SubsystemWarehouseStock } from '../entities/SubsystemWarehouseStock';
import { TaskWarehouseStock } from '../entities/TaskWarehouseStock';
import { WarehouseLocation } from '../entities/WarehouseLocation';
import { BomSubsystemTemplate } from '../entities/BomSubsystemTemplate';
import { BomSubsystemTemplateItem } from '../entities/BomSubsystemTemplateItem';
import { BomGroup } from '../entities/BomGroup';
// Missing entities
import { BomDependencyRule } from '../entities/BomDependencyRule';
// Template Dependency Rules
import { BomTemplateDependencyRule } from '../entities/BomTemplateDependencyRule';
import { BomTemplateDependencyRuleInput } from '../entities/BomTemplateDependencyRuleInput';
import { BomTemplateDependencyRuleCondition } from '../entities/BomTemplateDependencyRuleCondition';
import { Document } from '../entities/Document';
import { DocumentTemplate } from '../entities/DocumentTemplate';
import { MaterialImport } from '../entities/MaterialImport';
import { SystemConfig } from '../entities/SystemConfig';
import { NotificationSchedule } from '../entities/NotificationSchedule';
import { Notification } from '../entities/Notification';
import { ServiceTask } from '../entities/ServiceTask';
import { ServiceTaskActivity } from '../entities/ServiceTaskActivity';
import { Brigade } from '../entities/Brigade';
import { BrigadeMember } from '../entities/BrigadeMember';
// Task BOM infrastructure (Phase 1)
import { TaskGeneratedBom } from '../entities/TaskGeneratedBom';
import { TaskGeneratedBomItem } from '../entities/TaskGeneratedBomItem';
import { UserPreferences } from '../entities/UserPreferences';
import { PushSubscription } from '../entities/PushSubscription';
import { Photo } from '../entities/Photo';
import { PhotoAlbum } from '../entities/PhotoAlbum';
import { HoneypotLog } from '../entities/HoneypotLog';
import { UserSessionLog } from '../entities/UserSessionLog';
// Cars
import { Car } from '../entities/Car';
// Recorder and Disk Specifications
import { RecorderSpecification } from '../entities/RecorderSpecification';
import { DiskSpecification } from '../entities/DiskSpecification';
import { SlicanCentralSpecification } from '../entities/SlicanCentralSpecification';
import { SlicanLicenseSpecification } from '../entities/SlicanLicenseSpecification';
import { SlicanVoipSubscriberFormula } from '../entities/SlicanVoipSubscriberFormula';
// Wizard Drafts
import { WizardDraft } from '../entities/WizardDraft';
// Asset Management
import { Asset } from '../entities/Asset';
import { AssetTask } from '../entities/AssetTask';
import { AssetStatusHistory } from '../entities/AssetStatusHistory';
// Task Relationships
import { TaskRelationship } from '../entities/TaskRelationship';
// Network Topology
import { NetworkTopology } from '../entities/NetworkTopology.entity';
// Railway (PKP PLK)
import { RailwayLine } from '../entities/RailwayLine.entity';
import { RailwayStation } from '../entities/RailwayStation.entity';
import { RailwayCorridor } from '../entities/RailwayCorridor.entity';
import { RailwayCorridorSegment } from '../entities/RailwayCorridorSegment.entity';
import { WebhookConfig } from '../entities/WebhookConfig.entity';
import { EmailAutomationAuditLog } from '../entities/EmailAutomationAuditLog';
import { FormTemplate } from '../entities/FormTemplate';
import { FormTemplateVersion } from '../entities/FormTemplateVersion';
import { FormSection } from '../entities/FormSection';
import { FormFieldDefinition } from '../entities/FormFieldDefinition';
import { FormTrigger } from '../entities/FormTrigger';
import { FormAssignmentRule } from '../entities/FormAssignmentRule';
import { FormInstance } from '../entities/FormInstance';
import { FormFieldValue } from '../entities/FormFieldValue';
import { FormApproval } from '../entities/FormApproval';
import { DeviceInstallationWorkflow } from '../entities/DeviceInstallationWorkflow';
import { FormHeaderFooter } from '../entities/FormHeaderFooter';
// Realization entities
import { RealizationOrder } from '../modules/realization/entities/RealizationOrder';
import { RealizationOrderTask } from '../modules/realization/entities/RealizationOrderTask';
import { RealizationTypeSetting } from '../modules/realization/entities/RealizationTypeSetting';
import { RealizationScheduleEntry } from '../modules/realization/entities/RealizationScheduleEntry';
import { RealizationShortage } from '../modules/realization/entities/RealizationShortage';
import { RealizationShortageTask } from '../modules/realization/entities/RealizationShortageTask';
import { RealizationExtraWorkDay } from '../modules/realization/entities/RealizationExtraWorkDay';
// Migrations
import { InitialSchema1600000000000 } from '../migrations/1600000000000-InitialSchema';
import { AddBrigadeIdToTasks1714000000000 } from '../migrations/1714000000000-AddBrigadeIdToTasks';
import { BackfillWizardTaskMetadata1714080000000 } from '../migrations/1714080000000-BackfillWizardTaskMetadata';
import { CreateNetworkTopologies1777507200000 } from '../migrations/20260430_create_network_topologies';
import { AddDeletedAtToNetworkTopologies1777507200001 } from '../migrations/20260430_add_deleted_at_to_network_topologies';
import { AddRequiresGroundingToWarehouseStock1778630400000 } from '../migrations/20260513_add_requires_grounding_to_warehouse_stock';
import { CreateRailwayTables1778976000000 } from '../migrations/20260517_create_railway_tables';
import { CreateWebhookConfigs1778976000001 } from '../migrations/20260517_create_webhook_configs';
import { AddGpsToServiceTask1779574500000 } from '../migrations/1779574500000-AddGpsToServiceTask';
import { AddEmailAutomationSystemSetting1786060800000 } from '../migrations/20260807_add_email_automation_system_setting';
import { AddEmailAutomationPausedToUsers1786060800001 } from '../migrations/20260807_add_email_automation_paused_to_users';
import { AddEmailAutomationAuditTable1786060800002 } from '../migrations/20260807_add_email_automation_audit_table';
import { AddCompletedAtToTasks1787529600000 } from '../migrations/20260824_add_completed_at_to_tasks';
import { CreateFormChecklistEngine1790971200000 } from '../migrations/20261002_create_form_checklist_engine';
import { MigrateLegacyData1793318400000 } from '../migrations/1793318400000-MigrateLegacyData';
import { CreateDeviceInstallationWorkflows1793432400000 } from '../migrations/20261031_create_device_installation_workflows';
import { CreateFormHeaderFooters1793454000000 } from '../migrations/20261031_create_form_header_footers';
import { CreateFormAuditLogs1793454000001 } from '../migrations/20261031_create_form_audit_logs';
import { FormTimestampsWithTimeZone1793491800000 } from '../migrations/20261101_form_timestamps_with_time_zone';
import { CreateFunctionGroups1793553600000 } from '../migrations/20261101_create_function_groups';
import { FunctionGroup } from '../modules/function-groups/entities/FunctionGroup';
import { UserFunctionGroup } from '../modules/function-groups/entities/UserFunctionGroup';
import { CreateAutomation1793640000000 } from '../migrations/20261102_create_automation';
import { AutomationChain } from '../modules/automation/entities/AutomationChain';
import { AutomationRun } from '../modules/automation/entities/AutomationRun';
import { AutomationRunStep } from '../modules/automation/entities/AutomationRunStep';
import { CreateWorkflowDefinitions1793643600000 } from '../migrations/20261102_create_workflow_definitions';
import { WorkflowDefinition } from '../modules/workflow/entities/WorkflowDefinition';
import { WorkflowVersion } from '../modules/workflow/entities/WorkflowVersion';
import { WorkflowStep } from '../modules/workflow/entities/WorkflowStep';
import { WorkflowTransition } from '../modules/workflow/entities/WorkflowTransition';
import { WorkflowInstance } from '../modules/workflow/entities/WorkflowInstance';
import { WorkflowStepRun } from '../modules/workflow/entities/WorkflowStepRun';
import { CreateWorkflowInstances1793647200000 } from '../migrations/20261102_create_workflow_instances';
import { CreateRealizationOrders1798632000000 } from '../migrations/20261230_create_realization_orders';
import { CreateRealizationSchedule1798632000001 } from '../migrations/20261230_create_realization_schedule';
import { CreateRealizationShortages1798632000004 } from '../migrations/20261230_create_realization_shortages';
import { CreateRealizationExtraWorkDays1798632000005 } from '../migrations/20261231_create_realization_extra_work_days';
import { AddRealizationLateReportPermission1798632000006 } from '../migrations/20261231_add_realization_late_report_permission';
import { AddRailwayReferenceData1796040000000 } from '../migrations/20261130_add_railway_reference_data';

export const AppDataSource = new DataSource({
  type: 'postgres',
  host: process.env.DB_HOST || 'localhost',
  port: parseInt(process.env.DB_PORT || '5432'),
  username: process.env.DB_USER || 'dermag_user',
  password: process.env.DB_PASSWORD || 'change-me-in-production',
  database: process.env.DB_NAME || 'dermag_platform',
  synchronize: false,
  logging: process.env.NODE_ENV === 'development',
  logger: process.env.NODE_ENV === 'development' ? new TypeOrmLogger() : undefined,
  // Konfiguracja puli połączeń - rozwiązuje problem concurrent queries
  poolSize: 10, // Maksymalna liczba połączeń w puli
  extra: {
    // Konfiguracja pg pool
    max: 10,                        // Maksymalna liczba klientów w puli
    min: 2,                         // Minimalna liczba klientów
    idleTimeoutMillis: 30000,       // Czas bezczynności przed zamknięciem (30s)
    connectionTimeoutMillis: 5000,  // Timeout połączenia (5s)
    allowExitOnIdle: true,          // Pozwól na zakończenie procesu gdy pula jest bezczynna
  },
  entities: [
    User,
    Role,
    Task,
    TaskType,
    BOMTemplate,
    TaskMaterial,
    Device,
    IPPool,
    ActivityTemplate,
    TaskActivity,
    QualityPhoto,
    TaskAssignment,
    TaskMetric,
    RefreshToken,
    MaterialStock,
    MaterialImportLog,
    // New workflow entities
    Contract,
    Subsystem,
    NetworkPool,
    NetworkAllocation,
    DeviceIPAssignment,
    WorkflowBomTemplate,
    WorkflowBomTemplateItem,
    WorkflowGeneratedBom,
    WorkflowGeneratedBomItem,
    CompletionOrder,
    CompletionItem,
    Pallet,
    PrefabricationTask,
    PrefabricationDevice,
    BomTrigger,
    BomTriggerLog,
    SubsystemDocument,
    SubsystemTask,
    // Warehouse Stock entities
    WarehouseStock,
    WarehouseStockHistory,
    WarehouseStockBomMapping,
    WarehouseStockWorkflowBomMapping,
    SubsystemWarehouseStock,
    TaskWarehouseStock,
    WarehouseLocation,
    // BOM Subsystem Templates
    BomSubsystemTemplate,
    BomSubsystemTemplateItem,
    // BOM Groups
    BomGroup,
    // BOM Dependency Rules
    BomDependencyRule,
    // BOM Template Dependency Rules
    BomTemplateDependencyRule,
    BomTemplateDependencyRuleInput,
    BomTemplateDependencyRuleCondition,
    // Document Management
    Document,
    DocumentTemplate,
    // Material Import
    MaterialImport,
    // System Config
    SystemConfig,
    // Notification Schedules
    NotificationSchedule,
    Notification,
    // Service Tasks
    ServiceTask,
    ServiceTaskActivity,
    // Brigades
    Brigade,
    BrigadeMember,
    // Task BOM infrastructure (Phase 1)
    TaskGeneratedBom,
    TaskGeneratedBomItem,
    // User Preferences & Push Subscriptions
    UserPreferences,
    PushSubscription,
    Photo,
    PhotoAlbum,
    // Honeypot logs
    HoneypotLog,
    // User Session Logs
    UserSessionLog,
    // Cars
    Car,
    // Recorder and Disk Specifications
    RecorderSpecification,
    DiskSpecification,
    SlicanCentralSpecification,
    SlicanLicenseSpecification,
    SlicanVoipSubscriberFormula,
    // Wizard Drafts
    WizardDraft,
    // Asset Management
    Asset,
    AssetTask,
    AssetStatusHistory,
    // Task Relationships
    TaskRelationship,
    // Network Topology
    NetworkTopology,
    // Railway (PKP PLK)
    RailwayLine,
    RailwayStation,
    RailwayCorridor,
    RailwayCorridorSegment,
    WebhookConfig,
    EmailAutomationAuditLog,
    FormTemplate,
    FormTemplateVersion,
    FormSection,
    FormFieldDefinition,
    FormTrigger,
    FormAssignmentRule,
    FormInstance,
    FormFieldValue,
    FormApproval,
    FormHeaderFooter,
    DeviceInstallationWorkflow,
    FunctionGroup,
    UserFunctionGroup,
    AutomationChain,
    AutomationRun,
    AutomationRunStep,
    WorkflowDefinition,
    WorkflowVersion,
    WorkflowStep,
    WorkflowTransition,
    WorkflowInstance,
    WorkflowStepRun,
    RealizationOrder,
    RealizationOrderTask,
    RealizationTypeSetting,
    RealizationScheduleEntry,
    RealizationShortage,
    RealizationShortageTask,
    RealizationExtraWorkDay,
  ],
  subscribers: [],
  migrations: [
    InitialSchema1600000000000,
    AddBrigadeIdToTasks1714000000000,
    BackfillWizardTaskMetadata1714080000000,
    CreateNetworkTopologies1777507200000,
    AddDeletedAtToNetworkTopologies1777507200001,
    AddRequiresGroundingToWarehouseStock1778630400000,
    CreateRailwayTables1778976000000,
    CreateWebhookConfigs1778976000001,
    AddGpsToServiceTask1779574500000,
    AddEmailAutomationSystemSetting1786060800000,
    AddEmailAutomationPausedToUsers1786060800001,
    AddEmailAutomationAuditTable1786060800002,
    AddCompletedAtToTasks1787529600000,
    CreateFormChecklistEngine1790971200000,
    MigrateLegacyData1793318400000,
    CreateDeviceInstallationWorkflows1793432400000,
    CreateFormHeaderFooters1793454000000,
    CreateFormAuditLogs1793454000001,
    FormTimestampsWithTimeZone1793491800000,
    CreateFunctionGroups1793553600000,
    CreateAutomation1793640000000,
    CreateWorkflowDefinitions1793643600000,
    CreateWorkflowInstances1793647200000,
    CreateRealizationOrders1798632000000,
    CreateRealizationSchedule1798632000001,
    CreateRealizationShortages1798632000004,
    CreateRealizationExtraWorkDays1798632000005,
    AddRealizationLateReportPermission1798632000006,
    AddRailwayReferenceData1796040000000,
  ],
});

export const initializeDatabase = async (): Promise<void> => {
  try {
    await AppDataSource.initialize();
    console.log('✅ Połączono z bazą danych PostgreSQL');
    console.log(`📊 Pool size: ${AppDataSource.options.poolSize || 'default'}`);
  } catch (error) {
    console.error('❌ Błąd połączenia z bazą danych:', error);
    throw error;
  }
};
