import { Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';

interface MonthlyStatsRow {
  month: string;
  currency: string;
  income: Prisma.Decimal;
  expense: Prisma.Decimal;
  count: number;
}

@Injectable()
export class MonthlyStatsService {
  constructor(private readonly prisma: PrismaService) {}

  async findByUserId(userId: number) {
    const rows = await this.prisma.$queryRaw<MonthlyStatsRow[]>(
      Prisma.sql`
        WITH movements AS (
          SELECT
            to_char(
              t.created_at AT TIME ZONE 'UTC',
              'YYYY-MM'
            ) AS month,
            destination.currency AS currency,
            t.amount AS income,
            0::numeric AS expense
          FROM transactions AS t
          JOIN accounts AS destination
            ON destination.id = t.account_to
          LEFT JOIN accounts AS source
            ON source.id = t.account_from
          WHERE t.status = 'COMPLETED'
            AND destination.user_id = ${userId}
            AND source.user_id IS DISTINCT FROM ${userId}

          UNION ALL

          SELECT
            to_char(
              t.created_at AT TIME ZONE 'UTC',
              'YYYY-MM'
            ) AS month,
            source.currency AS currency,
            0::numeric AS income,
            t.amount AS expense
          FROM transactions AS t
          JOIN accounts AS source
            ON source.id = t.account_from
          LEFT JOIN accounts AS destination
            ON destination.id = t.account_to
          WHERE t.status = 'COMPLETED'
            AND source.user_id = ${userId}
            AND destination.user_id IS DISTINCT FROM ${userId}
        )
        SELECT
          month,
          currency,
          SUM(income) AS income,
          SUM(expense) AS expense,
          COUNT(*)::integer AS count
        FROM movements
        GROUP BY month, currency
        ORDER BY month ASC, currency ASC
      `,
    );

    return rows.map((row) => ({
      month: row.month,
      currency: row.currency,
      income: row.income.toFixed(2),
      expense: row.expense.toFixed(2),
      count: row.count,
    }));
  }
}
