// src/services/BrigadeService.ts
// Service for managing brigades and their members

import { AppDataSource } from '../config/database';
import { Brigade } from '../entities/Brigade';
import { BrigadeMember } from '../entities/BrigadeMember';
import { User } from '../entities/User';
import { IsNull, MoreThanOrEqual } from 'typeorm';
import { previousDay, warsawDay } from '../utils/warsawDay';
import { BrigadeMemberSnapshot, recordBrigadeMemberAudit } from './brigadeAudit';
import { RealizationScheduleEntry } from '../modules/realization/entities/RealizationScheduleEntry';

// Zapisana data członkostwa w formacie YYYY-MM-DD (z bazy przychodzi jako tekst)
export const isoDay = (value: Date | string): string =>
  value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);

const isNotEnded = (member: BrigadeMember): boolean =>
  !member.validTo || isoDay(member.validTo) >= warsawDay();

const snapshot = (member: BrigadeMember): BrigadeMemberSnapshot => ({
  validFrom: isoDay(member.validFrom),
  validTo: member.validTo ? isoDay(member.validTo) : null,
  active: member.active,
  workDays: member.workDays,
  brigadeId: member.brigadeId,
  userId: member.userId,
});

/** Błąd wejścia (np. próba zmiany brygady lub użytkownika członkostwa) – mapowany na 400. */
export class BrigadeMemberValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BrigadeMemberValidationError';
    Object.setPrototypeOf(this, BrigadeMemberValidationError.prototype);
  }
}

/** Brygada ma wpisy harmonogramu – usunięcie zablokowane (mapowane na 409). */
export class BrigadeHasScheduleEntriesError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BrigadeHasScheduleEntriesError';
    Object.setPrototypeOf(this, BrigadeHasScheduleEntriesError.prototype);
  }
}

/** Brygada ma historię członków – usunięcie zablokowane (mapowane na 409). */
export class BrigadeHasMemberHistoryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BrigadeHasMemberHistoryError';
    Object.setPrototypeOf(this, BrigadeHasMemberHistoryError.prototype);
  }
}

export class BrigadeService {
  private brigadeRepository = AppDataSource.getRepository(Brigade);
  private memberRepository = AppDataSource.getRepository(BrigadeMember);
  private userRepository = AppDataSource.getRepository(User);
  private scheduleRepository = AppDataSource.getRepository(RealizationScheduleEntry);

  /**
   * Create a new brigade
   */
  async createBrigade(data: {
    code: string;
    name: string;
    description?: string;
    active?: boolean;
  }): Promise<Brigade> {
    // Check if code already exists
    const existing = await this.brigadeRepository.findOne({
      where: { code: data.code },
    });

    if (existing) {
      throw new Error('Brygada z tym kodem już istnieje');
    }

    const brigade = this.brigadeRepository.create({
      code: data.code,
      name: data.name,
      description: data.description,
      active: data.active !== undefined ? data.active : true,
    });

    return await this.brigadeRepository.save(brigade);
  }

  /**
   * Get brigade by ID
   */
  async getBrigadeById(id: number): Promise<Brigade | null> {
    const brigade = await this.brigadeRepository.findOne({
      where: { id },
      relations: ['members', 'members.user'],
    });
    // Tylko do odczytu: nie zapisuj tej encji, bo TypeORM odpiąłby pominiętych członków
    if (brigade?.members) brigade.members = brigade.members.filter(isNotEnded);
    return brigade;
  }

  /**
   * Get brigade by code
   */
  async getBrigadeByCode(code: string): Promise<Brigade | null> {
    return await this.brigadeRepository.findOne({ where: { code } });
  }

  /**
   * Get all brigades with optional filters
   */
  async getBrigades(filters?: {
    active?: boolean;
    page?: number;
    limit?: number;
  }): Promise<{ brigades: Brigade[]; total: number }> {
    const page = filters?.page || 1;
    const limit = filters?.limit || 20;
    const skip = (page - 1) * limit;

    const queryBuilder = this.brigadeRepository
      .createQueryBuilder('brigade')
      .leftJoinAndSelect(
        'brigade.members',
        'members',
        'members.validTo IS NULL OR members.validTo >= :today',
        { today: warsawDay() }
      )
      .leftJoinAndSelect('members.user', 'user');

    if (filters?.active !== undefined) {
      queryBuilder.andWhere('brigade.active = :active', {
        active: filters.active,
      });
    }

    queryBuilder
      .orderBy('brigade.name', 'ASC')
      .skip(skip)
      .take(limit);

    const [brigades, total] = await queryBuilder.getManyAndCount();

    return { brigades, total };
  }

  /**
   * Update brigade
   */
  async updateBrigade(
    id: number,
    data: Partial<Brigade>
  ): Promise<Brigade | null> {
    // Bez relacji: zapis encji z przefiltrowanymi członkami odpiąłby zakończonych
    const brigade = await this.brigadeRepository.findOne({ where: { id } });
    if (!brigade) {
      throw new Error('Brygada nie znaleziona');
    }

    // Check code uniqueness if changing code
    if (data.code && data.code !== brigade.code) {
      const existing = await this.brigadeRepository.findOne({
        where: { code: data.code },
      });
      if (existing) {
        throw new Error('Brygada z tym kodem już istnieje');
      }
    }

    // Relacje z treści żądania są ignorowane
    const { members, serviceTasks, tasks, ...fields } = data;
    Object.assign(brigade, fields);
    await this.brigadeRepository.save(brigade);
    return this.getBrigadeById(id);
  }

  /**
   * Delete brigade
   */
  async deleteBrigade(id: number): Promise<void> {
    const brigade = await this.getBrigadeById(id);
    if (!brigade) {
      throw new Error('Brygada nie znaleziona');
    }

    // Liczone osobno: getBrigadeById pomija zakończone członkostwa
    if (await this.memberRepository.count({ where: { brigadeId: id } })) {
      throw new BrigadeHasMemberHistoryError('Brygada ma historię członków. Oznacz ją jako nieaktywną.');
    }

    // Liczone bez filtra: wpisy usunięte (deleted_at) też blokują usunięcie brygady
    if (await this.scheduleRepository.count({ where: { brigadeId: id } })) {
      throw new BrigadeHasScheduleEntriesError(
        'Brygada ma wpisy w harmonogramie. Oznacz ją jako nieaktywną.'
      );
    }

    await this.brigadeRepository.remove(brigade);
  }

  /**
   * Add member to brigade
   */
  async addMember(data: {
    brigadeId: number;
    userId: number;
    workDays: number[];
    validFrom: Date;
    validTo?: Date;
    active?: boolean;
  }, actorId: number): Promise<BrigadeMember> {
    // Validate brigade exists
    const brigade = await this.getBrigadeById(data.brigadeId);
    if (!brigade) {
      throw new Error('Brygada nie znaleziona');
    }

    // Validate user exists
    const user = await this.userRepository.findOne({
      where: { id: data.userId },
    });
    if (!user) {
      throw new Error('Użytkownik nie znaleziony');
    }

    // Check for overlapping time periods in ANY brigade
    const queryBuilder = this.memberRepository
      .createQueryBuilder('member')
      .where('member.userId = :userId', { userId: data.userId })
      .andWhere('member.active = :active', { active: true });

    // Check for overlaps: new period overlaps if:
    // 1. New start is before existing end (or existing has no end)
    // 2. New end (or no end) is after existing start
    queryBuilder.andWhere(
      '(member.validFrom <= :validTo OR :validTo IS NULL)',
      { validTo: data.validTo }
    );
    queryBuilder.andWhere(
      '(member.validTo IS NULL OR member.validTo >= :validFrom)',
      { validFrom: data.validFrom }
    );

    const overlapping = await queryBuilder.getOne();

    if (overlapping) {
      throw new Error(
        'Użytkownik jest już przypisany do brygady w nakładającym się okresie czasu. Pracownik może być aktywny tylko w jednej brygadzie naraz.'
      );
    }

    const savedMember = await AppDataSource.transaction(async (manager) => {
      const repository = manager.getRepository(BrigadeMember);
      const saved = await repository.save(repository.create({
        brigadeId: data.brigadeId,
        userId: data.userId,
        workDays: data.workDays,
        validFrom: data.validFrom,
        validTo: data.validTo,
        active: data.active !== undefined ? data.active : true,
      }));
      // Odczyt po zapisie: audyt dostaje wartości takie, jak w bazie
      const stored = await repository.findOne({ where: { id: saved.id } });
      await recordBrigadeMemberAudit(manager, 'BRIGADE_MEMBER_ADDED', actorId, saved.id, null, snapshot(stored!));
      return saved;
    });

    // NOWE: Powiadom nowego członka jeśli brygada ma zadania
    const BrigadeNotificationService = (await import('./BrigadeNotificationService')).default;
    await BrigadeNotificationService.notifyMemberAdded(data.brigadeId, data.userId);

    return savedMember;
  }

  /**
   * Update brigade member
   */
  async updateMember(
    id: number,
    data: Partial<BrigadeMember>,
    actorId: number
  ): Promise<BrigadeMember | null> {
    // Id i relacje z treści żądania są ignorowane (audyt musi dotyczyć zapisanego wiersza)
    const { id: _id, brigade, user, brigadeId, userId, ...fields } = data;

    return AppDataSource.transaction(async (manager) => {
      const repository = manager.getRepository(BrigadeMember);
      const locked = await repository.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!locked) {
        throw new Error('Członek brygady nie znaleziony');
      }
      // Członkostwo jest przypisane do brygady i użytkownika – zmiana wymaga usunięcia i dodania na nowo
      if (brigadeId !== undefined && Number(brigadeId) !== locked.brigadeId) {
        throw new BrigadeMemberValidationError(
          'Nie można zmienić brygady członkostwa. Usuń członka i dodaj go ponownie do wybranej brygady.'
        );
      }
      if (userId !== undefined && Number(userId) !== locked.userId) {
        throw new BrigadeMemberValidationError(
          'Nie można zmienić użytkownika członkostwa. Usuń członka i dodaj ponownie właściwego użytkownika.'
        );
      }
      const previous = snapshot(locked);

      const member = await repository.findOne({ where: { id }, relations: ['brigade', 'user'] });
      Object.assign(member!, fields);
      const saved = await repository.save(member!);

      const stored = await repository.findOne({ where: { id } });
      await recordBrigadeMemberAudit(manager, 'BRIGADE_MEMBER_UPDATED', actorId, id, previous, snapshot(stored!));
      return saved;
    });
  }

  /**
   * Remove member from brigade
   */
  async removeMember(id: number, actorId: number): Promise<void> {
    const ended = await AppDataSource.transaction(async (manager) => {
      const repository = manager.getRepository(BrigadeMember);
      // Blokada wiersza: dwa równoległe usunięcia nie mogą zakończyć go dwa razy
      if (!await repository.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } })) {
        throw new Error('Członek brygady nie znaleziony');
      }
      const member = (await repository.findOne({
        where: { id },
        relations: ['brigade', 'brigade.serviceTasks'],
      }))!;

      // Historia zostaje: zamiast kasować kończymy członkostwo wczorajszą datą
      const yesterday = previousDay(warsawDay());
      if (member.validTo && isoDay(member.validTo) <= yesterday) return null;

      const previous = snapshot(member);
      member.validTo = yesterday as unknown as Date;
      await repository.save(member);
      await recordBrigadeMemberAudit(manager, 'BRIGADE_MEMBER_ENDED', actorId, id, previous, snapshot(member));

      return {
        userId: member.userId,
        brigadeId: member.brigadeId,
        tasksCount: member.brigade?.serviceTasks?.length || 0,
      };
    });

    // NOWE: Powiadom usuniętego członka (po zatwierdzeniu transakcji)
    if (ended && ended.userId && ended.tasksCount > 0) {
      const BrigadeNotificationService = (await import('./BrigadeNotificationService')).default;
      await BrigadeNotificationService.notifyMemberRemoved(ended.brigadeId, ended.userId, ended.tasksCount);
    }
  }

  /**
   * Get brigade members
   */
  async getBrigadeMembers(
    brigadeId: number,
    filters?: { active?: boolean }
  ): Promise<BrigadeMember[]> {
    const queryBuilder = this.memberRepository
      .createQueryBuilder('member')
      .leftJoinAndSelect('member.user', 'user')
      .leftJoinAndSelect('user.role', 'role')
      .where('member.brigadeId = :brigadeId', { brigadeId })
      .andWhere('(member.validTo IS NULL OR member.validTo >= :today)', { today: warsawDay() });

    if (filters?.active !== undefined) {
      queryBuilder.andWhere('member.active = :active', {
        active: filters.active,
      });
    }

    queryBuilder.orderBy('user.lastName', 'ASC');

    return await queryBuilder.getMany();
  }

  /**
   * Get user's brigade assignments
   */
  async getUserBrigades(userId: number): Promise<BrigadeMember[]> {
    return await this.memberRepository.find({
      where: [
        { userId, active: true, validTo: IsNull() },
        { userId, active: true, validTo: MoreThanOrEqual(warsawDay() as unknown as Date) },
      ],
      relations: ['brigade'],
      order: { validFrom: 'DESC' },
    });
  }

  /**
   * Get brigade members for a specific date
   */
  async getBrigadeMembersForDate(
    brigadeId: number,
    date: Date
  ): Promise<BrigadeMember[]> {
    const dayOfWeek = date.getDay() === 0 ? 7 : date.getDay(); // Convert Sunday from 0 to 7

    const members = await this.memberRepository
      .createQueryBuilder('member')
      .leftJoinAndSelect('member.user', 'user')
      .where('member.brigadeId = :brigadeId', { brigadeId })
      .andWhere('member.active = :active', { active: true })
      .andWhere('member.validFrom <= :date', { date })
      .andWhere('(member.validTo IS NULL OR member.validTo >= :date)', { date })
      .getMany();

    // Filter by work days
    return members.filter((member) =>
      member.workDays.includes(dayOfWeek)
    );
  }

  /**
   * Get brigade statistics
   */
  async getBrigadeStatistics(brigadeId: number): Promise<{
    totalMembers: number;
    activeMembers: number;
    tasksCount: number;
  }> {
    const brigade = await this.brigadeRepository.findOne({
      where: { id: brigadeId },
      relations: ['members', 'serviceTasks'],
    });

    if (!brigade) {
      throw new Error('Brygada nie znaleziona');
    }

    const members = brigade.members?.filter(isNotEnded) ?? [];
    const totalMembers = members.length;
    const activeMembers = members.filter((m) => m.active).length;
    const tasksCount = brigade.serviceTasks?.length || 0;

    return {
      totalMembers,
      activeMembers,
      tasksCount,
    };
  }
}

export default new BrigadeService();
