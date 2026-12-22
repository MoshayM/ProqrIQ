import { useEffect, useRef, useCallback } from 'react'
import { api } from '../lib/api'

export interface BatchStreamEvent {
  batchId:   string
  type:      'connected' | 'progress' | 'item_done' | 'item_error' | 'complete' | 'failed'
  completed: number
  failed:    number
  total:     number
  itemId?:   string
  itemName?: string
  error?:    string
}

export function useBatchStream(
  batchId: string | undefined,
  onEvent: (evt: BatchStreamEvent) => void,
  enabled = true,
) {
  const esRef    = useRef<EventSource | null>(null)
  const cbRef    = useRef(onEvent)
  cbRef.current  = onEvent

  const connect = useCallback(() => {
    if (!batchId || !enabled) return
    esRef.current?.close()

    const url = api.bulk.streamUrl(batchId)
    const es  = new EventSource(url, { withCredentials: true })
    esRef.current = es

    es.onmessage = (e) => {
      try {
        const evt = JSON.parse(e.data) as BatchStreamEvent
        cbRef.current(evt)
        if (evt.type === 'complete' || evt.type === 'failed') {
          es.close()
          esRef.current = null
        }
      } catch { /* ignore parse errors */ }
    }

    es.onerror = () => {
      es.close()
      esRef.current = null
    }
  }, [batchId, enabled])

  useEffect(() => {
    connect()
    return () => { esRef.current?.close(); esRef.current = null }
  }, [connect])
}
