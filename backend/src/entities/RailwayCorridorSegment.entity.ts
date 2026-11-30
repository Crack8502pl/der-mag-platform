import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { RailwayCorridor } from './RailwayCorridor.entity';
import { RailwayLine } from './RailwayLine.entity';

@Entity('railway_corridor_segments')
export class RailwayCorridorSegment {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'int', name: 'corridor_id' })
  corridorId: number;

  @ManyToOne(() => RailwayCorridor, corridor => corridor.segments, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'corridor_id' })
  corridor: RailwayCorridor;

  @Column({ type: 'int', name: 'railway_line_id' })
  railwayLineId: number;

  @ManyToOne(() => RailwayLine, line => line.corridorSegments, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'railway_line_id' })
  railwayLine: RailwayLine;

  @Column({ type: 'int', name: 'segment_order' })
  segmentOrder: number;

  @Column({ type: 'varchar', length: 200, name: 'from_point' })
  fromPoint: string;

  @Column({ type: 'varchar', length: 200, name: 'to_point' })
  toPoint: string;

  @Column({ type: 'decimal', precision: 8, scale: 3, nullable: true, name: 'km_from' })
  kmFrom: number | null;

  @Column({ type: 'decimal', precision: 8, scale: 3, nullable: true, name: 'km_to' })
  kmTo: number | null;

  @Column({ type: 'varchar', length: 40, nullable: true })
  direction: string | null;
}
