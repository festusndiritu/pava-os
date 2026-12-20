import { ArrayMaxSize, IsArray, IsString, MaxLength } from 'class-validator';

export class SubscriptionsDto {
  @IsString()
  @MaxLength(64)
  id!: string;

  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  queries!: string[];
}
