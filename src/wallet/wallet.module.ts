import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module.js';
import { AccountResolver } from './resolvers/account.resolver.js';
import { UserResolver } from './resolvers/user.resolver.js';
import { MonthlyStatsService } from './services/monthly-stats.service.js';
import { WalletQueryService } from './services/wallet-query.service.js';
import { WalletMutationResolver } from './resolvers/wallet-mutation.resolver.js';
import { DepositService } from './services/deposit.service.js';
import { WalletGraphqlExceptionFilter } from './filters/wallet-graphql-exception.filter.js';
import { IdempotencyService } from './services/idempotency.service.js';
import { WithdrawalService } from './services/withdrawal.service.js';
import { TransferService } from './services/transfer.service.js';
import { AccountTransactionsLoader } from './loaders/account-transactions.loader.js';

@Module({
  imports: [PrismaModule],
  providers: [
    WalletQueryService,
    MonthlyStatsService,
    UserResolver,
    AccountResolver,
    DepositService,
    WalletMutationResolver,
    WalletGraphqlExceptionFilter,
    IdempotencyService,
    WithdrawalService,
    TransferService,
    AccountTransactionsLoader,
  ],
})
export class WalletModule {}
