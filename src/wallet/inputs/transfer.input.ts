import { Field, InputType, Int } from '@nestjs/graphql';

@InputType()
export class TransferInput {
  @Field(() => Int)
  fromAccountId!: number;

  @Field(() => Int)
  toAccountId!: number;

  @Field(() => String)
  amount!: string;

  @Field(() => String)
  idempotencyKey!: string;
}
