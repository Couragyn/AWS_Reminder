import {
  APIGatewayProxyHandler,
  APIGatewayProxyEvent,
  Context,
  APIGatewayProxyResult,
} from 'aws-lambda';

/**
 * Execute an API Gateway handler and return the result
 * @param handler The Lambda handler function to execute
 * @param event The API Gateway proxy event
 * @param context The Lambda execution context
 * @returns The API Gateway proxy result
 * Note: The third parameter to handler is the Lambda callback (deprecated but required by type signature)
 */
export async function executeHandler(
  handler: APIGatewayProxyHandler,
  event: APIGatewayProxyEvent,
  context: Context
): Promise<APIGatewayProxyResult> {
  return handler(event, context, () => {}) as Promise<APIGatewayProxyResult>;
}
