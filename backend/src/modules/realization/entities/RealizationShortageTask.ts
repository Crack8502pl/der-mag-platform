import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('realization_shortage_tasks')
export class RealizationShortageTask {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'shortage_id', type: 'int' })
  shortageId: number;

  @Column({ name: 'task_id', type: 'int' })
  taskId: number;

  @Column({ name: 'supplemented_by_id', type: 'int', nullable: true })
  supplementedById: number | null;

  @Column({ name: 'supplemented_at', type: 'timestamptz', nullable: true })
  supplementedAt: Date | null;
}
