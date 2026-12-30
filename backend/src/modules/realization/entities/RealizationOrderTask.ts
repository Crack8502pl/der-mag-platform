import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
} from 'typeorm';

export type OrderTaskStatus = 'PLANNED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';

export type ReleaseKind = 'MANUAL' | 'AUTOMATIC';

@Entity('realization_order_tasks')
export class RealizationOrderTask {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'order_id', type: 'int' })
  orderId: number;

  @Column({ name: 'task_id', type: 'int' })
  taskId: number;

  @Column({ name: 'status', type: 'varchar', length: 20 })
  status: OrderTaskStatus;

  @Column({ name: 'release_kind', type: 'varchar', length: 20, nullable: true })
  releaseKind: ReleaseKind | null;

  @Column({ name: 'release_reason', type: 'text', nullable: true })
  releaseReason: string | null;

  @Column({ name: 'released_by_id', type: 'int', nullable: true })
  releasedById: number | null;

  @Column({ name: 'released_at', type: 'timestamptz', nullable: true })
  releasedAt: Date | null;

  @Column({ name: 'started_at', type: 'timestamptz', nullable: true })
  startedAt: Date | null;

  @Column({ name: 'accepted_at', type: 'timestamptz', nullable: true })
  acceptedAt: Date | null;

  @Column({ name: 'sync_error', type: 'text', nullable: true })
  syncError: string | null;

  @Column({ name: 'added_by_id', type: 'int', nullable: true })
  addedById: number | null;

  @Column({ name: 'added_at', type: 'timestamptz', default: () => 'now()' })
  addedAt: Date;

  @Column({ name: 'removed_at', type: 'timestamptz', nullable: true })
  removedAt: Date | null;

  @Column({ name: 'removed_reason', type: 'text', nullable: true })
  removedReason: string | null;
}