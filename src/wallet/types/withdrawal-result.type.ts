import { Field, GraphQLISODateTime, Int, ObjectType } from '@nestjs/graphql';

@ObjectType('WithdrawalResult')
export class WithdrawalResultType {
  @Field(() => Int)
  transactionId!: number;

  @Field(() => Int)
  accountId!: number;

  @Field(() => String)
  amount!: string;

  @Field(() => GraphQLISODateTime)
  createdAt!: Date;
}
