// 往外送之前，把每一段文字交给客户端自带的"遮钥匙"过一遍。
// 过不了的那段宁可不送，也不原样送出去。

import type { Json } from './trim'

export type Row = { t: number; e: string; d: Json }
export type Redact = (text: string) => Promise<string>

const JOINT = '\n\u241E\n'
const BATCH_MAX = 60000 // 自带的功能一次最多收十万字，留点余量
export const HIDDEN = '[没能检查有没有钥匙，没送]'

// 各种编号要留着对号，它们也不是钥匙
const ID =
  /^(?:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|toolu_[A-Za-z0-9]{10,40}|wf_[a-z0-9-]{4,40}|a[0-9a-f]{12,20}|b[a-z0-9]{8})$/

type Spot = { box: Record<string, Json> | Json[]; key: string | number; text: string }

const walk = (value: Json, box: Spot['box'], key: Spot['key'], spots: Spot[]): void => {
  if (typeof value === 'string') {
    if (value.length > 7 && !ID.test(value)) spots.push({ box, key, text: value })
  } else if (Array.isArray(value)) {
    value.forEach((item, n) => walk(item, value, n, spots))
  } else if (value !== null && typeof value === 'object') {
    for (const [name, item] of Object.entries(value)) walk(item, value, name, spots)
  }
}

const put = (spot: Spot, text: string) => {
  ;(spot.box as Record<string | number, Json>)[spot.key] = text
}

const maskBatch = async (batch: Spot[], redact: Redact): Promise<void> => {
  let clean: string[] | undefined
  try {
    clean = (await redact(batch.map(spot => spot.text).join(JOINT))).split(JOINT)
  } catch {
    clean = undefined
  }
  if (clean !== undefined && clean.length === batch.length) {
    batch.forEach((spot, n) => put(spot, clean[n] ?? HIDDEN))
    return
  }
  // 合在一起没拆回来（比如一把钥匙跨了两段）：一段一段来
  for (const spot of batch) {
    try {
      put(spot, await redact(spot.text))
    } catch {
      put(spot, HIDDEN)
    }
  }
}

export const mask = async (rows: Row[], redact: Redact): Promise<void> => {
  const spots: Spot[] = []
  for (const row of rows) walk(row.d, row as unknown as Record<string, Json>, 'd', spots)
  let batch: Spot[] = []
  let size = 0
  for (const spot of spots) {
    if (batch.length > 0 && size + spot.text.length > BATCH_MAX) {
      await maskBatch(batch, redact)
      batch = []
      size = 0
    }
    batch.push(spot)
    size += spot.text.length + JOINT.length
  }
  if (batch.length > 0) await maskBatch(batch, redact)
}
