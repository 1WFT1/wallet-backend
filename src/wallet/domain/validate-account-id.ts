import { BadRequestException } from '@nestjs/common';

export function validateAccountId(accountId: number): void {
  if (!Number.isInteger(accountId) || accountId < 1 || accountId > 2147483647) {
    throw new BadRequestException('Invalid account ID');
  }
}
