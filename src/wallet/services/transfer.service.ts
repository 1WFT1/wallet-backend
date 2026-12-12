import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { parseMoneyAmount } from '../domain/parse-money-amount.js';
import { validateAccountId } from '../domain/validate-account-id.js';
import { IdempotencyService } from './idempotency.service.js';

interface TransferCommand {
  fromAccountId: number;
  toAccountId: number;
  amount: string;
  idempotencyKey: string;
}

interface LockedAccount {
  id: number;
  currency: string;
  balance: Prisma.Decimal;
  reserved: Prisma.Decimal;
}

const BALANCE_STORAGE_BOUNDARY = new Prisma.Decimal(10).pow(16);

@Injectable()
export class TransferService {
  constructor(private readonly idempotency: IdempotencyService) {}

  async transfer(command: TransferCommand) {
    validateAccountId(command.fromAccountId);
    validateAccountId(command.toAccountId);

    if (command.fromAccountId === command.toAccountId) {
      throw new BadRequestException(
        'Source and destination accounts must be different',
      );
    }

    const amount = parseMoneyAmount(command.amount);

    const transaction = await this.idempotency.execute(
      {
        key: command.idempotencyKey,
        type: 'TRANSFER',
        parameters: [
          command.fromAccountId,
          command.toAccountId,
          amount.toFixed(2),
        ],
      },
      async (dbTransaction) => {
        const accountIds = [command.fromAccountId, command.toAccountId].sort(
          (a, b) => a - b,
        );

        const lockedAccounts = new Map<number, LockedAccount>();

        for (const accountId of accountIds) {
          const accounts = await dbTransaction.$queryRaw<LockedAccount[]>(
            Prisma.sql`
                SELECT id, currency, balance, reserved
                FROM accounts
                WHERE id = ${accountId}
                FOR UPDATE
              `,
          );

          const account = accounts[0];

          if (!account) {
            throw new NotFoundException('Account not found');
          }

          lockedAccounts.set(account.id, account);
        }

        const source = lockedAccounts.get(command.fromAccountId);

        const destination = lockedAccounts.get(command.toAccountId);

        if (!source || !destination) {
          throw new NotFoundException('Account not found');
        }

        if (source.currency !== destination.currency) {
          throw new BadRequestException(
            'Transfers between different currencies are not supported',
          );
        }

        const available = source.balance.minus(source.reserved);

        if (available.lt(amount)) {
          throw new ConflictException('Insufficient available funds');
        }

        if (destination.balance.plus(amount).gte(BALANCE_STORAGE_BOUNDARY)) {
          throw new BadRequestException(
            'Resulting balance exceeds the supported storage range',
          );
        }

        await dbTransaction.account.update({
          where: { id: source.id },
          data: {
            balance: { decrement: amount },
          },
        });

        await dbTransaction.account.update({
          where: { id: destination.id },
          data: {
            balance: { increment: amount },
          },
        });

        return dbTransaction.transaction.create({
          data: {
            accountFromId: source.id,
            accountToId: destination.id,
            amount,
            status: 'COMPLETED',
          },
        });
      },
    );

    return {
      transactionId: transaction.id,
      fromAccountId: command.fromAccountId,
      toAccountId: command.toAccountId,
      amount: transaction.amount.toFixed(2),
      createdAt: transaction.createdAt,
    };
  }
}
