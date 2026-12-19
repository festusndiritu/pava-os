import { IsBoolean, IsIn, IsOptional, IsString, Length, Matches } from 'class-validator';
import { OptionalKenyanPhone } from '../../common/validation/phone.validator.js';

export const TOUCH_TYPES = ['VISIT', 'CALL', 'WHATSAPP', 'PRICES_SENT', 'OTHER'] as const;
export const LEAD_STATUSES = ['PROSPECT', 'DORMANT'] as const;
// Quick follow-up choices; the web resolves each to a date and sends both.
export const FOLLOW_UP_HINTS = ['TOMORROW', 'THIS_WEEK', 'NEXT_WEEK', 'TWO_WEEKS', 'END_OF_MONTH', 'NEXT_MONTH', 'LATER', 'DATE'] as const;

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export class CreateLeadDto {
  @IsString()
  @Length(1, 160)
  name!: string;

  @IsOptional()
  @IsString()
  company?: string;

  @IsOptional()
  @IsString()
  contactRole?: string;

  @OptionalKenyanPhone()
  phone?: string;

  @IsOptional()
  @IsString()
  email?: string;

  @IsOptional()
  @IsString()
  location?: string;

  @IsOptional()
  @IsString()
  source?: string;

  @IsOptional()
  @IsString()
  interest?: string;

  @IsOptional()
  @IsString()
  assignedToId?: string;

  // First entry in the log (what was said at the first meeting).
  @IsOptional()
  @IsString()
  note?: string;

  @IsOptional()
  @IsIn(TOUCH_TYPES)
  touchType?: (typeof TOUCH_TYPES)[number];

  @IsOptional()
  @Matches(DAY)
  followUpAt?: string;

  @IsOptional()
  @IsIn(FOLLOW_UP_HINTS)
  followUpHint?: (typeof FOLLOW_UP_HINTS)[number];
}

export class UpdateLeadDto {
  @IsOptional()
  @IsString()
  @Length(1, 160)
  name?: string;

  @IsOptional()
  @IsString()
  company?: string;

  @IsOptional()
  @IsString()
  contactRole?: string;

  @OptionalKenyanPhone()
  phone?: string;

  @IsOptional()
  @IsString()
  email?: string;

  @IsOptional()
  @IsString()
  location?: string;

  @IsOptional()
  @IsString()
  source?: string;

  @IsOptional()
  @IsString()
  interest?: string;

  @IsOptional()
  @IsString()
  assignedToId?: string;
}

/** `followUpAt: null` clears the follow-up; leaving it out changes nothing. */
export class SetFollowUpDto {
  @IsOptional()
  @Matches(DAY)
  followUpAt?: string | null;

  @IsOptional()
  @IsIn(FOLLOW_UP_HINTS)
  followUpHint?: (typeof FOLLOW_UP_HINTS)[number] | null;
}

export class AddInteractionDto extends SetFollowUpDto {
  @IsIn(TOUCH_TYPES)
  type!: (typeof TOUCH_TYPES)[number];

  @IsOptional()
  @IsString()
  note?: string;

  // Set when the follow-up should change with this touch (followUpAt null = clear it).
  @IsOptional()
  @IsBoolean()
  changeFollowUp?: boolean;
}

export class SetStatusDto {
  @IsIn(LEAD_STATUSES)
  status!: (typeof LEAD_STATUSES)[number];
}
