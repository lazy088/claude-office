// 一步 = 向模型要一次回复。回复是一小片一小片流过来的。
//
// 名字一到就报一声，她当场就能动起来；字和参数一片片往外送，大屏才跟得上她写的速度；
// 整步完了再送一次完整的，半路才打开世界时靠它补。
// 小助手的只报它在用什么，不送字：二十个一起跑，屏幕上也放不下。

import type { TurnStepChunk, TurnStepInput, TurnStepResult } from 'claude-code'
import { cover, cut, SECRET_NAME, trim, type Json } from './trim'

const BLOCK_MAX = 20000 // 一段话、参数里的一个字段，整步完了最多送这么多字
const HOLD_MAX = 1000000 // 参数要拼完整才能拆开看，最多先攒这么多字

// text：收到的原文。sent：原文送到第几个字了。run：末尾没断开的那串从第几个字开始。
// shown：已经送出去的（遮过的）。isMute：这一段不再边流边送，等整步完了送遮好的那份
type Block = {
  kind: string
  id?: string
  name?: string
  text: string
  sent: number
  run: number
  shown: string
  isMute?: boolean
}
export type Piece = { turnId: string; at: number; kind: string; id?: string; from: number; add: string }
type Ear = {
  hear: (e: string, make: () => Json) => void
  flow: (piece: Piece) => void
  drop: (ids: string[]) => void // 这几件工具作废，不用等它们的下文
}

const block = (kind: string, id?: string, name?: string): Block => ({ kind, id, name, text: '', sent: 0, run: 0, shown: '' })

// 参数传过来是一整串 JSON。拆开再送：连着引号和 \n 一起看，有的钥匙会认不出来。
// 半路断了、拼不完整的就不送内容。
const args = (text: string, max: number): Json => {
  if (text === '') return null
  try {
    return trim(JSON.parse(text), max)
  } catch {
    return null
  }
}

// ---- 边流边送，钥匙也不能漏出去 ----
//
// 一把钥匙会分好几片到。所以末尾那串没断开的字符（8 个以上）先扣着，等它断开了、看清楚了再送。
// 平常的话最多晚一两个词，看不出来。

const SOLID = /[A-Za-z0-9_\-.=+/~]/
const RUN_MIN = 8
// 参数的名字一看就是密码的：值不边流边送
const FIELD = /"([^"\\]{1,80})"\s*:/g

const add = (b: Block, text: string) => {
  b.text += text
  let i = b.text.length
  const low = i - text.length
  while (i > low && SOLID.test(b.text[i - 1]!)) i--
  if (i > low) b.run = i
  if (b.kind !== 'tool' || !text.includes(':')) return
  for (const [, name] of b.text.slice(Math.max(0, low - 90)).matchAll(FIELD)) if (SECRET_NAME.test(name!)) b.isMute = true
}

const safeEnd = (b: Block): number => {
  const end = b.text.length - b.run >= RUN_MIN ? b.run : b.text.length
  const low = Math.max(0, b.sent - 20)
  const at = b.text.slice(low, end).lastIndexOf('-----BEGIN ')
  if (at < 0) return end
  const lock = low + at
  const isOpen = /^-----BEGIN [A-Z ]*PRIVATE KEY/.test(b.text.slice(lock, lock + 60)) && !b.text.includes('-----END ', lock)
  return isOpen ? lock : end
}

const release = (b: Block, isDone: boolean): string => {
  if (b.isMute) return ''
  const end = isDone ? b.text.length : safeEnd(b)
  if (end <= b.sent) return ''
  const from = Math.max(0, b.sent - 60) // 连着前面一点一起看：头几个字母、"Bearer "可能已经送走了
  const out = cover(b.text.slice(from, end), b.sent - from)
  b.sent = end
  b.shown += out
  return out
}

// 主线上正开着的那一步。世界半路打开时，写到一半的字要从头补给它
let current: { turnId: string; blocks: Map<number, Block> } | undefined

export const halfway = (): Piece[] =>
  current === undefined
    ? []
    : [...current.blocks]
        .filter(([, b]) => b.shown !== '')
        .map(([at, b]) => ({ turnId: current!.turnId, at, kind: b.kind, id: b.id, from: 0, add: b.shown }))

export const openStep = (e: TurnStepInput, { hear, flow, drop }: Ear) => {
  const isMain = e.agentId === undefined
  const who = { turnId: e.turnId, index: e.index, agentId: e.agentId ?? null }
  const blocks = new Map<number, Block>()
  const mine = { turnId: e.turnId, blocks }
  let top = -1 // 已经写到第几段了
  let isClosed = false

  if (isMain) {
    current = mine
    hear('step.open', () => who)
  }

  const give = (at: number, b: Block, isDone: boolean) => {
    if (!isMain) return
    const from = b.shown.length
    const out = release(b, isDone)
    if (out !== '') flow({ turnId: e.turnId, at, kind: b.kind, id: b.id, from, add: out })
  }

  // 换到下一段了：前面几段扣着的尾巴都放出去
  const settle = () => {
    for (const [at, b] of blocks) give(at, b, true)
  }

  // 断流以后，客户端会在同一步里从头再写一遍：段号又往回跳了。前面那半截不算，叫过的工具作废
  const again = () => {
    const dead = [...blocks.values()].flatMap(b => b.id ?? [])
    blocks.clear()
    top = -1
    if (!isMain) return
    drop(dead)
    hear('step.again', () => ({ ...who, dead }))
  }

  const piece = (p: TurnStepChunk) => {
    try {
      if (p.kind === 'engine') return
      if (p.kind === 'stop') {
        settle()
        return
      }
      if (p.kind !== 'input') {
        const old = blocks.get(p.index)?.id
        if (p.index < top || (p.kind === 'tool' && old !== undefined && old !== p.id)) again()
        top = p.index
      }
      if (p.kind === 'tool') {
        settle()
        blocks.set(p.index, block('tool', p.id, p.name))
        hear('step.tool', () => ({ ...who, at: p.index, id: p.id, name: p.name }))
        return
      }
      let b = blocks.get(p.index)
      if (b === undefined) {
        if (p.kind === 'input') return // 没见过开头的参数，不知道是谁的
        settle()
        b = block(p.kind)
        blocks.set(p.index, b)
        if (p.kind === 'thinking') hear('step.block', () => ({ ...who, at: p.index, kind: p.kind }))
      }
      const text = p.kind === 'input' ? p.json : p.text
      if (text === '' || b.text.length > HOLD_MAX) return
      add(b, text)
      give(p.index, b, false)
    } catch {
      // 送不出去就算了，不影响客户端
    }
  }

  const close = (out?: TurnStepResult) => {
    if (isClosed) return
    isClosed = true
    if (current === mine) current = undefined
    hear('step.close', () => {
      settle()
      // 只有一段话、又从头写过一遍的，段号看不出来，两遍会接在一起。以最后算数的那份为准
      const said = [...blocks.values()].filter(b => b.kind === 'text')
      const last = out?.answer ?? ''
      if (said.length === 1 && last !== '' && said[0]!.text.length > last.length && said[0]!.text.endsWith(last)) said[0]!.text = last
      return {
        ...who,
        stopReason: out?.stopReason ?? null,
        usage: trim(out?.usage),
        blocks: [...blocks]
          .filter(([, b]) => isMain || b.kind === 'tool')
          .map(([at, b]) => ({
            at,
            kind: b.kind,
            id: b.id ?? null,
            name: b.name ?? null,
            text: b.kind === 'tool' || b.text === '' ? null : cut(b.text, BLOCK_MAX),
            input: b.kind === 'tool' ? args(b.text, isMain ? BLOCK_MAX : 300) : null,
          })),
      }
    })
  }

  return { piece, close }
}
