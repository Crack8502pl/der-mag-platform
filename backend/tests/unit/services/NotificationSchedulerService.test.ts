import { NotificationSchedulerService } from '../../../src/services/NotificationSchedulerService';
import { AppDataSource } from '../../../src/config/database';
import { BrigadeService } from '../../../src/services/BrigadeService';
import EmailQueueService from '../../../src/services/EmailQueueService';

jest.mock('../../../src/config/database', () => ({
  AppDataSource: {
    getRepository: jest.fn(),
  },
}));
jest.mock('../../../src/services/BrigadeService', () => {
  const actual = jest.requireActual('../../../src/services/BrigadeService');
  return { ...actual, BrigadeService: jest.fn() };
});
jest.mock('../../../src/services/StockNotificationService', () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => ({})),
}));
jest.mock('../../../src/services/EmailQueueService', () => ({
  __esModule: true,
  default: { addToQueue: jest.fn().mockResolvedValue(undefined) },
}));
jest.mock('../../../src/services/ContractNotificationService', () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => ({})),
}));


describe('NotificationSchedulerService', () => {
  let service: NotificationSchedulerService;
  let mockTaskRepository: any;
  let mockContractRepository: any;
  let mockQueryBuilder: any;
  let mockContractQueryBuilder: any;

  beforeEach(() => {
    jest.clearAllMocks();

    mockQueryBuilder = {
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getCount: jest.fn(),
    };

    mockContractQueryBuilder = {
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getCount: jest.fn(),
    };

    mockTaskRepository = {
      count: jest.fn(),
      createQueryBuilder: jest.fn().mockReturnValue(mockQueryBuilder),
    };

    mockContractRepository = {
      count: jest.fn(),
      createQueryBuilder: jest.fn().mockReturnValue(mockContractQueryBuilder),
    };

    (AppDataSource.getRepository as jest.Mock).mockImplementation((entity: any) => {
      const name = typeof entity === 'function' ? entity.name : String(entity);
      if (name === 'Task') return mockTaskRepository;
      if (name === 'Contract') return mockContractRepository;
      return { count: jest.fn(), createQueryBuilder: jest.fn() };
    });

    service = new NotificationSchedulerService();
  });

  describe('getTaskStats', () => {
    it('should query plannedEndDate (not dueDate) for overdue count', async () => {
      mockTaskRepository.count
        .mockResolvedValueOnce(10)
        .mockResolvedValueOnce(3)
        .mockResolvedValueOnce(2);
      mockQueryBuilder.getCount.mockResolvedValue(1);

      await (service as any).getTaskStats();

      expect(mockQueryBuilder.where).toHaveBeenCalledWith(
        'task.plannedEndDate < :now',
        expect.objectContaining({ now: expect.any(Date) })
      );
      expect((mockQueryBuilder.where as jest.Mock).mock.calls[0][0]).not.toContain('dueDate');
    });

    it('should return correct stats structure { total, active, completed, overdue }', async () => {
      mockTaskRepository.count
        .mockResolvedValueOnce(12)
        .mockResolvedValueOnce(5)
        .mockResolvedValueOnce(4);
      mockQueryBuilder.getCount.mockResolvedValue(2);

      const result = await (service as any).getTaskStats();

      expect(result).toEqual({
        total: 12,
        active: 5,
        completed: 4,
        overdue: 2,
      });
    });

    it('should handle DB error gracefully', async () => {
      mockTaskRepository.count
        .mockResolvedValueOnce(12)
        .mockResolvedValueOnce(5)
        .mockResolvedValueOnce(4);
      mockQueryBuilder.getCount.mockRejectedValue(new Error('DB error'));

      await expect((service as any).getTaskStats()).rejects.toThrow('DB error');
    });
  });

  describe('getWeeklyProgress', () => {
    it('should count completed tasks by completedAt and created tasks by createdAt', async () => {
      const weekStart = new Date('2026-08-17T06:00:00.038Z');
      const completedTasksQueryBuilder = {
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getCount: jest.fn().mockResolvedValueOnce(7),
      };
      const createdTasksQueryBuilder = {
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getCount: jest.fn().mockResolvedValueOnce(11),
      };

      mockTaskRepository.createQueryBuilder
        .mockReturnValueOnce(completedTasksQueryBuilder)
        .mockReturnValueOnce(createdTasksQueryBuilder);

      const result = await (service as any).getWeeklyProgress(weekStart);

      expect(result).toEqual({
        tasksCompleted: 7,
        tasksCreated: 11,
      });
      expect(mockTaskRepository.createQueryBuilder).toHaveBeenNthCalledWith(1, 'task');
      expect(completedTasksQueryBuilder.where).toHaveBeenCalledWith('task.completedAt >= :weekStart', { weekStart });
      expect(completedTasksQueryBuilder.andWhere).toHaveBeenCalledWith('task.status = :status', { status: 'completed' });
      expect(mockTaskRepository.createQueryBuilder).toHaveBeenNthCalledWith(2, 'task');
      expect(createdTasksQueryBuilder.where).toHaveBeenCalledWith('task.createdAt >= :weekStart', { weekStart });
    });
  });

  describe('getMonthlyMetrics', () => {
    it('should count contracts by createdAt and completed tasks by completedAt', async () => {
      const monthStart = new Date('2026-08-01T00:00:00.000Z');

      mockContractRepository.createQueryBuilder.mockReturnValueOnce(mockContractQueryBuilder);
      mockTaskRepository.createQueryBuilder.mockReturnValueOnce(mockQueryBuilder);
      mockContractQueryBuilder.getCount.mockResolvedValueOnce(4);
      mockQueryBuilder.getCount.mockResolvedValueOnce(9);

      const result = await (service as any).getMonthlyMetrics(monthStart);

      expect(result).toEqual({
        contractsCreated: 4,
        tasksCompleted: 9,
      });
      expect(mockContractRepository.createQueryBuilder).toHaveBeenCalledWith('contract');
      expect(mockContractQueryBuilder.where).toHaveBeenCalledWith('contract.createdAt >= :monthStart', { monthStart });
      expect(mockTaskRepository.createQueryBuilder).toHaveBeenCalledWith('task');
      expect(mockQueryBuilder.where).toHaveBeenCalledWith('task.completedAt >= :monthStart', { monthStart });
      expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith('task.status = :status', { status: 'completed' });
    });
  });

  describe('sendDailyBrigadeReport', () => {
    it('obejmuje wszystkie aktywne brygady, a nie tylko pierwszą stronę (20 rekordów)', async () => {
      const allBrigades = Array.from({ length: 250 }, (_, index) => ({
        id: index + 1,
        name: `Brygada ${index + 1}`,
        code: `B${index + 1}`,
        members: [],
      }));
      // Imituje getBrigades: domyślny limit 20, strony zgodnie z filtrami
      const mockGetBrigades = jest.fn(async (filters?: { page?: number; limit?: number }) => {
        const page = filters?.page || 1;
        const limit = filters?.limit || 20;
        return {
          brigades: allBrigades.slice((page - 1) * limit, page * limit),
          total: allBrigades.length,
        };
      });
      (BrigadeService as unknown as jest.Mock).mockImplementation(() => ({ getBrigades: mockGetBrigades }));

      const serviceTaskQueryBuilder = {
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getCount: jest.fn().mockResolvedValue(0),
      };
      (AppDataSource.getRepository as jest.Mock).mockImplementation((entity: any) => {
        const name = typeof entity === 'function' ? entity.name : String(entity);
        if (name === 'ServiceTask') return { createQueryBuilder: jest.fn().mockReturnValue(serviceTaskQueryBuilder) };
        if (name === 'Task') return mockTaskRepository;
        if (name === 'Contract') return mockContractRepository;
        return { count: jest.fn(), createQueryBuilder: jest.fn() };
      });
      service = new NotificationSchedulerService();
      jest.spyOn(service as any, 'getEmailsByRoles').mockResolvedValue(['koordynator@example.pl']);

      await service.sendDailyBrigadeReport();

      expect(mockGetBrigades).toHaveBeenCalledTimes(3);
      expect(mockGetBrigades).toHaveBeenCalledWith({ active: true, page: 1, limit: 100 });
      expect(mockGetBrigades).toHaveBeenCalledWith({ active: true, page: 3, limit: 100 });
      expect(EmailQueueService.addToQueue).toHaveBeenCalledWith(
        expect.objectContaining({
          to: 'koordynator@example.pl',
          context: expect.objectContaining({
            totalBrigades: 250,
            brigades: expect.arrayContaining([
              expect.objectContaining({ brigadeName: 'Brygada 21' }),
              expect.objectContaining({ brigadeName: 'Brygada 250' }),
            ]),
          }),
        })
      );
      const [[mail]] = (EmailQueueService.addToQueue as jest.Mock).mock.calls;
      expect(mail.context.brigades).toHaveLength(250);
    });
  });
});
