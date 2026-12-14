import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import {
  IsArray,
  IsBoolean,
  IsNotEmpty,
  IsObject,
  ValidateIf,
  IsString,
  MaxLength,
} from 'class-validator';

import { StepDto, TriggerDto } from '../responses.js';

/** Shape of the request body. Node-level rules are in engine/validate.ts. */
export class SaveWorkflowDto {
  @ApiProperty({ maxLength: 100 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name: string;

  @ApiPropertyOptional({ default: true })
  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  enabled?: boolean;

  @ApiProperty({ type: () => TriggerDto })
  @IsObject()
  trigger: Record<string, unknown>;

  @ApiProperty({ type: () => [StepDto] })
  @IsArray()
  steps: unknown[];
}

/** Any subset. `trigger` and `steps` are each replaced as a whole. */
export class UpdateWorkflowDto extends PartialType(SaveWorkflowDto, {
  skipNullProperties: false,
}) {}
