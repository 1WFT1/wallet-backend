import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';

@Injectable()
export class WalletQueryService {
  constructor(private readonly prisma: PrismaService) {}

  async findUserByName(name: string) {
    if (name.trim().length === 0) {
      throw new BadRequestException('User name must not be empty');
    }

    const users = await this.prisma.user.findMany({
      where: { name },
      select: {
        id: true,
        name: true,
      },
      take: 2,
    });

    if (users.length > 1) {
      throw new BadRequestException(
        'User name is ambiguous; multiple users have this name',
      );
    }

    return users[0] ?? null;
  }

  async findAccountsByUserId(userId: number) {
    const accounts = await this.prisma.account.findMany({
      where: { userId },
      orderBy: { id: 'asc' },
      select: {
        id: true,
        currency: true,
        balance: true,
        reserved: true,
      },
    });

    return accounts.map((account) => ({
      id: account.id,
      currency: account.currency,
      balance: account.balance.toFixed(2),
      available: account.balance.minus(account.reserved).toFixed(2),
    }));
  }
}
