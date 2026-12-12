import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { parseMoneyAmount } from '../domain/parse-money-amount.js';
import { validateAccountId } from '../domain/validate-account-id.js';
import { IdempotencyService } from './idempotency.service.js';

interface DepositCommand {
  accountId: number;
  amount: string;
  idempotencyKey: string;
}

interface LockedAccount {
  id: number;
  balance: Prisma.Decimal;
}

const BALANCE_STORAGE_BOUNDARY = new Prisma.Decimal(10).pow(16);

@Injectable()
export class DepositService {
  constructor(private readonly idempotency: IdempotencyService) {}

  async deposit(command: DepositCommand) {
    validateAccountId(command.accountId);
    const amount = parseMoneyAmount(command.amount);

    const transaction = await this.idempotency.execute(
      {
        key: command.idempotencyKey,
        type: 'DEPOSIT',
        parameters: [command.accountId, amount.toFixed(2)],
      },
      async (dbTransaction) => {
        const accounts = await dbTransaction.$queryRaw<LockedAccount[]>(
          Prisma.sql`
              SELECT id, balance
              FROM accounts
              WHERE id = ${command.accountId}
              FOR UPDATE
            `,
        );

        const account = accounts[0];

        if (!account) {
          throw new NotFoundException('Account not found');
        }

        if (account.balance.plus(amount).gte(BALANCE_STORAGE_BOUNDARY)) {
          throw new BadRequestException(
            'Resulting balance exceeds the supported storage range',
          );
        }

        await dbTransaction.account.update({
          where: { id: account.id },
          data: {
            balance: { increment: amount },
          },
        });

        return dbTransaction.transaction.create({
          data: {
            accountToId: account.id,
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
