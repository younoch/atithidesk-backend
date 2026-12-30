import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { Matches, MaxLength } from 'class-validator';
import {
  BD_MOBILE_REGEX,
  PHONE_MAX,
  PHONE_REGEX,
} from '@/common/validation/limits';

export const toTrimmed = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

// Strip spaces/hyphens, turn "" into null, and store Bangladeshi local
// mobiles as +880...; everything else must already be E.164-ish.
export const toPhone = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const cleaned = value.replace(/[\s-]/g, '');
  if (cleaned === '') return null;
  if (BD_MOBILE_REGEX.test(cleaned)) return `+880${cleaned.slice(1)}`;
  return cleaned;
};

export function IsPhone() {
  return applyDecorators(
    Transform(toPhone),
    MaxLength(PHONE_MAX),
    Matches(PHONE_REGEX, { message: 'Invalid phone' }),
  );
}
