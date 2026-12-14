import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiProperty,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import type { AuthUser } from '../auth/jwt-auth.guard.js';
import { ErrorDto, ExportDto } from '../responses.js';
import { AccountService } from './account.service.js';

export class DeleteAccountDto {
  @ApiProperty({ maxLength: 128 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  password: string;
}

const body = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
});

@ApiBearerAuth()
@ApiUnauthorizedResponse({ type: ErrorDto })
@Controller('account')
@UseGuards(JwtAuthGuard)
export class AccountController {
  constructor(private readonly account: AccountService) {}

  @Get('export')
  @Header('Content-Disposition', 'attachment; filename="area-data.json"')
  @ApiOkResponse({ type: ExportDto })
  export(@CurrentUser() user: AuthUser) {
    return this.account.export(user.id);
  }

  @Delete()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  @ApiBadRequestResponse({ type: ErrorDto })
  @ApiForbiddenResponse({ type: ErrorDto, description: 'Wrong password' })
  delete(
    @CurrentUser() user: AuthUser,
    @Body(body) { password }: DeleteAccountDto,
  ) {
    return this.account.delete(user.id, password);
  }
}
