import { Field, GraphQLISODateTime, Int, ObjectType } from '@nestjs/graphql';

@ObjectType('DepositResult')
export class DepositResultType {
  @Field(() => Int)
  transactionId!: number;

  @Field(() => Int)
  accountId!: number;

  @Field(() => String)
  amount!: string;

  @Field(() => GraphQLISODateTime)
  createdAt!: Date;
}
