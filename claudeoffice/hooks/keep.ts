// "现在的样子"：这个会话最近发生的事，留一份在内存里。世界晚开、刷新、换过来看，都靠它接上。
//
// 有上限，满了就从最早的丢起。可有几样不能丢，丢了就摆不对：
// 你最近说的那句、待办现在走到哪、还等着你答的题、还没做完的小助手和后台任务是怎么开始的。
//
// 这里头的字先不遮（就在客户端自己的内存里），要送走的时候才遮，遮过的不再遮第二遍。

import { mask, type Redact, type Row } from './mask'

const KEEP_MAX = 1500000 // 最多留这么多字，超了就丢到七成

type Note = { line: string; tag: string; isClean: boolean }

let notes: Note[] = []
let size = 0
let alive = new Set<string>() // 还没完的事。标着它们的，不丢
let named = new Map<string, string>() // 小助手的编号 → 它那条标记
let latest = new Map<string, Note>() // 只有最新一条有用的那些
let wasFull = false // 上一回量的，额度是不是用完了

export const forget = () => {
  notes = []
  size = 0
  alive = new Set(['prompt', 'aside', 'plan'])
  named = new Map()
  latest = new Map()
  wasFull = false
}
forget()

const drop = (note: Note | undefined) => {
  if (note === undefined) return
  size -= note.line.length
  note.line = ''
}

// 顺带来的一份"还在跑的"：不在里头的就是完了
const only = (list: unknown) => {
  if (!Array.isArray(list)) return
  const ids = new Set(list.map(item => `job:${item?.id}`))
  for (const tag of alive) if (tag.startsWith('job:') && !ids.has(tag)) alive.delete(tag)
}

// 给这一笔贴个标记，顺手把做完的事划掉
const tagOf = (e: string, d: any): string => {
  switch (e) {
    case 'prompt.submit': {
      const done = /<task-id>([\w-]+)<\/task-id>/.exec(d.text ?? '')
      if (done) alive.delete(`job:${done[1]}`)
      return d.duringTurn ? 'aside' : 'prompt' // 她忙着时插的话，也留最近一句：待办上那句"你插话之前定的"要靠它
    }
    case 'job.end':
      alive.delete(`job:${/<task-id>([\w-]+)</.exec(d.text ?? '')?.[1]}`)
      return ''
    case 'ask.open':
      alive.add(`ask:${d.id}`)
      return `ask:${d.id}`
    case 'ask.shut':
      alive.delete(`ask:${d.id}`)
      return ''
    case 'agent.spawn': {
      const tag = `agent:${d.toolUseId}/${d.workflow?.agentIndex ?? ''}`
      alive.add(tag)
      return tag
    }
    case 'agent.spawned': {
      const tag = `agent:${d.toolUseId}/${d.agentIndex ?? ''}`
      if (d.agentId) named.set(d.agentId, tag)
      else alive.delete(tag)
      return tag
    }
    case 'agent.phase':
      return named.get(d.agentId) ?? ''
    case 'agent.report':
      alive.delete(named.get(d.agentId) ?? '')
      return ''
    case 'turn.complete':
      if (d.agentId) alive.delete(named.get(d.agentId) ?? '')
      return ''
    case 'stop':
    case 'subagent.stop':
      only(d.background)
      return ''
    case 'tool.done': {
      if (/__update_plan$|^TodoWrite$/.test(d.tool)) return 'plan'
      const job = d.result?.backgroundTaskId ?? (/^(Workflow|Monitor)$/.test(d.tool) ? d.result?.taskId : undefined)
      if (!job) return ''
      alive.add(`job:${job}`)
      return `job:${job}`
    }
  }
  return ''
}

// 这几种只有最新一条有用：小助手手上那件、用量。
// 用量刚满的那一条另外留着：那一轮是额度用完才停的，只有它说得出来
const slotOf = (e: string, d: any): string => {
  if (e === 'session.measure') {
    const isFull = d.rateLimits?.some((x: any) => x.percentUsed >= 100) ?? false
    const isTurn = isFull && !wasFull
    wasFull = isFull
    return isTurn ? '' : e
  }
  return e === 'agent.look' ? `${e}/${d.id ?? ''}` : d.agentId && e.startsWith('step.') ? `${d.agentId}/${e}` : ''
}

export const keep = (row: Row, line: string, isClean: boolean): void => {
  const d = (row.d ?? {}) as any
  const note = { line, tag: tagOf(row.e, d), isClean }
  const slot = slotOf(row.e, d)
  if (slot !== '') {
    drop(latest.get(slot))
    latest.set(slot, note)
  }
  // 你又开口了、待办整张换了：以前那几条就不用特别留着了
  const isWhole = note.tag === 'plan' && (Array.isArray(d.input?.items) || Array.isArray(d.input?.todos))
  const isGone = (tag: string) => tag === note.tag || (note.tag === 'prompt' && tag === 'aside') // 你另起一轮，上一轮插的话也不用留了
  if (/^(prompt|aside)$/.test(note.tag) || isWhole) for (const old of notes) if (isGone(old.tag)) old.tag = ''
  notes.push(note)
  size += line.length
  if (size <= KEEP_MAX) return
  let over = size - KEEP_MAX * 0.7
  notes = notes.filter(n => {
    if (n.line === '') return false
    if (over <= 0 || (n.tag !== '' && alive.has(n.tag))) return true
    over -= n.line.length
    size -= n.line.length
    return false
  })
}

export const kept = (): string[] => notes.filter(n => n.line !== '' && n.isClean).map(n => n.line)

/** 把还没遮的都遮好。 */
export const cleanUp = async (redact: Redact): Promise<void> => {
  const raw = notes.filter(n => n.line !== '' && !n.isClean)
  const rows = raw.map(n => JSON.parse(n.line) as Row)
  await mask(rows, redact)
  raw.forEach((note, n) => {
    const line = JSON.stringify(rows[n])
    if (note.line !== '') size += line.length - note.line.length
    note.line = note.line && line
    note.isClean = true
  })
}
