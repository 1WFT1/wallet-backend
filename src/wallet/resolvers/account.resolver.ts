import { Args, Int, Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { AccountTransactionsLoader } from '../loaders/account-transactions.loader.js';
import { AccountType, TransactionType } from '../types/wallet.types.js';

@Resolver(() => AccountType)
export class AccountResolver {
  constructor(private readonly transactionsLoader: AccountTransactionsLoader) {}

  @ResolveField(() => [TransactionType])
  transactions(
    @Parent() account: AccountType,
    @Args('limit', {
      type: () => Int,
      defaultValue: 50,
    })
    limit: number,
  ): Promise<TransactionType[]> {
    return this.transactionsLoader.load(account.id, limit);
  }
}
