import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import {
  Prisma,
  type Transaction,
  type WalletOperationType,
} from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';

interface IdempotentRequest {
  key: string;
  type: WalletOperationType;
  parameters: readonly (string | number)[];
}

@Injectable()
export class IdempotencyService {
  constructor(private readonly prisma: PrismaService) {}

  async execute(
    request: IdempotentRequest,
    action: (dbTransaction: Prisma.TransactionClient) => Promise<Transaction>,
  ): Promise<Transaction> {
    this.validateKey(request.key);

    const requestHash = createHash('sha256')
      .update(JSON.stringify(['v1', request.type, ...request.parameters]))
      .digest('hex');

    return this.prisma.$transaction(
      async (dbTransaction) => {
        await dbTransaction.$queryRaw(
          Prisma.sql`
            SELECT true AS locked
            FROM pg_advisory_xact_lock(
              hashtextextended(${request.key}::text, 0)
            )
          `,
        );

        const existing = await dbTransaction.walletOperation.findUnique({
          where: { idempotencyKey: request.key },
          include: { transaction: true },
        });

        if (existing) {
          if (
            existing.type !== request.type ||
            existing.requestHash !== requestHash
          ) {
            throw new ConflictException(
              'Idempotency key has already been used ' + 'for another request',
            );
          }

          return existing.transaction;
        }

        const transaction = await action(dbTransaction);

        await dbTransaction.walletOperation.create({
          data: {
            idempotencyKey: request.key,
            type: request.type,
            requestHash,
            transactionId: transaction.id,
          },
        });

        return transaction;
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
        maxWait: 5000,
        timeout: 10000,
      },
    );
  }

  private validateKey(key: string): void {
    if (typeof key !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(key)) {
      throw new BadRequestException(
        'Idempotency key must contain 1–128 letters, ' +
          'digits, underscores or hyphens',
      );
    }
  }
}
