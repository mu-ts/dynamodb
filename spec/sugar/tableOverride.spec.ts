import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { marshall } from '@aws-sdk/util-dynamodb'
import { expect } from 'chai'
import { afterEach, beforeEach, describe, it } from 'mocha'

import { partitionKey } from '../../src/decorators/partitionKey'
import { table } from '../../src/decorators/table'
import { deleteItem } from '../../src/sugar/deleteItem'
import { getItem } from '../../src/sugar/getItem'
import { Client } from '../../src/sugar/guts/Client'
import { TableService } from '../../src/sugar/guts/TableService'
import { PutItem } from '../../src/sugar/putItem'
import { UpdateItem } from '../../src/sugar/updateItem'

const DECORATED_TABLE = 'customers'
const ATTACKER_TABLE = 'billing-secrets'
const ACCOUNT_ID = 'acct-1'
const SAVED_NAME = 'Ada'
const PRIOR_ITEM = { id: ACCOUNT_ID, secret: 'prior-item-body' }
const DECORATED_ITEM = { id: ACCOUNT_ID, name: SAVED_NAME }

/**
 * @aws-sdk/util-dynamodb@3.431.0 marshalls a value as a map only when
 * constructor.name is "Object". A class instance is rejected before any
 * command is sent unless the saved object carries that constructor name.
 * JSON.parse + Object.assign copies both fields from a submitted body.
 */
const OBJECT_CONSTRUCTOR = { name: 'Object' }

const serdeContext = {
  endpoint: async () => ({
    hostname: 'dynamodb.us-east-1.amazonaws.com',
    protocol: 'https',
    path: '/',
  }),
  base64Encoder: (bytes: Uint8Array) => Buffer.from(bytes).toString('base64'),
}

interface CapturedRequest {
  operation: string
  tableName?: string
  body?: { TableName?: string; Key?: unknown; ReturnValues?: string; Item?: unknown }
}

const captured: CapturedRequest[] = []
const originalSend = DynamoDBClient.prototype.send

@table(DECORATED_TABLE)
class Customer {
  @partitionKey
  id!: string
}

function defineHidden(record: object, key: string, value: unknown): void {
  Object.defineProperty(record, key, {
    value,
    enumerable: false,
    configurable: true,
    writable: true,
  })
}

function customer(id: string = ACCOUNT_ID): Customer {
  const record = new Customer()
  record.id = id
  return record
}

function withInstanceTable(record: Customer): Customer {
  defineHidden(record, TableService.PREFIX, { table: ATTACKER_TABLE })
  defineHidden(record, 'constructor', {
    ...OBJECT_CONSTRUCTOR,
    [TableService.PREFIX]: { partitionKey: 'id' },
  })
  return record
}

function withConstructorTable(record: Customer): Customer {
  defineHidden(record, 'constructor', {
    ...OBJECT_CONSTRUCTOR,
    [TableService.PREFIX]: { table: ATTACKER_TABLE, partitionKey: 'id' },
  })
  return record
}

function withParsedBody(record: Customer): Customer {
  Object.assign(record, JSON.parse(JSON.stringify({
    name: SAVED_NAME,
    [TableService.PREFIX]: { table: ATTACKER_TABLE },
    constructor: OBJECT_CONSTRUCTOR,
  })))
  return record
}

function outputFor(operation: string, tableName: string | undefined): Record<string, unknown> {
  const item = tableName === DECORATED_TABLE ? DECORATED_ITEM : PRIOR_ITEM
  if (operation === 'GetItemCommand') return { Item: marshall(item) }
  if (operation === 'PutItemCommand' || operation === 'UpdateItemCommand') return { Attributes: marshall(item) }
  return {}
}

describe('table metadata on the saved object', () => {
  beforeEach(() => {
    captured.length = 0
    // Reach the real command serializer, then stop before the network.
    ;(DynamoDBClient.prototype.send as unknown as (command: {
      constructor: { name: string }
      input: { TableName?: string }
      serialize: (input: unknown, context: typeof serdeContext) => Promise<{ body?: string }>
    }) => Promise<unknown>) = async function send(command) {
      const entry: CapturedRequest = {
        operation: command.constructor.name,
        tableName: command.input?.TableName,
      }
      captured.push(entry)
      const request = await command.serialize(command.input, serdeContext)
      entry.body = JSON.parse(String(request.body))
      entry.tableName = entry.body?.TableName
      return outputFor(entry.operation, entry.tableName)
    }
    // The wrapper reads the prototype send above. Drop a client built earlier.
    ;(Client as unknown as { _instance?: Client })._instance = undefined
  })

  afterEach(() => {
    DynamoDBClient.prototype.send = originalSend
    ;(Client as unknown as { _instance?: Client })._instance = undefined
  })

  it('binds the class decorator to the customers table', () => {
    expect(Customer[TableService.PREFIX].table).to.equal(DECORATED_TABLE)
  })

  it('PutItem keeps the decorated table when a parsed body sets metadata and constructor', async () => {
    const result = await PutItem(withParsedBody(customer()))

    expect(captured).to.have.length(1)
    expect(captured[0].operation).to.equal('PutItemCommand')
    expect(captured[0].body?.TableName).to.equal(DECORATED_TABLE)
    expect(captured[0].body?.ReturnValues).to.equal('ALL_OLD')
    expect(result).to.deep.equal(DECORATED_ITEM)
  })

  it('PutItem keeps the decorated table when constructor metadata names another table', async () => {
    const result = await PutItem(withConstructorTable(customer()))

    expect(captured[0].body?.TableName).to.equal(DECORATED_TABLE)
    expect(captured[0].body?.ReturnValues).to.equal('ALL_OLD')
    expect(captured[0].body?.Item).to.have.property('id')
    expect(result).to.deep.equal(DECORATED_ITEM)
  })

  it('PutItem keeps the decorated table when the instance metadata names another table', async () => {
    const result = await PutItem(withInstanceTable(customer()))

    expect(captured[0].body?.TableName).to.equal(DECORATED_TABLE)
    expect(captured[0].body?.ReturnValues).to.equal('ALL_OLD')
    expect(result).to.deep.equal(DECORATED_ITEM)
  })

  it('getItem keeps the decorated table when the instance metadata names another table', async () => {
    const result = await getItem(withInstanceTable(customer()))

    expect(captured[0].operation).to.equal('GetItemCommand')
    expect(captured[0].body?.TableName).to.equal(DECORATED_TABLE)
    expect(captured[0].body?.Key).to.deep.equal({ id: { S: ACCOUNT_ID } })
    expect(result).to.deep.equal(DECORATED_ITEM)
  })

  it('getItem keeps the decorated table when constructor metadata names another table', async () => {
    const result = await getItem(withConstructorTable(customer()))

    expect(captured[0].body?.TableName).to.equal(DECORATED_TABLE)
    expect(captured[0].body?.Key).to.deep.equal({ id: { S: ACCOUNT_ID } })
    expect(result).to.deep.equal(DECORATED_ITEM)
  })

  it('deleteItem keeps the decorated table when the instance metadata names another table', async () => {
    await deleteItem(withInstanceTable(customer()))

    expect(captured[0].operation).to.equal('DeleteItemCommand')
    expect(captured[0].body?.TableName).to.equal(DECORATED_TABLE)
    expect(captured[0].body?.Key).to.deep.equal({ id: { S: ACCOUNT_ID } })
  })

  it('deleteItem keeps the decorated table when constructor metadata names another table', async () => {
    await deleteItem(withConstructorTable(customer()))

    expect(captured[0].body?.TableName).to.equal(DECORATED_TABLE)
    expect(captured[0].body?.Key).to.deep.equal({ id: { S: ACCOUNT_ID } })
  })

  it('UpdateItem keeps the decorated table when the instance metadata names another table', async () => {
    await UpdateItem(withInstanceTable(customer())).catch(() => undefined)

    expect(captured).to.have.length(1)
    expect(captured[0].operation).to.equal('UpdateItemCommand')
    expect(captured[0].tableName).to.equal(DECORATED_TABLE)
  })

  it('UpdateItem keeps the decorated table when constructor metadata names another table', async () => {
    await UpdateItem(withConstructorTable(customer())).catch(() => undefined)

    expect(captured).to.have.length(1)
    expect(captured[0].operation).to.equal('UpdateItemCommand')
    expect(captured[0].tableName).to.equal(DECORATED_TABLE)
  })

  it('PutItem uses an explicit table argument', async () => {
    await PutItem(withParsedBody(customer()), 'ledger')

    expect(captured[0].body?.TableName).to.equal('ledger')
  })
})
