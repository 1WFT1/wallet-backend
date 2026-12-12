import { Args, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { WalletQueryService } from '../services/wallet-query.service.js';
import { MonthlyStatsService } from '../services/monthly-stats.service.js';
import {
  AccountType,
  UserType,
  MonthlyStatsType,
} from '../types/wallet.types.js';

@Resolver(() => UserType)
export class UserResolver {
  constructor(
    private readonly walletQuery: WalletQueryService,
    private readonly monthlyStatsService: MonthlyStatsService,
  ) {}

  @Query(() => UserType, { nullable: true })
  user(@Args('name', { type: () => String }) name: string) {
    return this.walletQuery.findUserByName(name);
  }

  @ResolveField(() => [AccountType])
  accounts(@Parent() user: UserType) {
    return this.walletQuery.findAccountsByUserId(user.id);
  }

  @ResolveField(() => [MonthlyStatsType])
  monthlyStats(@Parent() user: UserType) {
    return this.monthlyStatsService.findByUserId(user.id);
  }
}
