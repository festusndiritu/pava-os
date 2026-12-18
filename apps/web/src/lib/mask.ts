/**
 * Masking for personal details on documents that get printed or sent on: a quote, invoice or receipt can end up
 * in anyone's hands. The middle is hidden, the ends stay so the customer still recognises it.
 * Not used where the full value is needed: delivery notes, the customer screens, and the eTIMS receipt itself.
 */
function maskMiddle(value: string, keepStart: number, keepEnd: number): string {
  const v = value.trim();
  if (v.length <= keepStart + keepEnd) return v;
  return `${v.slice(0, keepStart)}${'*'.repeat(v.length - keepStart - keepEnd)}${v.slice(-keepEnd)}`;
}

/** `P051234567X` → `P051****67X`. Shows the first 4 and last 3 characters. */
export function maskKraPin(pin: string | null | undefined): string | null {
  return pin?.trim() ? maskMiddle(pin, 4, 3) : null;
}

/** `0712345678` → `0712***678`. Shows the first 4 and last 3 digits. */
export function maskPhone(phone: string | null | undefined): string | null {
  return phone?.trim() ? maskMiddle(phone.replace(/\s+/g, ''), 4, 3) : null;
}
