// tests/unit/services/DatabaseSeeder.test.ts
import { DatabaseSeeder } from '../../../src/services/DatabaseSeeder';
import { AppDataSource } from '../../../src/config/database';
import { Role } from '../../../src/entities/Role';
import { User } from '../../../src/entities/User';
import { TaskType } from '../../../src/entities/TaskType';
import { FunctionGroup } from '../../../src/modules/function-groups/entities/FunctionGroup';
import bcrypt from 'bcrypt';

// Mock dependencies
jest.mock('../../../src/config/database', () => ({
  AppDataSource: {
    getRepository: jest.fn(),
  },
}));

jest.mock('bcrypt', () => ({
  hash: jest.fn(),
}));

// Dane kolejowe mają własny seed; tutaj nie są testowane.
jest.mock('../../../src/seeds/RailwayReferenceDataSeed', () => ({
  RailwayReferenceDataSeed: { seed: jest.fn().mockResolvedValue(undefined) },
}));

describe('DatabaseSeeder', () => {
  let mockRoleRepository: any;
  let mockUserRepository: any;
  let mockTaskTypeRepository: any;

  beforeEach(() => {
    const rolesByName = new Map<string, any>();
    const usersByUsername = new Map<string, any>();
    const taskTypesByCode = new Map<string, any>();

    // Mock console to avoid cluttering test output
    jest.spyOn(console, 'log').mockImplementation();

    // Create mock repositories
    mockRoleRepository = {
      count: jest.fn(),
      create: jest.fn((data) => data),
      save: jest.fn((data) => {
        const saved = { id: rolesByName.size + 1, ...data };
        rolesByName.set(data.name, saved);
        return Promise.resolve(saved);
      }),
      findOne: jest.fn(({ where }: any) => Promise.resolve(rolesByName.get(where.name) ?? null)),
    };

    mockUserRepository = {
      create: jest.fn((data) => data),
      save: jest.fn((data) => {
        const saved = { id: usersByUsername.size + 1, ...data };
        usersByUsername.set(data.username, saved);
        return Promise.resolve(saved);
      }),
      findOne: jest.fn(({ where }: any) => Promise.resolve(usersByUsername.get(where.username) ?? null)),
    };

    mockTaskTypeRepository = {
      create: jest.fn((data) => data),
      save: jest.fn((data) => {
        const saved = { id: taskTypesByCode.size + 1, ...data };
        taskTypesByCode.set(data.code, saved);
        return Promise.resolve(saved);
      }),
      findOne: jest.fn(({ where }: any) => Promise.resolve(taskTypesByCode.get(where.code) ?? null)),
    };

    (AppDataSource.getRepository as jest.Mock).mockImplementation((entity: any) => {
      if (entity === Role || entity?.name === 'Role') return mockRoleRepository;
      if (entity === User || entity?.name === 'User') return mockUserRepository;
      if (entity === TaskType || entity?.name === 'TaskType') return mockTaskTypeRepository;
      return {
        count: jest.fn().mockResolvedValue(1),
        create: jest.fn((d: any) => d),
        save: jest.fn((d: any) => Promise.resolve(d)),
        find: jest.fn().mockResolvedValue([]),
        findOne: jest.fn().mockResolvedValue(null),
      };
    });
    (AppDataSource as any).transaction = jest.fn((callback: (manager: any) => unknown) => callback({
      getRepository: AppDataSource.getRepository,
      query: jest.fn().mockResolvedValue(undefined),
    }));
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('seed', () => {
    it('should seed missing data when some roles already exist', async () => {
      mockRoleRepository.findOne.mockImplementation(({ where }: any) =>
        Promise.resolve(where.name === 'admin' ? { id: 1, name: 'admin' } : null)
      );
      (bcrypt.hash as jest.Mock).mockResolvedValue('hashedPassword123');

      await DatabaseSeeder.seed();

      expect(mockRoleRepository.save).toHaveBeenCalledTimes(9);
      expect(mockTaskTypeRepository.save).toHaveBeenCalledTimes(13);
      expect(mockUserRepository.save).toHaveBeenCalledTimes(1);
    });

    it('should leave existing task types and admin untouched while seeding missing records', async () => {
      mockRoleRepository.findOne.mockImplementation(({ where }: any) =>
        Promise.resolve(where.name === 'admin' ? { id: 1, name: 'admin' } : null)
      );
      mockTaskTypeRepository.findOne.mockImplementation(({ where }: any) =>
        Promise.resolve(where.code === 'SMW' ? { id: 1, code: 'SMW' } : null)
      );
      mockUserRepository.findOne.mockResolvedValue({ id: 1, username: 'admin' });

      await DatabaseSeeder.seed();

      expect(mockRoleRepository.save).toHaveBeenCalledTimes(9);
      expect(mockTaskTypeRepository.save).toHaveBeenCalledTimes(12);
      expect(mockUserRepository.save).not.toHaveBeenCalled();
      expect(bcrypt.hash).not.toHaveBeenCalled();
    });

    it('should seed all data when database is empty', async () => {
      mockRoleRepository.count.mockResolvedValue(0);
      (bcrypt.hash as jest.Mock).mockResolvedValue('hashedPassword123');

      await DatabaseSeeder.seed();

      // Verify roles were seeded (10 roles)
      expect(mockRoleRepository.save).toHaveBeenCalledTimes(10);
      expect(mockRoleRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'admin' })
      );

      // Verify task types were seeded
      expect(mockTaskTypeRepository.save).toHaveBeenCalledTimes(13);
      expect(mockTaskTypeRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'SERWIS' })
      );

      // Verify admin user was seeded
      expect(mockUserRepository.save).toHaveBeenCalledTimes(1);
      expect(mockUserRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({
          username: 'admin',
          email: 'r.krakowski@der-mag.pl',
          firstName: 'Administrator',
          lastName: 'Systemu',
          forcePasswordChange: true,
        })
      );

      expect(console.log).toHaveBeenCalledWith(expect.stringContaining('Seedowanie zakończone'));
    });

    it('should use ADMIN_EMAIL from environment if set', async () => {
      const customEmail = 'custom@test.pl';
      process.env.ADMIN_EMAIL = customEmail;

      mockRoleRepository.count.mockResolvedValue(0);
      (bcrypt.hash as jest.Mock).mockResolvedValue('hashedPassword123');

      await DatabaseSeeder.seed();

      expect(mockUserRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({
          email: customEmail,
        })
      );

      delete process.env.ADMIN_EMAIL;
    });

    it('should seed function groups idempotently with realization permissions', async () => {
      const groupsByKey = new Map<string, any>();
      const functionGroupRepository = {
        create: jest.fn((data) => data),
        save: jest.fn((data) => {
          groupsByKey.set(data.key, data);
          return Promise.resolve(data);
        }),
        findOne: jest.fn(({ where }: any) => Promise.resolve(groupsByKey.get(where.key) ?? null)),
      };
      const defaultImplementation = (AppDataSource.getRepository as jest.Mock).getMockImplementation()!;
      (AppDataSource.getRepository as jest.Mock).mockImplementation((entity: any) =>
        entity === FunctionGroup ? functionGroupRepository : defaultImplementation(entity));
      (bcrypt.hash as jest.Mock).mockResolvedValue('hashedPassword123');

      await DatabaseSeeder.seed();
      await DatabaseSeeder.seed();

      expect(functionGroupRepository.save).toHaveBeenCalledTimes(5);
      const realization = { realization: { read: true, verifyTime: true } };
      expect([...groupsByKey.values()]).toEqual([
        { key: 'PROCESS_BUILDERS', name: 'Budowniczowie procesów', permissions: {}, active: true },
        { key: 'PROCESS_AUDITORS', name: 'Audytorzy procesów', permissions: {}, active: true },
        { key: 'TECHNICAL_REVIEW', name: 'Dział techniczny', permissions: realization, active: true },
        { key: 'REALIZATION_QA', name: 'Kontrola jakości realizacji (QA)', permissions: realization, active: true },
        { key: 'SITE_MANAGERS', name: 'Kierownicy robót', permissions: realization, active: true },
      ]);
    });

    it('should create all required roles', async () => {
      mockRoleRepository.count.mockResolvedValue(0);
      (bcrypt.hash as jest.Mock).mockResolvedValue('hashedPassword123');

      await DatabaseSeeder.seed();

      const roleNames = [
        'admin',
        'management_board',
        'manager',
        'coordinator',
        'bom_editor',
        'prefabricator',
        'worker',
        'order_picking',
        'integrator',
        'viewer'
      ];
      roleNames.forEach((roleName) => {
        expect(mockRoleRepository.save).toHaveBeenCalledWith(
          expect.objectContaining({ name: roleName })
        );
      });
    });

    it('should create all 13 task types including SERWIS, SKD, CCTV', async () => {
      mockRoleRepository.count.mockResolvedValue(0);
      (bcrypt.hash as jest.Mock).mockResolvedValue('hashedPassword123');

      await DatabaseSeeder.seed();

      const taskTypeCodes = [
        'SMW',
        'SDIP',
        'LAN',
        'SMOKIP_A',
        'SMOKIP_B',
        'SSWIN',
        'SSP',
        'SUG',
        'ZASILANIE',
        'OTK',
        'SKD',
        'CCTV',
        'SERWIS',
      ];

      taskTypeCodes.forEach((code) => {
        expect(mockTaskTypeRepository.save).toHaveBeenCalledWith(
          expect.objectContaining({ code })
        );
      });
    });

    it('should throw error if admin role is not created', async () => {
      mockRoleRepository.count.mockResolvedValue(0);
      mockRoleRepository.findOne.mockResolvedValue(null);
      (bcrypt.hash as jest.Mock).mockResolvedValue('hashedPassword123');

      await expect(DatabaseSeeder.seed()).rejects.toThrow('Rola admin nie została utworzona');
    });
  });

  describe('forceSeed', () => {
    beforeEach(() => {
      mockRoleRepository.clear = jest.fn().mockResolvedValue({});
      mockUserRepository.clear = jest.fn().mockResolvedValue({});
      mockTaskTypeRepository.clear = jest.fn().mockResolvedValue({});
      (bcrypt.hash as jest.Mock).mockResolvedValue('hashedPassword123');
      
      // Mock AppDataSource.query for TRUNCATE operations
      (AppDataSource as any).query = jest.fn().mockResolvedValue({});
    });

    it('should clear existing data and reseed', async () => {
      await DatabaseSeeder.forceSeed();

      // Verify TRUNCATE operations
      expect((AppDataSource as any).query).toHaveBeenCalledWith('SET session_replication_role = replica;');
      expect((AppDataSource as any).query).toHaveBeenCalledWith('TRUNCATE TABLE service_task_activities CASCADE');
      expect((AppDataSource as any).query).toHaveBeenCalledWith('TRUNCATE TABLE service_tasks CASCADE');
      expect((AppDataSource as any).query).toHaveBeenCalledWith('TRUNCATE TABLE brigade_members CASCADE');
      expect((AppDataSource as any).query).toHaveBeenCalledWith('TRUNCATE TABLE brigades CASCADE');
      expect((AppDataSource as any).query).toHaveBeenCalledWith('TRUNCATE TABLE subsystem_tasks CASCADE');
      expect((AppDataSource as any).query).toHaveBeenCalledWith('TRUNCATE TABLE bom_trigger_logs CASCADE');
      expect((AppDataSource as any).query).toHaveBeenCalledWith('TRUNCATE TABLE bom_triggers CASCADE');
      expect((AppDataSource as any).query).toHaveBeenCalledWith('TRUNCATE TABLE refresh_tokens CASCADE');
      expect((AppDataSource as any).query).toHaveBeenCalledWith('TRUNCATE TABLE audit_logs CASCADE');
      expect((AppDataSource as any).query).toHaveBeenCalledWith('SET session_replication_role = DEFAULT;');
      
      // Verify clear operations (not delete)
      expect(mockUserRepository.clear).toHaveBeenCalled();
      expect(mockRoleRepository.clear).toHaveBeenCalled();
      expect(mockTaskTypeRepository.clear).toHaveBeenCalled();

      // Verify seeding
      expect(mockRoleRepository.save).toHaveBeenCalledTimes(10);
      expect(mockTaskTypeRepository.save).toHaveBeenCalledTimes(13);
      expect(mockUserRepository.save).toHaveBeenCalledTimes(1);

      expect(console.log).toHaveBeenCalledWith(expect.stringContaining('WYMUSZONE SEEDOWANIE'));
      expect(console.log).toHaveBeenCalledWith(expect.stringContaining('Dane usunięte'));
      expect(console.log).toHaveBeenCalledWith(expect.stringContaining('Wymuszone seedowanie zakończone'));
    });

    it('should seed all 10 roles', async () => {
      await DatabaseSeeder.forceSeed();

      const expectedRoles = [
        'admin',
        'management_board',
        'manager',
        'coordinator',
        'bom_editor',
        'prefabricator',
        'worker',
        'order_picking',
        'integrator',
        'viewer'
      ];

      expectedRoles.forEach((roleName) => {
        expect(mockRoleRepository.save).toHaveBeenCalledWith(
          expect.objectContaining({ name: roleName })
        );
      });
    });

    it('should seed all 13 task types', async () => {
      await DatabaseSeeder.forceSeed();

      const taskTypeCodes = [
        'SMW',
        'SDIP',
        'LAN',
        'SMOKIP_A',
        'SMOKIP_B',
        'SSWIN',
        'SSP',
        'SUG',
        'ZASILANIE',
        'OTK',
        'SKD',
        'CCTV',
        'SERWIS',
      ];

      taskTypeCodes.forEach((code) => {
        expect(mockTaskTypeRepository.save).toHaveBeenCalledWith(
          expect.objectContaining({ code })
        );
      });
    });

    it('should create admin user with correct credentials', async () => {
      await DatabaseSeeder.forceSeed();

      expect(mockUserRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({
          username: 'admin',
          firstName: 'Administrator',
          lastName: 'Systemu',
          active: true
        })
      );
    });
  });
});
