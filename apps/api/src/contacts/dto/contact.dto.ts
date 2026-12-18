import { IsArray, IsOptional, IsString, Length } from 'class-validator';
import { OptionalKenyanPhone } from '../../common/validation/phone.validator.js';

export class CreateContactDto {
  @IsString()
  @Length(1, 160)
  name!: string;

  @IsOptional()
  @IsString()
  company?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  roleIds?: string[];

  @OptionalKenyanPhone()
  phone?: string;

  @OptionalKenyanPhone()
  altPhone?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class UpdateContactDto {
  @IsOptional()
  @IsString()
  @Length(1, 160)
  name?: string;

  @IsOptional()
  @IsString()
  company?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  roleIds?: string[];

  @OptionalKenyanPhone()
  phone?: string;

  @OptionalKenyanPhone()
  altPhone?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class RoleNameDto {
  @IsString()
  @Length(1, 60)
  name!: string;
}
