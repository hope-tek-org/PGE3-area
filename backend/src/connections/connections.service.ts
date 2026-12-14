import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { NodeRegistry } from '../nodes/registry.js';
import { Connection } from './connection.entity.js';
import { TokenCipher } from './token-cipher.js';

@Injectable()
export class ConnectionsService {
  constructor(
    @InjectRepository(Connection)
    private readonly connections: Repository<Connection>,
    private readonly cipher: TokenCipher,
    private readonly registry: NodeRegistry,
  ) {}

  findAll(userId: string) {
    return this.connections.find({
      select: { service: true, createdAt: true },
      where: { userId },
      order: { service: 'ASC' },
    });
  }

  private tokenServices() {
    return [
      ...new Set(
        this.registry
          .all()
          .filter((n) => n.requiresConnection)
          .map((n) => n.id.split('.')[0]),
      ),
    ];
  }

  async save(userId: string, service: string, token: string) {
    const needed = this.registry
      .all()
      .some((n) => n.requiresConnection && n.id.startsWith(`${service}.`));
    if (!needed)
      throw new NotFoundException(
        `"${service}" takes no token. Services that do: ${this.tokenServices().join(', ') || 'none'}`,
      );

    await this.connections.upsert(
      {
        userId,
        service,
        encryptedToken: this.cipher.encrypt(token, `${userId}:${service}`),
      },
      ['userId', 'service'],
    );
  }

  async remove(userId: string, service: string) {
    const { affected } = await this.connections.delete({ userId, service });
    if (!affected)
      throw new NotFoundException(`No ${service} token stored on your account`);
  }

  async token(userId: string, service: string): Promise<string | undefined> {
    const found = await this.connections.findOne({
      select: { userId: true, encryptedToken: true },
      where: { userId, service },
    });
    return found
      ? this.cipher.decrypt(found.encryptedToken, `${userId}:${service}`)
      : undefined;
  }
}
