import { Entity, PrimaryGeneratedColumn, Column, OneToMany } from 'typeorm';
import { RailwayCorridorSegment } from './RailwayCorridorSegment.entity';

export type RailwayCorridorType = 'AGC' | 'AGTC';

@Entity('railway_corridors')
export class RailwayCorridor {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'varchar', length: 20, unique: true })
  code: string;

  @Column({ type: 'varchar', length: 10 })
  type: RailwayCorridorType;

  @Column({ type: 'varchar', length: 200 })
  name: string;

  @Column({ type: 'boolean', default: false })
  derived: boolean;

  @OneToMany(() => RailwayCorridorSegment, segment => segment.corridor)
  segments: RailwayCorridorSegment[];
}
