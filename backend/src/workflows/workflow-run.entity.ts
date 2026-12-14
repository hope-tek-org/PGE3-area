import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  type Relation,
} from 'typeorm';
import type { StepResult } from '../engine/engine.js';
import { Workflow } from './workflow.entity.js';

@Entity('workflow_runs')
// The database guarantees an event is processed once, even across restarts
@Unique(['workflowId', 'eventId'])
export class WorkflowRun {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  workflowId: string;

  @ManyToOne(() => Workflow, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'workflowId' })
  workflow?: Relation<Workflow>;

  @Column({ type: 'varchar' })
  eventId: string;

  @Column({ type: 'varchar' })
  status: 'running' | 'success' | 'failed';

  @Column({ type: 'jsonb', default: [] })
  steps: StepResult[];

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
