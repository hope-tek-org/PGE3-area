/** Response shapes, for the OpenAPI description only. */
// `then` is a branch name in the workflow model, not a promise
/* oxlint-disable unicorn/no-thenable */
import {
  ApiExtraModels,
  ApiProperty,
  ApiPropertyOptional,
  getSchemaPath,
} from '@nestjs/swagger';

export class ErrorDto {
  @ApiProperty()
  statusCode: number;

  @ApiProperty({
    oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }],
  })
  message: string | string[];

  @ApiPropertyOptional()
  error?: string;
}

export class TokenDto {
  @ApiProperty()
  accessToken: string;
}

export class UserDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty()
  email: string;
}

export class TriggerDto {
  @ApiProperty({ example: 'github.new_issue' })
  type: string;

  @ApiProperty({ type: 'object', additionalProperties: true })
  params: object;
}

export class StepDto {
  @ApiProperty()
  id: string;

  @ApiProperty({ example: 'github.create_issue' })
  type: string;

  @ApiProperty({ type: 'object', additionalProperties: true })
  params: object;

  @ApiPropertyOptional({
    type: () => [StepDto],
    description: 'Conditions only',
  })
  then?: StepDto[];

  @ApiPropertyOptional({
    type: () => [StepDto],
    description: 'Conditions only',
  })
  else?: StepDto[];
}

export class DefinitionDto {
  @ApiProperty({ type: () => TriggerDto })
  trigger: TriggerDto;

  @ApiProperty({ type: () => [StepDto] })
  steps: StepDto[];
}

export class WorkflowDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ format: 'uuid' })
  userId: string;

  @ApiProperty()
  name: string;

  @ApiProperty()
  enabled: boolean;

  @ApiProperty({ type: () => DefinitionDto })
  definition: DefinitionDto;

  @ApiProperty({ format: 'date-time' })
  createdAt: string;

  @ApiProperty({ format: 'date-time' })
  updatedAt: string;
}

export class StepResultDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  type: string;

  @ApiProperty({ enum: ['success', 'failed'] })
  status: string;

  @ApiPropertyOptional({ type: 'object', additionalProperties: true })
  outputs?: object;

  @ApiPropertyOptional()
  error?: string;
}

export class RunDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ format: 'uuid' })
  workflowId: string;

  @ApiProperty()
  eventId: string;

  @ApiProperty({ enum: ['running', 'success', 'failed'] })
  status: string;

  @ApiProperty({ type: () => [StepResultDto] })
  steps: StepResultDto[];

  @ApiProperty({ format: 'date-time' })
  createdAt: string;
}

export class FieldDto {
  @ApiProperty({ enum: ['string', 'number', 'boolean', 'string[]', 'any'] })
  type: string;

  @ApiProperty()
  description: string;

  @ApiPropertyOptional()
  required?: boolean;

  @ApiPropertyOptional({
    oneOf: [
      { type: 'string' },
      { type: 'number' },
      { type: 'boolean' },
      { type: 'array', items: { type: 'string' } },
    ],
  })
  default?: unknown;

  @ApiPropertyOptional({ type: [String] })
  enum?: string[];
}

const fields = () => ({
  type: 'object' as const,
  additionalProperties: { $ref: getSchemaPath(FieldDto) },
});

@ApiExtraModels(FieldDto)
export class NodeDto {
  @ApiProperty()
  name: string;

  @ApiProperty()
  requiresConnection: boolean;

  @ApiProperty()
  type: string;

  @ApiProperty()
  description: string;

  @ApiProperty(fields())
  params: object;

  @ApiProperty(fields())
  outputs: object;
}

export class ServiceDto {
  @ApiProperty()
  name: string;

  @ApiPropertyOptional({ description: 'Absent for core' })
  display_name?: string;

  @ApiPropertyOptional()
  description?: string;

  @ApiPropertyOptional()
  url?: string;

  @ApiPropertyOptional({ example: '#3c3c3c' })
  color?: string;

  @ApiPropertyOptional({ example: '/services/github/icon' })
  icon_url?: string;

  @ApiPropertyOptional()
  docs_url?: string;

  @ApiPropertyOptional()
  token_help_url?: string;

  @ApiProperty({ type: () => [NodeDto] })
  actions: NodeDto[];

  @ApiProperty({ type: () => [NodeDto] })
  reactions: NodeDto[];
}

export class ClientDto {
  @ApiProperty()
  host: string;
}

export class ServerDto {
  @ApiProperty()
  current_time: number;

  @ApiProperty({ type: () => [ServiceDto] })
  services: ServiceDto[];

  @ApiProperty({ type: () => [NodeDto] })
  conditions: NodeDto[];
}

export class AboutDto {
  @ApiProperty({ type: () => ClientDto })
  client: ClientDto;

  @ApiProperty({ type: () => ServerDto })
  server: ServerDto;
}

export class ConnectionDto {
  @ApiProperty({ example: 'github' })
  service: string;

  @ApiProperty({ format: 'date-time' })
  createdAt: string;
}

export class AccountDto extends UserDto {
  @ApiProperty({ format: 'date-time' })
  createdAt: string;
}

export class ExportDto {
  @ApiProperty({ format: 'date-time' })
  exportedAt: string;

  @ApiProperty({ type: () => AccountDto })
  account: AccountDto;

  @ApiProperty({ type: () => [ConnectionDto] })
  connections: ConnectionDto[];

  @ApiProperty({ type: () => [WorkflowDto] })
  workflows: WorkflowDto[];

  @ApiProperty({ type: () => [RunDto] })
  runs: RunDto[];
}

export class CheckDto {
  @ApiProperty({ enum: ['up', 'down'] })
  status: string;

  @ApiProperty({ description: 'If down, the answer is 503' })
  required: boolean;
}

@ApiExtraModels(CheckDto)
export class HealthDto {
  @ApiProperty({ enum: ['up', 'degraded', 'down'] })
  status: string;

  @ApiProperty({
    type: 'object' as const,
    additionalProperties: { $ref: getSchemaPath(CheckDto) },
  })
  checks: object;
}
