import { Field, GraphQLISODateTime, ObjectType, Int } from '@nestjs/graphql';

@ObjectType('Transaction')
export class TransactionType {
  @Field(() => String)
  amount!: string;

  @Field(() => GraphQLISODateTime)
  createdAt!: Date;
}

@ObjectType('Account')
export class AccountType {
  id!: number;

  @Field(() => String)
  currency!: string;

  @Field(() => String)
  balance!: string;

  @Field(() => String)
  available!: string;
}

@ObjectType('MonthlyStats')
export class MonthlyStatsType {
  @Field(() => String)
  month!: string;

  @Field(() => String)
  currency!: string;

  @Field(() => String)
  income!: string;

  @Field(() => String)
  expense!: string;

  @Field(() => Int)
  count!: number;
}

@ObjectType('User')
export class UserType {
  // Internal field used to load accounts.
  // Not exposed in the GraphQL schema.
  id!: number;

  @Field(() => String)
  name!: string;

  @Field(() => [AccountType])
  accounts!: AccountType[];

  @Field(() => [MonthlyStatsType])
  monthlyStats!: MonthlyStatsType[];
}
