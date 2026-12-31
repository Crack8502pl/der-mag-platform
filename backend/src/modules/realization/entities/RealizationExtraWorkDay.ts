import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('realization_extra_work_days')
export class RealizationExtraWorkDay {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'brigade_member_id', type: 'int' })
  brigadeMemberId: number;

  @Column({ name: 'work_date', type: 'date' })
  workDate: string;

  @Column({ name: 'order_id', type: 'int' })
  orderId: number;

  @Column({ name: 'reason', type: 'text', nullable: true })
  reason: string | null;

  @Column({ name: 'late', type: 'boolean' })
  late: boolean;

  @Column({ name: 'created_by_id', type: 'int', nullable: true })
  createdById: number | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @Column({ name: 'removed_at', type: 'timestamptz', nullable: true })
  removedAt: Date | null;

  @Column({ name: 'removed_by_id', type: 'int', nullable: true })
  removedById: number | null;

  @Column({ name: 'removal_reason', type: 'text', nullable: true })
  removalReason: string | null;

  @Column({ name: 'removal_late', type: 'boolean', nullable: true })
  removalLate: boolean | null;
}
