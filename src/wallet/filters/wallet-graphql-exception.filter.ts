import { Catch, HttpException, Logger } from '@nestjs/common';
import { GqlExceptionFilter } from '@nestjs/graphql';
import { GraphQLError } from 'graphql';

const ERROR_CODES: Record<number, string> = {
  400: 'BAD_USER_INPUT',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
};

@Catch()
export class WalletGraphqlExceptionFilter implements GqlExceptionFilter {
  private readonly logger = new Logger(WalletGraphqlExceptionFilter.name);

  catch(exception: unknown): GraphQLError {
    if (exception instanceof HttpException) {
      const status = exception.getStatus();

      if (status < 500) {
        return new GraphQLError(exception.message, {
          extensions: {
            code: ERROR_CODES[status] ?? 'BAD_REQUEST',
            status,
          },
        });
      }
    }

    if (exception instanceof Error) {
      this.logger.error(exception.message, exception.stack);
    } else {
      this.logger.error('An unknown exception was thrown');
    }

    return new GraphQLError('Internal server error', {
      extensions: {
        code: 'INTERNAL_SERVER_ERROR',
        status: 500,
      },
    });
  }
}
