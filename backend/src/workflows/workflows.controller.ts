import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ErrorDto, RunDto, WorkflowDto } from '../responses.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import type { AuthUser } from '../auth/jwt-auth.guard.js';
import { SaveWorkflowDto, UpdateWorkflowDto } from './workflows.schemas.js';
import { WorkflowsService } from './workflows.service.js';

const uuid = new ParseUUIDPipe({
  exceptionFactory: () =>
    new BadRequestException(
      'The id in the URL is not a UUID: use the "id" returned by POST /workflows or GET /workflows',
    ),
});

const body = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
});

@ApiBearerAuth()
@ApiUnauthorizedResponse({ type: ErrorDto })
@Controller('workflows')
@UseGuards(JwtAuthGuard)
export class WorkflowsController {
  constructor(private readonly workflows: WorkflowsService) {}

  @Post()
  @ApiCreatedResponse({ type: WorkflowDto })
  @ApiBadRequestResponse({ type: ErrorDto })
  create(@CurrentUser() user: AuthUser, @Body(body) dto: SaveWorkflowDto) {
    return this.workflows.create(user.id, dto);
  }

  @Get()
  @ApiOkResponse({ type: [WorkflowDto] })
  findAll(@CurrentUser() user: AuthUser) {
    return this.workflows.findAll(user.id);
  }

  @Get(':id')
  @ApiOkResponse({ type: WorkflowDto })
  @ApiBadRequestResponse({ type: ErrorDto })
  @ApiNotFoundResponse({ type: ErrorDto })
  findOne(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string) {
    return this.workflows.findOne(user.id, id);
  }

  @Patch(':id')
  @ApiOkResponse({ type: WorkflowDto })
  @ApiBadRequestResponse({ type: ErrorDto })
  @ApiNotFoundResponse({ type: ErrorDto })
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', uuid) id: string,
    @Body(body) dto: UpdateWorkflowDto,
  ) {
    return this.workflows.update(user.id, id, dto);
  }

  @Delete(':id')
  @ApiNoContentResponse()
  @ApiBadRequestResponse({ type: ErrorDto })
  @ApiNotFoundResponse({ type: ErrorDto })
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string) {
    return this.workflows.remove(user.id, id);
  }

  @Post(':id/run')
  @ApiConflictResponse({ type: ErrorDto, description: 'Workflow disabled' })
  @ApiOkResponse({ type: RunDto })
  @ApiBadRequestResponse({ type: ErrorDto })
  @ApiNotFoundResponse({ type: ErrorDto })
  @HttpCode(HttpStatus.OK)
  run(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string) {
    return this.workflows.runNow(user.id, id);
  }

  @Get(':id/runs')
  @ApiOkResponse({ type: [RunDto] })
  @ApiBadRequestResponse({ type: ErrorDto })
  @ApiNotFoundResponse({ type: ErrorDto })
  runs(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string) {
    return this.workflows.findRuns(user.id, id);
  }
}
