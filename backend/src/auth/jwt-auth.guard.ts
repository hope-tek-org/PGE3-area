import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { UsersService } from '../users/users.service.js';

export interface AuthUser {
  id: string;
  email: string;
}

function tokenProblem(error: unknown): string {
  const { name, message } = error as { name?: string; message?: string };
  if (name === 'TokenExpiredError') {
    return 'Token expired: log in again with POST /auth/login';
  }
  if (message === 'invalid signature') {
    return 'Token signature is invalid: it was issued by another server, or before JWT_SECRET changed. Log in again';
  }
  return 'Token is not a valid JWT: check that the whole accessToken was copied';
}

export type AuthenticatedRequest = Request & { user: AuthUser };

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly users: UsersService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const header = request.headers.authorization;
    if (!header) {
      throw new UnauthorizedException(
        'Missing Authorization header: send "Authorization: Bearer <accessToken>" (get one from POST /auth/login)',
      );
    }
    const [type, token, ...extra] = header.split(' ');
    if (type !== 'Bearer' || !token || extra.length) {
      throw new UnauthorizedException(
        'Malformed Authorization header: expected "Bearer <accessToken>"',
      );
    }
    if (token === 'null' || token === 'undefined') {
      throw new UnauthorizedException(
        `The token is the text "${token}": the login or register call did not return an accessToken, check its response`,
      );
    }
    try {
      const payload = await this.jwt.verifyAsync<{
        sub: string;
        email: string;
      }>(token);
      request.user = { id: payload.sub, email: payload.email };
    } catch (error) {
      throw new UnauthorizedException(tokenProblem(error));
    }
    // A deleted account's token is still signed: reject it
    if (!(await this.users.findById(request.user.id))) {
      throw new UnauthorizedException(
        'This account no longer exists: register again',
      );
    }
    return true;
  }
}
