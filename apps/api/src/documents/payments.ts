import { BadRequestException } from '@nestjs/common';
import { PaymentMethod } from '../../generated/prisma/client.js';

export type TenderInput = { method: 'CASH' | 'MPESA'; amount: number };

export type SettledPayments = {
  rows: { method: PaymentMethod; amount: number }[];
  paymentMethod: PaymentMethod;
  changeGiven: number;
};

/**
 * Turns what the customer handed over into what is stored against the bill. The bill is paid in full
 * by cash and/or M-Pesa; anything over is change, and change can only come out of cash.
 */
export function settlePayments(total: number, tenders: TenderInput[] | undefined, fallbackMethod: 'CASH' | 'MPESA' | undefined): SettledPayments {
  const input: TenderInput[] = tenders?.length ? tenders : fallbackMethod && total > 0 ? [{ method: fallbackMethod, amount: total }] : [];
  if (input.length === 0 && total > 0) throw new BadRequestException('Choose how the customer paid');

  const byMethod = new Map<'CASH' | 'MPESA', number>();
  for (const t of input) {
    if (!Number.isInteger(t.amount) || t.amount <= 0) throw new BadRequestException('Each payment must be a whole amount above zero');
    byMethod.set(t.method, (byMethod.get(t.method) || 0) + t.amount);
  }

  const paid = [...byMethod.values()].reduce((a, b) => a + b, 0);
  if (paid < total) throw new BadRequestException(`Payments add up to KSh ${paid}, which is short of the KSh ${total} to pay`);

  const change = paid - total;
  const cash = byMethod.get('CASH') || 0;
  if (change > cash) throw new BadRequestException('Change can only be given out of cash — the amount over the bill is more than the cash paid');

  const rows: { method: PaymentMethod; amount: number }[] = [];
  const keptCash = cash - change;
  if (keptCash > 0) rows.push({ method: PaymentMethod.CASH, amount: keptCash });
  const mpesa = byMethod.get('MPESA') || 0;
  if (mpesa > 0) rows.push({ method: PaymentMethod.MPESA, amount: mpesa });

  return {
    rows,
    paymentMethod: rows.length > 1 ? PaymentMethod.MIXED : rows[0]?.method ?? PaymentMethod.CASH,
    changeGiven: change,
  };
}
