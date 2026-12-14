import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import { UsersService } from '../users/users.service.js';
import { LoginDto, RegisterDto } from './dto/credentials.dto.js';

@Injectable()
export class AuthService {
  // Verified against when the email is unknown, so both failures take the same time
  private readonly dummyHash = argon2.hash('dummy-password');

  constructor(
    private readonly users: UsersService,
    private readonly jwt: JwtService,
  ) {}

  async register({ email, password }: RegisterDto) {
    const user = await this.users.create(email, await argon2.hash(password));
    return this.issueToken(user.id, user.email);
  }

  async login({ email, password }: LoginDto) {
    const user = await this.users.findByEmailWithPassword(email);
    const valid = await argon2.verify(
      user?.passwordHash ?? (await this.dummyHash),
      password,
    );

    if (!user || !valid) {
      throw new UnauthorizedException('Invalid email or password');
    }
    return this.issueToken(user.id, user.email);
  }

  private async issueToken(sub: string, email: string) {
    return { accessToken: await this.jwt.signAsync({ sub, email }) };
  }
}
