import { Transform } from 'class-transformer';
import { IsOptional, IsString, Matches, MaxLength } from 'class-validator';

// The number eTIMS prints on its own receipt. Empty clears it.
export class SetEtimsReferenceDto {
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || null : value))
  @IsString()
  @MaxLength(40)
  @Matches(/^[A-Za-z0-9\-\/_. ]+$/, { message: 'An eTIMS invoice number has only letters, numbers and - / _ .' })
  etimsInvoiceNo?: string | null;
}
