import { Field, InputType, Int } from '@nestjs/graphql';

@InputType()
export class WithdrawalInput {
  @Field(() => Int)
  accountId!: number;

  @Field(() => String)
  amount!: string;

  @Field(() => String)
  idempotencyKey!: string;
}
