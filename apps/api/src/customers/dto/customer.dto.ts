import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsOptional, IsString, Length, Matches, MaxLength, Min, MinLength } from 'class-validator';
import { IsMoney } from '../../common/validation/money.validator.js';
import { OptionalKenyanPhone } from '../../common/validation/phone.validator.js';

// A KRA PIN is a letter, nine digits and a letter. Typed in any case, kept upper-case; empty means none.
function OptionalKraPin() {
  return applyDecorators(
    IsOptional(),
    Transform(({ value }) => (typeof value === 'string' ? value.replace(/\s+/g, '').toUpperCase() || null : value)),
    Matches(/^[A-Z]\d{9}[A-Z]$/, { message: 'A KRA PIN is a letter, nine digits and a letter, like A123456789B' }),
  );
}

export class CreateCustomerDto {
  @IsString()
  @Length(1, 160)
  name!: string;

  @IsOptional()
  @IsString()
  businessName?: string;

  @OptionalKenyanPhone()
  phone?: string;

  @OptionalKenyanPhone()
  altPhone?: string;

  @OptionalKraPin()
  kraPin?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsBoolean()
  isCredit?: boolean;

  @IsOptional()
  @IsMoney()
  creditLimit?: number;
}

export class UpdateCustomerDto {
  @IsOptional()
  @IsString()
  @Length(1, 160)
  name?: string;

  @IsOptional()
  @IsString()
  businessName?: string;

  @OptionalKenyanPhone()
  phone?: string;

  @OptionalKenyanPhone()
  altPhone?: string;

  @OptionalKraPin()
  kraPin?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsBoolean()
  isCredit?: boolean;

  @IsOptional()
  @IsMoney()
  creditLimit?: number;
}

export class RecordPaymentDto {
  @IsMoney()
  @Min(1)
  amount!: number;

  @IsOptional()
  @IsString()
  note?: string;
}

const ADJUST_TYPES = ['ADJUSTMENT', 'OPENING', 'REFUND', 'WRITE_OFF'] as const;

export class AdjustBalanceDto {
  @IsMoney({ allowNegative: true })
  amount!: number;

  @IsIn(ADJUST_TYPES)
  type!: (typeof ADJUST_TYPES)[number];

  @IsOptional()
  @IsString()
  note?: string;
}

// Held credit (what the shop keeps for a customer) being paid out or cleared. Never a sale.
export class ReleaseCreditDto {
  @IsMoney()
  @Min(1)
  amount!: number;

  // GIVEN: handed to the customer. KEPT: cleared from their balance, kept by the owner.
  @IsIn(['GIVEN', 'KEPT'] as const)
  outcome!: 'GIVEN' | 'KEPT';

  @IsOptional()
  @IsIn(['CASH', 'MPESA'] as const)
  method?: 'CASH' | 'MPESA';

  @IsString()
  @MinLength(3)
  @MaxLength(500)
  note!: string;
}
