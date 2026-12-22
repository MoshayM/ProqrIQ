import { EventEmitter } from 'events'

export interface BatchProgressEvent {
  batchId:    string
  type:       'progress' | 'item_done' | 'item_error' | 'complete' | 'failed'
  completed:  number
  failed:     number
  total:      number
  itemId?:    string
  itemName?:  string
  error?:     string
}

class BatchEventBus extends EventEmitter {}
export const batchBus = new BatchEventBus()
batchBus.setMaxListeners(200)

export function emitBatchProgress(evt: BatchProgressEvent) {
  batchBus.emit(`batch:${evt.batchId}`, evt)
}
