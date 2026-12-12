import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { parseMoneyAmount } from '../domain/parse-money-amount.js';
import { validateAccountId } from '../domain/validate-account-id.js';
import { IdempotencyService } from './idempotency.service.js';

interface WithdrawalCommand {
  accountId: number;
  amount: string;
  idempotencyKey: string;
}

interface LockedAccount {
  id: number;
  balance: Prisma.Decimal;
  reserved: Prisma.Decimal;
}

@Injectable()
export class WithdrawalService {
  constructor(private readonly idempotency: IdempotencyService) {}

  async withdraw(command: WithdrawalCommand) {
    validateAccountId(command.accountId);
    const amount = parseMoneyAmount(command.amount);

    const transaction = await this.idempotency.execute(
      {
        key: command.idempotencyKey,
        type: 'WITHDRAWAL',
        parameters: [command.accountId, amount.toFixed(2)],
      },
      async (dbTransaction) => {
        const accounts = await dbTransaction.$queryRaw<LockedAccount[]>(
          Prisma.sql`
              SELECT id, balance, reserved
              FROM accounts
              WHERE id = ${command.accountId}
              FOR UPDATE
            `,
        );

        const account = accounts[0];

        if (!account) {
          throw new NotFoundException('Account not found');
        }

        const available = account.balance.minus(account.reserved);

        if (available.lt(amount)) {
          throw new ConflictException('Insufficient available funds');
        }

        await dbTransaction.account.update({
          where: { id: account.id },
          data: {
            balance: { decrement: amount },
          },
        });

        return dbTransaction.transaction.create({
          data: {
            accountFromId: account.id,
            amount,
            status: 'COMPLETED',
          },
        });
      },
    );

    return {
      transactionId: transaction.id,
      accountId: command.accountId,
      amount: transaction.amount.toFixed(2),
      createdAt: transaction.createdAt,
    };
  }
}
