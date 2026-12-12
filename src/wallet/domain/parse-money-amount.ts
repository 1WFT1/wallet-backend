import { BadRequestException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';

const MONEY_AMOUNT_PATTERN = /^(0|[1-9]\d{0,15})(\.\d{1,2})?$/;

export function parseMoneyAmount(value: string): Prisma.Decimal {
  if (typeof value !== 'string' || !MONEY_AMOUNT_PATTERN.test(value)) {
    throw new BadRequestException(
      'Amount must contain up to 16 integer digits ' +
        'and up to 2 decimal places',
    );
  }

  const amount = new Prisma.Decimal(value);

  if (amount.lte(0)) {
    throw new BadRequestException('Amount must be greater than zero');
  }

  return amount;
}
