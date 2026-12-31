import { Request, Response, NextFunction, RequestHandler } from 'express';
import { EntityManager, SelectQueryBuilder } from 'typeorm';
import { AppDataSource } from '../config/database';
import { FormTemplate } from '../entities/FormTemplate';
import { FormTemplateVersion } from '../entities/FormTemplateVersion';
import { FormSection } from '../entities/FormSection';
import { FormFieldDefinition } from '../entities/FormFieldDefinition';
import { FormTrigger } from '../entities/FormTrigger';
import { FormAssignmentRule } from '../entities/FormAssignmentRule';
import { FormInstance } from '../entities/FormInstance';
import { FormFieldValue } from '../entities/FormFieldValue';
import { RolePermissions } from '../entities/Role';
import { FormDomainError, FormDomainErrorCode } from '../errors/FormDomainError';
import { FormTemplateService } from '../services/FormTemplateService';
import { FormInstanceService } from '../services/FormInstanceService';
import { FormApprovalService } from '../services/FormApprovalService';
import { DeviceInstallationWorkflowService } from '../services/DeviceInstallationWorkflowService';
import { ForbiddenError } from '../utils/AppError';
import { FormHeaderFooterService, FormBrandingInput } from '../services/FormHeaderFooterService';
import { FormInstancePdfService } from '../services/FormInstancePdfService';
import { warsawDay } from '../utils/warsawDay';

const statusByCode: Record<FormDomainErrorCode, number> = {
  TEMPLATE_NOT_FOUND: 404, VERSION_NOT_FOUND: 404, INSTANCE_NOT_FOUND: 404,
  VERSION_NOT_DRAFT: 409, VERSION_NOT_PUBLISHED: 409, DRAFT_ALREADY_EXISTS: 409,
  INVALID_INSTANCE_STATUS: 409, INVALID_DEFINITION: 400, INVALID_RESPONSES: 400,
  INVALID_ASSIGNMENT: 400,
  INVALID_INSTANCE_CONTEXT: 400,
  INVALID_INSTALLATION_WORKFLOW: 409,
  REJECTION_COMMENT_REQUIRED: 400,
  OVERRIDE_COMMENT_REQUIRED: 400,
};

const permissions = (req: Request): RolePermissions => req.user!.permissions;

function polishFormErrorMessage(error: FormDomainError): string {
  const readonlyField = error.message.match(/System data field ([A-Za-z0-9_-]+) is read-only/i);
  if (readonlyField) return `Pole ${readonlyField[1]} jest tylko do odczytu.`;

  const numericBounds = error.message.match(/Invalid numeric bounds on ([A-Za-z0-9_-]+)/i);
  if (numericBounds) return `Sprawdź zakres liczbowy pola „${numericBounds[1]}”.`;
  const invalidSource = error.message.match(/Invalid system data source or mode on ([A-Za-z0-9_-]+)/i);
  if (invalidSource) return `Wybierz prawidłowe źródło danych systemowych dla pola „${invalidSource[1]}”.`;
  const invalidBom = error.message.match(/Invalid BOM table options on ([A-Za-z0-9_-]+)/i);
  if (invalidBom) return `Sprawdź ustawienia tabeli BOM w polu „${invalidBom[1]}”.`;
  if (/[ąćęłńóśźż]/i.test(error.message)) return error.message;

  const messages: Record<FormDomainErrorCode, string> = {
    TEMPLATE_NOT_FOUND: 'Nie znaleziono szablonu formularza.',
    VERSION_NOT_FOUND: 'Nie znaleziono wersji formularza.',
    INSTANCE_NOT_FOUND: 'Nie znaleziono instancji formularza.',
    VERSION_NOT_DRAFT: 'Można edytować tylko wersję roboczą.',
    VERSION_NOT_PUBLISHED: 'Ta operacja wymaga opublikowanej wersji formularza.',
    DRAFT_ALREADY_EXISTS: 'Istnieje już wersja robocza tego formularza.',
    INVALID_DEFINITION: 'Definicja formularza zawiera nieprawidłowe dane.',
    INVALID_RESPONSES: 'Odpowiedzi formularza zawierają nieprawidłowe wartości.',
    INVALID_ASSIGNMENT: 'Reguła przypisania jest nieprawidłowa.',
    INVALID_INSTANCE_CONTEXT: 'Nie można połączyć formularza z wybranym zadaniem lub innym elementem.',
    INVALID_INSTANCE_STATUS: 'Nie można wykonać tej operacji przy aktualnym statusie formularza.',
    INVALID_INSTALLATION_WORKFLOW: 'Nie można wykonać tej operacji na tym etapie instalacji.',
    REJECTION_COMMENT_REQUIRED: 'Przed odrzuceniem formularza dodaj komentarz.',
    OVERRIDE_COMMENT_REQUIRED: 'Przed nadpisaniem wyniku dodaj komentarz.',
  };
  return messages[error.code];
}

export function polishFormErrorDetails(details?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!details || !Array.isArray(details.errors)) return details;
  const translations: Record<string, string> = {
    'is required': 'to pole jest wymagane',
    'must be a string': 'musi być tekstem',
    'must be a finite number': 'musi być poprawną liczbą',
    'must be a boolean': 'musi mieć wartość tak albo nie',
    'must be a list of strings': 'musi być listą tekstów',
    'must be PASS or FAIL': 'musi mieć wartość OK albo Nie OK',
    'installed items require an installed quantity greater than zero': 'dla zamontowanej pozycji podaj ilość większą od zera',
    'an installation note is required when installed quantity exceeds the plan': 'przy ilości większej od planu dodaj uwagę',
    'BOM item identities cannot be changed': 'nie można zmieniać pozycji BOM',
    'FAIL blocks completion': 'odpowiedź „Nie OK” uniemożliwia ukończenie formularza',
  };
  return {
    ...details,
    errors: details.errors.map((item: unknown) => {
      if (typeof item !== 'string') return item;
      const match = item.match(/^([^:]+): (.*)$/);
      const field = match?.[1];
      const message = match?.[2] ?? item;
      const plannedQuantityChanged = message === 'BOM item plannedQty cannot be changed';
      const translated = plannedQuantityChanged
        ? 'nie można zmieniać planowanej ilości pozycji BOM'
        : translations[message] || message;
      return field ? `${field}: ${translated}` : translated;
    }),
  };
}

// Identical SQL predicate for paginated lists and individual-record reads/mutations.
export function scopeFormInstances(query: SelectQueryBuilder<FormInstance>, req: Request): SelectQueryBuilder<FormInstance> {
  const grants = permissions(req);
  if (grants.all === true || grants.forms?.readAll === true) return query;
  return query.andWhere(`(
    instance.createdById = :actorId OR instance.assignedUserId = :actorId OR
    EXISTS (SELECT 1 FROM brigade_members member
      WHERE member.brigade_id = instance.assigned_team_id AND member.user_id = :actorId
        AND member.active = TRUE AND member.valid_from <= :membershipDay
        AND (member.valid_to IS NULL OR member.valid_to >= :membershipDay))
    OR EXISTS (
      SELECT 1 FROM workflow_step_runs workflow_run
      JOIN workflow_instances workflow_instance ON workflow_instance.id = workflow_run.instance_id
      JOIN users workflow_user ON workflow_user.id = :actorId AND workflow_user.active = TRUE
      WHERE workflow_run.form_instance_id = instance.id
        AND workflow_run.outcome IS NULL
        AND workflow_instance.status = 'RUNNING'
        AND workflow_instance.current_step_run_id = workflow_run.id
        AND (
          (workflow_run.assigned_group_type = 'ROLE' AND workflow_run.assigned_group_ref = workflow_user.role_id::text)
          OR (workflow_run.assigned_group_type = 'FUNCTION_GROUP' AND EXISTS (
            SELECT 1 FROM user_function_groups membership
            JOIN function_groups function_group ON function_group.id = membership.function_group_id
            WHERE membership.user_id = :actorId AND function_group.active = TRUE
              AND function_group.key = workflow_run.assigned_group_ref
              AND membership.valid_from <= NOW() AND (membership.valid_to IS NULL OR membership.valid_to > NOW())
          ))
        )
    )
  )`, { actorId: req.userId, membershipDay: warsawDay() });
}

export class FormsController {
  private readonly templates = new FormTemplateService();
  private readonly instances = new FormInstanceService();
  private readonly approvals = new FormApprovalService();
  private readonly installationWorkflows = new DeviceInstallationWorkflowService();
  private readonly branding = new FormHeaderFooterService();
  private readonly pdf = new FormInstancePdfService();

  private sendFormError(res: Response, error: FormDomainError): void {
    res.status(statusByCode[error.code]).json({
      success: false,
      message: polishFormErrorMessage(error),
      code: error.code,
      details: polishFormErrorDetails(error.details),
    });
  }

  private handler(operation: (req: Request) => Promise<unknown>, status = 200): RequestHandler {
    return async (req: Request, res: Response, next: NextFunction) => {
      try {
        const data = await operation(req);
        res.status(status).json({ success: true, message: 'OK', data });
      } catch (error) {
        if (error instanceof FormDomainError) {
          this.sendFormError(res, error);
          return;
        }
        next(error);
      }
    };
  }

  private async template(id: number): Promise<FormTemplate> {
    const template = await AppDataSource.getRepository(FormTemplate).findOne({ where: { id } });
    if (!template) throw new FormDomainError('TEMPLATE_NOT_FOUND', 'Form template was not found');
    return template;
  }

  private brandingInput(body: Record<string, unknown>): FormBrandingInput {
    const allowed = new Set(['name', 'kind', 'mode', 'heightMm', 'isDefault', 'layout']);
    if (Object.keys(body).some(key => !allowed.has(key))) {
      throw new FormDomainError('INVALID_DEFINITION', 'Żądanie zawiera nieobsługiwane pola.');
    }
    let layout = body.layout as FormBrandingInput['layout'];
    if (typeof layout === 'string') {
      try {
        layout = JSON.parse(layout) as FormBrandingInput['layout'];
      } catch {
        throw new FormDomainError('INVALID_DEFINITION', 'Układ brandingu zawiera nieprawidłowy JSON.');
      }
    }
    const heightMm = typeof body.heightMm === 'number' ? body.heightMm : Number(body.heightMm);
    const isDefault = body.isDefault === true || body.isDefault === 'true'
      ? true
      : body.isDefault === false || body.isDefault === 'false'
        ? false
        : body.isDefault as boolean;
    return {
      name: body.name as string,
      kind: body.kind as FormBrandingInput['kind'],
      mode: body.mode as FormBrandingInput['mode'],
      heightMm,
      isDefault,
      layout: layout as FormBrandingInput['layout'],
    };
  }

  private async version(id: number): Promise<FormTemplateVersion> {
    const version = await AppDataSource.getRepository(FormTemplateVersion).findOne({ where: { id } });
    if (!version) throw new FormDomainError('VERSION_NOT_FOUND', 'Form version was not found');
    return version;
  }

  private async scopedInstance(req: Request, manager?: EntityManager, id = Number(req.params.id)): Promise<FormInstance> {
    const repository = manager ? manager.getRepository(FormInstance) : AppDataSource.getRepository(FormInstance);
    const query = repository.createQueryBuilder('instance');
    const instance = await scopeFormInstances(query, req).andWhere('instance.id = :id', { id }).getOne();
    if (!instance) throw new FormDomainError('INSTANCE_NOT_FOUND', 'Form instance was not found');
    return instance;
  }

  listTemplates = this.handler(async req => {
    const [items, total] = await AppDataSource.getRepository(FormTemplate).findAndCount({
      order: { id: 'DESC' }, skip: (Number(req.query.page) - 1) * Number(req.query.limit), take: Number(req.query.limit),
    });
    return { items, total, page: Number(req.query.page), limit: Number(req.query.limit) };
  });

  createTemplate = this.handler(req => this.templates.createTemplate(req.body, req.userId!), 201);
  getTemplate = this.handler(req => this.template(Number(req.params.id)));

  listBranding = this.handler(() => this.branding.list());
  createBranding = this.handler(req => this.branding.create(
    this.brandingInput(req.body), req.userId!, req.file,
  ), 201);
  updateBranding = this.handler(req => this.branding.update(
    Number(req.params.id), this.brandingInput(req.body), req.userId!, req.file,
  ));
  deleteBranding = this.handler(async req => {
    await this.branding.delete(Number(req.params.id), req.userId!);
    return { deleted: true };
  });
  uploadBrandingLogo = this.handler(req => {
    if (!req.file) throw new FormDomainError('INVALID_DEFINITION', 'Wybierz plik logo.');
    return this.branding.uploadLogo(req.file);
  }, 201);

  getBrandingFile: RequestHandler = async (req, res, next) => {
    try {
      const file = await this.branding.getStoredFile(Number(req.params.id));
      res.setHeader('Content-Type', file.mime);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Disposition', 'inline');
      res.sendFile(file.path, error => { if (error) next(error); });
    } catch (error) {
      if (error instanceof FormDomainError) {
        this.sendFormError(res, error);
        return;
      }
      next(error);
    }
  };

  getBrandingLogo: RequestHandler = async (req, res, next) => {
    try {
      const file = await this.branding.getLogoFile(req.params.fileName);
      res.setHeader('Content-Type', file.mime);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Disposition', 'inline');
      res.sendFile(file.path, error => { if (error) next(error); });
    } catch (error) {
      if (error instanceof FormDomainError) {
        this.sendFormError(res, error);
        return;
      }
      next(error);
    }
  };

  getBrandingSnapshotFile: RequestHandler = async (req, res, next) => {
    try {
      const file = await this.branding.getSnapshotFile(req.params.fileName);
      res.setHeader('Content-Type', file.mime);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Disposition', 'inline');
      res.sendFile(file.path, error => { if (error) next(error); });
    } catch (error) {
      if (error instanceof FormDomainError) {
        this.sendFormError(res, error);
        return;
      }
      next(error);
    }
  };

  listVersions = this.handler(async req => {
    const templateId = Number(req.params.id);
    await this.template(templateId);
    const [items, total] = await AppDataSource.getRepository(FormTemplateVersion).findAndCount({
      where: { templateId }, order: { version: 'DESC' },
      skip: (Number(req.query.page) - 1) * Number(req.query.limit), take: Number(req.query.limit),
    });
    return { items, total, page: Number(req.query.page), limit: Number(req.query.limit) };
  });

  createDraft = this.handler(req => this.templates.createDraft(Number(req.params.id), req.userId!), 201);

  previewVersion = this.handler(req => this.instances.previewVersion(
    Number(req.params.id), req.body.taskId, req.userId!,
  ));

  getVersion = this.handler(async req => {
    const version = await this.version(Number(req.params.id));
    const where = { templateVersionId: version.id };
    const [sections, fields, triggers, assignmentRules, headerSnapshot, footerSnapshot] = await Promise.all([
      AppDataSource.getRepository(FormSection).find({ where, order: { sortOrder: 'ASC', id: 'ASC' } }),
      AppDataSource.getRepository(FormFieldDefinition).find({ where, order: { sortOrder: 'ASC', id: 'ASC' } }),
      AppDataSource.getRepository(FormTrigger).find({ where, order: { id: 'ASC' } }),
      AppDataSource.getRepository(FormAssignmentRule).find({ where, order: { priority: 'ASC', id: 'ASC' } }),
      this.branding.getVersionBranding(version, 'HEADER'),
      this.branding.getVersionBranding(version, 'FOOTER'),
    ]);
    return { ...version, headerSnapshot, footerSnapshot, sections, fields, triggers, assignmentRules };
  });

  updateDraft = this.handler(req => this.templates.updateDraft(Number(req.params.id), req.body, req.userId!));
  publish = this.handler(req => this.templates.publishVersion(Number(req.params.id), req.userId!));
  nextVersion = this.handler(req => this.templates.createNextVersion(Number(req.params.id), req.userId!), 201);

  listAssignmentRules = this.handler(async req => {
    const version = await this.version(Number(req.params.id));
    return AppDataSource.getRepository(FormAssignmentRule).find({
      where: { templateVersionId: version.id }, order: { priority: 'ASC', id: 'ASC' },
    });
  });

  // forms.assign is deliberately a cross-record privilege, independent of instance ownership.
  replaceAssignmentRules = this.handler(req => this.templates.replaceAssignmentRules(
    Number(req.params.id), req.body.rules, req.userId!,
  ));

  listInstances = this.handler(async req => {
    const query = AppDataSource.getRepository(FormInstance).createQueryBuilder('instance');
    const [items, total] = await scopeFormInstances(query, req).orderBy('instance.id', 'DESC')
      .skip((Number(req.query.page) - 1) * Number(req.query.limit)).take(Number(req.query.limit)).getManyAndCount();
    return { items, total, page: Number(req.query.page), limit: Number(req.query.limit) };
  });

  createInstance = this.handler(async req => {
    const grants = permissions(req);
    const input = req.body;
    const contexts = ['contractId', 'taskId', 'subsystemTaskId', 'objectId', 'deviceId', 'bomItemId', 'workflowBomItemId'];
    const needsAssign = contexts.some(key => input[key] !== undefined)
      || input.assignedTeamId !== undefined
      || (input.assignedUserId !== undefined && input.assignedUserId !== req.userId);
    // Without a reusable context ACL, only assign/all may link domain records or other assignees.
    if (needsAssign && grants.all !== true && grants.forms?.assign !== true) {
      throw new ForbiddenError('Linking contexts or other assignees requires forms.assign');
    }
    return this.instances.createInstance({ ...input, assignedUserId: input.assignedUserId ?? req.userId! }, req.userId!);
  }, 201);

  getInstance = this.handler(req => this.scopedInstance(req));

  getInstancePdf: RequestHandler = async (req, res, next) => {
    try {
      const instanceId = Number(req.params.id);
      const pdf = await this.pdf.generate(instanceId, async (manager, instance) => {
        await this.scopedInstance(req, manager, instance.id);
      });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="formularz-${instanceId}.pdf"`);
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(pdf);
    } catch (error) {
      if (error instanceof FormDomainError) {
        this.sendFormError(res, error);
        return;
      }
      next(error);
    }
  };

  // Like rule management, instance reassignment is a cross-record forms.assign privilege.
  assignInstance = this.handler(req => this.instances.assignInstance(Number(req.params.id), req.body, req.userId!));

  getValues = this.handler(async req => {
    const instance = await this.scopedInstance(req);
    return AppDataSource.getRepository(FormFieldValue).find({ where: { instanceId: instance.id }, order: { id: 'ASC' } });
  });

  // Authorize through the transaction manager while the row lock serializes reassignment.
  updateValues = this.handler(req => this.instances.saveResponses(
    Number(req.params.id), req.body.responses, req.userId!,
    async (manager, instance) => { await this.scopedInstance(req, manager, instance.id); },
  ));

  refreshData = this.handler(req => this.instances.refreshData(
    Number(req.params.id),
    req.userId!,
    async (manager, instance) => { await this.scopedInstance(req, manager, instance.id); },
  ));

  complete = this.handler(req => this.instances.complete(
    Number(req.params.id), req.userId!,
    async (manager, instance) => { await this.scopedInstance(req, manager, instance.id); },
  ));

  // forms.approve permits decisions across records; the service enforces submitted state.
  approve = this.handler(req => this.approvals.approve(Number(req.params.id), req.userId!, req.body.comment, { override: req.body.override === true }));
  reject = this.handler(req => this.approvals.reject(Number(req.params.id), req.userId!, req.body.comment));

  getInstallationWorkflow = this.handler(async req => {
    const workflow = await this.installationWorkflows.getWorkflow(Number(req.params.id));
    await this.scopedInstance(req, undefined, workflow.preconfigurationInstanceId);
    return workflow;
  });

  recordInstallationReadiness = this.handler(async req => {
    return this.installationWorkflows.recordReadiness(
      req.body.preconfigurationInstanceId,
      req.userId!,
      async (manager, instance) => { await this.scopedInstance(req, manager, instance.id); },
    );
  }, 201);

  recordFieldInstallation = this.handler(req => this.installationWorkflows.recordInstallation(
    Number(req.params.id),
    req.body.taskId,
    req.body.installationInstanceId,
    req.userId!,
    async (manager, workflow) => {
      await this.scopedInstance(req, manager, workflow.preconfigurationInstanceId);
      await this.scopedInstance(req, manager, req.body.installationInstanceId);
    },
  ));

  recordPostInstallationVerification = this.handler(req => this.installationWorkflows.recordVerification(
    Number(req.params.id),
    req.body.verificationInstanceId,
    req.userId!,
    async (manager, workflow) => {
      await this.scopedInstance(req, manager, workflow.preconfigurationInstanceId);
      await this.scopedInstance(req, manager, req.body.verificationInstanceId);
    },
  ));

  commissionDevice = this.handler(req => this.installationWorkflows.commission(
    Number(req.params.id),
    req.userId!,
    async (manager, workflow) => {
      await this.scopedInstance(req, manager, workflow.preconfigurationInstanceId);
      if (workflow.verificationInstanceId !== null) {
        await this.scopedInstance(req, manager, workflow.verificationInstanceId);
      }
    },
  ));
}
