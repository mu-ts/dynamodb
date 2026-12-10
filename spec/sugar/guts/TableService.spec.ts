import { expect } from 'chai'
import { describe, it } from 'mocha'

import { TableService } from '../../../src/sugar/guts/TableService'  // Adjust the import path
import { table } from '../../../src/decorators/table'
import { partitionKey } from '../../../src/decorators/partitionKey'
import { sortKey } from '../../../src/decorators/sortKey'

@table('MockTable')
class MockRecord {
  @partitionKey
  partition?: string

  @sortKey
  sort?: string
}

describe('TableService', () => {
  it('should return table name when a string is provided', () => {
    const result = TableService.getName('TableName')
    expect(result).to.equal('TableName')
  })

  it('should return table name from the decorated class', () => {
    const result = TableService.getName(new MockRecord())
    expect(result).to.equal('MockTable')
  })

  it('should return keyOf for given instance', () => {
    const mockInstance = new MockRecord()
    mockInstance.partition = 'partitionValue'
    mockInstance.sort = 'sortValue'

    const result = TableService.keyOf(mockInstance)
    expect(result).to.deep.equal({
      partition: 'partitionValue',
      sort: 'sortValue'
    })
  })

  it('should return only partition key if sort key is not present', () => {
    const mockInstance = new MockRecord()
    mockInstance.partition = 'partitionValue'

    const result = TableService.keyOf(mockInstance)
    expect(result).to.deep.equal({
      partition: 'partitionValue'
    })
  })
})
