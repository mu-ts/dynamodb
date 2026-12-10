import { KEY_OF_PARTITIONKEY, partitionKey } from "../../decorators/partitionKey"
import { KEY_OF_SORTKEY, sortKey } from "../../decorators/sortKey"
import { TableKey } from "../../model/TableKey"

interface TableBinding {
  table: string
  target: Function
}

export class TableService {
  public static readonly PREFIX: string = 'mu-ts/dynamodb'

  /**
   * Keyed by class prototype so that properties set on an instance (including
   * an own `constructor` or `mu-ts/dynamodb` field) cannot change the table.
   */
  private static readonly bindings: WeakMap<object, TableBinding> = new WeakMap()

  private constructor() {
  }

  public static bind(target: Function, table: string): void {
    this.bindings.set(target.prototype, { table, target })
  }

  public static getName(tableOrObject: string | any): string | undefined {
    if (typeof tableOrObject === 'string') return tableOrObject
    return this.bindingOf(tableOrObject)?.table
  }

  public static keyOf(instance: any): TableKey {
    const metadata: any | undefined = this.bindingOf(instance)?.target[this.PREFIX]
    const partitionkey: any | undefined = metadata?.[KEY_OF_PARTITIONKEY]
    const sortKey: any | undefined = metadata?.[KEY_OF_SORTKEY]

    if (!instance[sortKey]) {
      return {
        [partitionkey]: instance[partitionkey],
      }
    } else {
      return {
        [partitionkey]: instance[partitionkey],
        [sortKey]: instance[sortKey],
      }
    }
  }

  private static bindingOf(classOrInstance: any): TableBinding | undefined {
    if (classOrInstance === null || classOrInstance === undefined) return undefined
    let prototype: any = typeof classOrInstance === 'function' ? classOrInstance.prototype : Object.getPrototypeOf(classOrInstance)
    while (prototype) {
      const binding: TableBinding | undefined = this.bindings.get(prototype)
      if (binding) return binding
      prototype = Object.getPrototypeOf(prototype)
    }
    return undefined
  }
}
