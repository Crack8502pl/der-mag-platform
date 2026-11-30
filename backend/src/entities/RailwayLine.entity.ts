import { Entity, PrimaryGeneratedColumn, Column, OneToMany, CreateDateColumn, UpdateDateColumn, Index } from 'typeorm';
import { RailwayStation } from './RailwayStation.entity';
import { RailwayCorridorSegment } from './RailwayCorridorSegment.entity';

@Entity('railway_lines')
export class RailwayLine {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'varchar', unique: true, length: 20 })
  @Index()
  code: string;

  @Column({ type: 'varchar', length: 200 })
  name: string; // np. "Warszawa Centralna - Katowice"

  @Column({ type: 'decimal', precision: 8, scale: 3, nullable: true, name: 'length_km' })
  lengthKm: number | null; // całkowita długość linii w km

  @Column({ type: 'decimal', precision: 8, scale: 3, nullable: true, name: 'km_from' })
  kmFrom: number | null; // km początkowy

  @Column({ type: 'decimal', precision: 8, scale: 3, nullable: true, name: 'km_to' })
  kmTo: number | null; // km końcowy

  @Column({ type: 'decimal', precision: 8, scale: 3, nullable: true, name: 'km_from_plk' })
  kmFromPlk: number | null;

  @Column({ type: 'decimal', precision: 8, scale: 3, nullable: true, name: 'km_to_plk' })
  kmToPlk: number | null;

  @Column({ type: 'varchar', length: 100, nullable: true, name: 'other_manager' })
  otherManager: string | null;

  @Column({ type: 'int', default: 1435 })
  gauge: number;

  @Column({ type: 'varchar', length: 255, nullable: true })
  source: string | null;

  @Column({ type: 'date', nullable: true, name: 'verified_at' })
  verifiedAt: Date | null;

  @Column({ type: 'boolean', default: false, name: 'in_annex1' })
  inAnnex1: boolean;

  @Column({ type: 'varchar', length: 100, nullable: true })
  manager: string; // zarządca, domyślnie "PKP PLK S.A."

  @Column({ type: 'boolean', default: true })
  active: boolean;

  @OneToMany(() => RailwayStation, station => station.line)
  stations: RailwayStation[];

  @OneToMany(() => RailwayCorridorSegment, segment => segment.railwayLine)
  corridorSegments: RailwayCorridorSegment[];

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
