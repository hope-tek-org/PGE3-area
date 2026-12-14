import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Put,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiProperty,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Matches, MaxLength } from 'class-validator';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import type { AuthUser } from '../auth/jwt-auth.guard.js';
import { ConnectionDto, ErrorDto } from '../responses.js';
import { ConnectionsService } from './connections.service.js';

export class SaveConnectionDto {
  @ApiProperty({ description: 'Access token of the service', maxLength: 500 })
  @Matches(/^[\x21-\x7e]+$/, { message: 'token must not contain spaces' })
  @MaxLength(500)
  token: string;
}

const body = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
});

@ApiBearerAuth()
@ApiUnauthorizedResponse({ type: ErrorDto })
@Controller('connections')
@UseGuards(JwtAuthGuard)
export class ConnectionsController {
  constructor(private readonly connections: ConnectionsService) {}

  @Get()
  @ApiOkResponse({ type: [ConnectionDto] })
  findAll(@CurrentUser() user: AuthUser) {
    return this.connections.findAll(user.id);
  }

  @Put(':service')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  @ApiBadRequestResponse({ type: ErrorDto })
  @ApiNotFoundResponse({ type: ErrorDto })
  save(
    @CurrentUser() user: AuthUser,
    @Param('service') service: string,
    @Body(body) { token }: SaveConnectionDto,
  ) {
    return this.connections.save(user.id, service, token);
  }

  @Delete(':service')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ type: ErrorDto })
  remove(@CurrentUser() user: AuthUser, @Param('service') service: string) {
    return this.connections.remove(user.id, service);
  }
}
