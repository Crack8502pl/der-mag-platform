import {
  Column,
  Entity,
  PrimaryColumn,
} from 'typeorm';

@Entity('realization_type_settings')
export class RealizationTypeSetting {
  @PrimaryColumn({ name: 'system_type', type: 'varchar', length: 50 })
  systemType: string;

  @Column({ name: 'requires_prefabrication', type: 'boolean' })
  requiresPrefabrication: boolean;

  @Column({ name: 'linear_object', type: 'boolean', default: false })
  linearObject: boolean;

  @Column({ name: 'gps_tolerance_m', type: 'int', nullable: true })
  gpsToleranceM: number | null;

  @Column({ name: 'excluded', type: 'boolean', default: false })
  excluded: boolean;

  @Column({ name: 'updated_by_id', type: 'int', nullable: true })
  updatedById: number | null;

  @Column({ name: 'updated_at', type: 'timestamptz', default: () => 'now()' })
  updatedAt: Date;
}