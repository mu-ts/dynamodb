import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { LoggerService } from '@mu-ts/logger'
import { expect } from 'chai'
import { afterEach, beforeEach, describe, it } from 'mocha'

import { Client } from '../../../src/sugar/guts/Client'
import { deleteItem } from '../../../src/sugar/deleteItem'
import { getItem } from '../../../src/sugar/getItem'
import { PutItem } from '../../../src/sugar/putItem'
import { UpdateItem } from '../../../src/sugar/updateItem'

/**
 * Canaries stand in for a customer key and attribute. They are not secrets.
 * Logs must not contain them when LOG_LEVEL is unset (logger default: info).
 */
const KEY_VALUE = 'placeholder-record-key'
const ATTRIBUTE_VALUE = 'placeholder-record-attribute'
const TABLE_NAME = 'Customers'

const METADATA = 'mu-ts/dynamodb'

type SendFn = DynamoDBClient['send']

/** Plain records are a documented helper input and marshall to a DynamoDB item. */
function plainRecord(): { id: string, note: string } {
  return { id: KEY_VALUE, note: ATTRIBUTE_VALUE }
}

/**
 * UpdateItem reads the table name and key fields from constructor metadata,
 * which is the shape written by the table and partitionKey decorators.
 */
function decoratedRecord(): { id: string, note: string } {
  class CustomerRecord {
    public id: string = KEY_VALUE

    public note: string = ATTRIBUTE_VALUE
  }

  ;(CustomerRecord as unknown as Record<string, unknown>)[METADATA] = {
    table: TABLE_NAME,
    partitionKey: 'id',
  }

  return new CustomerRecord()
}

function resetClientAndLogger(): void {
  delete process.env.LOG_LEVEL
  const loggerService = LoggerService as unknown as {
    defaultLevels?: unknown
    cache?: Record<string, unknown>
  }
  loggerService.defaultLevels = undefined
  loggerService.cache = {}
  ;(Client as unknown as { _instance?: Client })._instance = undefined
}

describe('item helpers do not copy keys or attributes into process logs', () => {
  let captured: string[]
  let sentInputs: string[]
  let originalSend: SendFn
  const originalConsole = {
    debug: console.debug,
    log: console.log,
    info: console.info,
    warn: console.warn,
    error: console.error,
  }
  const originalStdoutWrite = process.stdout.write.bind(process.stdout)
  const originalStderrWrite = process.stderr.write.bind(process.stderr)

  beforeEach(() => {
    captured = []
    sentInputs = []
    resetClientAndLogger()

    const record = (args: unknown[]): void => {
      captured.push(args.map((arg) => (typeof arg === 'string' ? arg : JSON.stringify(arg))).join(' '))
    }

    console.debug = (...args: unknown[]) => {
      record(args)
    }
    console.log = (...args: unknown[]) => {
      record(args)
    }
    console.info = (...args: unknown[]) => {
      record(args)
    }
    console.warn = (...args: unknown[]) => {
      record(args)
    }
    console.error = (...args: unknown[]) => {
      record(args)
    }

    process.stdout.write = ((chunk: string | Uint8Array, ...rest: unknown[]) => {
      captured.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'))
      return originalStdoutWrite(chunk as never, ...(rest as never[]))
    }) as typeof process.stdout.write
    process.stderr.write = ((chunk: string | Uint8Array, ...rest: unknown[]) => {
      captured.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'))
      return originalStderrWrite(chunk as never, ...(rest as never[]))
    }) as typeof process.stderr.write

    originalSend = DynamoDBClient.prototype.send
    DynamoDBClient.prototype.send = (async (command: { input?: unknown }) => {
      sentInputs.push(JSON.stringify(command?.input))
      return {
        $metadata: { httpStatusCode: 200 },
        Attributes: { id: { S: 'returned-id' } },
        Item: { id: { S: 'returned-id' } },
      }
    }) as SendFn
  })

  afterEach(() => {
    console.debug = originalConsole.debug
    console.log = originalConsole.log
    console.info = originalConsole.info
    console.warn = originalConsole.warn
    console.error = originalConsole.error
    process.stdout.write = originalStdoutWrite as typeof process.stdout.write
    process.stderr.write = originalStderrWrite as typeof process.stderr.write
    DynamoDBClient.prototype.send = originalSend
    resetClientAndLogger()
  })

  function loggedText(): string {
    return captured.join('\n')
  }

  function assertValuesStayOutOfLogs(sent: string): void {
    expect(sent, 'the DynamoDB request must still carry the record').to.include(KEY_VALUE)
    expect(sent, 'the DynamoDB request must still carry the record').to.include(ATTRIBUTE_VALUE)
    const logs = loggedText()
    expect(logs, 'process logs must not contain the key value').to.not.include(KEY_VALUE)
    expect(logs, 'process logs must not contain the attribute value').to.not.include(ATTRIBUTE_VALUE)
  }

  it('getItem does not log the key or attributes when LOG_LEVEL is unset', async () => {
    await getItem(plainRecord(), TABLE_NAME)
    expect(sentInputs).to.have.length(1)
    assertValuesStayOutOfLogs(sentInputs[0])
  })

  it('PutItem does not log the key or attributes when LOG_LEVEL is unset', async () => {
    await PutItem(plainRecord(), TABLE_NAME)
    expect(sentInputs).to.have.length(1)
    assertValuesStayOutOfLogs(sentInputs[0])
  })

  it('deleteItem does not log the key or attributes when LOG_LEVEL is unset', async () => {
    await deleteItem(plainRecord(), TABLE_NAME)
    expect(sentInputs).to.have.length(1)
    assertValuesStayOutOfLogs(sentInputs[0])
  })

  it('UpdateItem does not log the key or attributes when LOG_LEVEL is unset', async () => {
    await UpdateItem(decoratedRecord())
    expect(sentInputs).to.have.length(1)
    assertValuesStayOutOfLogs(sentInputs[0])
  })
})
