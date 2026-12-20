import {
  IsString,
  MinLength,
  IsArray,
  IsOptional,
  IsBoolean,
  IsNumber,
  IsUUID,
} from 'class-validator';

export class CreateProjectDto {
  @IsString()
  @MinLength(1)
  name: string;

  @IsArray()
  @IsOptional()
  allowed_origins?: string[];

  @IsBoolean()
  @IsOptional()
  block_unknown_origins?: boolean;

  @IsNumber()
  @IsOptional()
  clustering_threshold?: number;

  /**
   * Workspace to create the project in. Optional: defaults to the first
   * workspace where you are an owner or admin.
   */
  @IsUUID()
  @IsOptional()
  tenant_id?: string;
}
