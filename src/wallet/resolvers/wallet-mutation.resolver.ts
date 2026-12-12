import { UseFilters } from '@nestjs/common';
import { Args, Mutation, Resolver } from '@nestjs/graphql';
import { WalletGraphqlExceptionFilter } from '../filters/wallet-graphql-exception.filter.js';
import { DepositInput } from '../inputs/deposit.input.js';
import { WithdrawalInput } from '../inputs/withdrawal.input.js';
import { DepositService } from '../services/deposit.service.js';
import { WithdrawalService } from '../services/withdrawal.service.js';
import { DepositResultType } from '../types/deposit-result.type.js';
import { WithdrawalResultType } from '../types/withdrawal-result.type.js';
import { TransferInput } from '../inputs/transfer.input.js';
import { TransferService } from '../services/transfer.service.js';
import { TransferResultType } from '../types/transfer-result.type.js';

@Resolver()
@UseFilters(WalletGraphqlExceptionFilter)
export class WalletMutationResolver {
  constructor(
    private readonly depositService: DepositService,
    private readonly withdrawalService: WithdrawalService,
    private readonly transferService: TransferService,
  ) {}

  @Mutation(() => DepositResultType)
  deposit(
    @Args('input', { type: () => DepositInput })
    input: DepositInput,
  ) {
    return this.depositService.deposit(input);
  }

  @Mutation(() => WithdrawalResultType)
  withdraw(
    @Args('input', { type: () => WithdrawalInput })
    input: WithdrawalInput,
  ) {
    return this.withdrawalService.withdraw(input);
  }

  @Mutation(() => TransferResultType)
  transfer(
    @Args('input', { type: () => TransferInput })
    input: TransferInput,
  ) {
    return this.transferService.transfer(input);
  }
}
