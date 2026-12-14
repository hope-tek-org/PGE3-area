import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  type Relation,
} from 'typeorm';
import { User } from '../users/user.entity.js';

/** A user's token for one service. */
@Entity('connections')
export class Connection {
  @PrimaryColumn({ type: 'uuid' })
  userId: string;

  @PrimaryColumn({ type: 'varchar' })
  service: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user?: Relation<User>;

  // Encrypted, and never returned unless explicitly selected
  @Column({ type: 'varchar', select: false })
  encryptedToken: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
