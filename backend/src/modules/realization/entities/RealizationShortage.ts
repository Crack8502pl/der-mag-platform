import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('realization_shortages')
export class RealizationShortage {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'completion_item_id', type: 'int' })
  completionItemId: number;

  @Column({ name: 'material_name', type: 'varchar', length: 300 })
  materialName: string;

  @Column({ name: 'substitute', type: 'text', nullable: true })
  substitute: string | null;

  @Column({ name: 'accept_reason', type: 'text' })
  acceptReason: string;

  @Column({ name: 'accepted_by_id', type: 'int', nullable: true })
  acceptedById: number | null;

  @Column({ name: 'accepted_at', type: 'timestamptz', default: () => 'now()' })
  acceptedAt: Date;
}
