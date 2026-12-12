import { Field, GraphQLISODateTime, Int, ObjectType } from '@nestjs/graphql';

@ObjectType('TransferResult')
export class TransferResultType {
  @Field(() => Int)
  transactionId!: number;

  @Field(() => Int)
  fromAccountId!: number;

  @Field(() => Int)
  toAccountId!: number;

  @Field(() => String)
  amount!: string;

  @Field(() => GraphQLISODateTime)
  createdAt!: Date;
}
