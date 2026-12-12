import { BadRequestException, Injectable, Scope } from '@nestjs/common';
import DataLoader from 'dataloader';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';

interface HistoryKey {
  accountId: number;
  limit: number;
}

interface HistoryItem {
  amount: string;
  createdAt: Date;
}

interface HistoryRow {
  accountId: number;
  limit: number;
  amount: Prisma.Decimal;
  createdAt: Date;
}

@Injectable({ scope: Scope.REQUEST })
export class AccountTransactionsLoader {
  private readonly loader: DataLoader<HistoryKey, HistoryItem[], string>;

  constructor(private readonly prisma: PrismaService) {
    this.loader = new DataLoader<HistoryKey, HistoryItem[], string>(
      (keys) => this.loadBatch(keys),
      {
        cacheKeyFn: (key) => this.keyOf(key),
        maxBatchSize: 100,
      },
    );
  }

  load(accountId: number, limit: number) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new BadRequestException(
        'Transaction limit must be an integer between 1 and 100',
      );
    }

    return this.loader.load({ accountId, limit });
  }

  private keyOf(key: HistoryKey): string {
    return `${key.accountId}:${key.limit}`;
  }

  private async loadBatch(
    keys: readonly HistoryKey[],
  ): Promise<HistoryItem[][]> {
    const requests = JSON.stringify(
      keys.map((key) => ({
        account_id: key.accountId,
        row_limit: key.limit,
      })),
    );

    const rows = await this.prisma.$queryRaw<HistoryRow[]>(
      Prisma.sql`
        SELECT
          requested.account_id AS "accountId",
          requested.row_limit AS "limit",
          history.amount,
          history.created_at AS "createdAt"
        FROM jsonb_to_recordset(${requests}::jsonb)
          AS requested(
            account_id integer,
            row_limit integer
          )
        CROSS JOIN LATERAL (
          SELECT
            t.id,
            t.amount,
            t.created_at
          FROM transactions AS t
          WHERE t.account_from = requested.account_id
             OR t.account_to = requested.account_id
          ORDER BY t.created_at DESC, t.id DESC
          LIMIT requested.row_limit
        ) AS history
        ORDER BY
          requested.account_id,
          requested.row_limit,
          history.created_at DESC,
          history.id DESC
      `,
    );

    const grouped = new Map<string, HistoryItem[]>();

    for (const row of rows) {
      const key = this.keyOf(row);

      let items = grouped.get(key);

      if (!items) {
        items = [];
        grouped.set(key, items);
      }

      items.push({
        amount: row.amount.toFixed(2),
        createdAt: row.createdAt,
      });
    }

    return keys.map((key) => grouped.get(this.keyOf(key)) ?? []);
  }
}
