import {
  DynamoDBClient, ServiceInputTypes, ServiceOutputTypes,  
} from "@aws-sdk/client-dynamodb"
import { Logger, LoggerService } from "@mu-ts/logger"

export class Client {
  private static _instance: Client

  private readonly logger: Logger

  private readonly client: Promise<DynamoDBClient>

  private constructor() {
    this.logger = LoggerService.named(this.constructor.name)
    this.client = new Promise((resolve) => resolve(new DynamoDBClient({ region: process.env.REGION || process.env.AWS_REGION || process.env.AWS_LAMBDA_REGION })))
    this.logger.debug('init()')
  }

  /**
   * Sends the command to DynamoDB. Command inputs carry keys and item attributes,
   * so only the command name and table name are logged.
   */
  public async send<Input extends ServiceInputTypes, Output extends ServiceOutputTypes>(command: Input): Promise<Output> {
    this.logger.trace('send()', 'input', Client.describe(command))
    const client: DynamoDBClient = await this.client
    const response: Output = await client.send<Input, Output>(command as any)
    // It is unsafe to log the repsonse as it will have circular references.
    this.logger.trace('send()', 'response recieve')
    return response
  }

  private static describe(command: unknown): { command: string, table?: string } {
    const name: unknown = (command as { constructor?: { name?: unknown } } | undefined)?.constructor?.name
    const table: unknown = (command as { input?: { TableName?: unknown } } | undefined)?.input?.TableName
    return {
      command: typeof name === 'string' ? name : 'unknown',
      ...(typeof table === 'string' ? { table } : {}),
    }
  }

  public static instance() {
    if (this._instance) return this._instance
    this._instance = new Client()
    return this._instance
  }
}