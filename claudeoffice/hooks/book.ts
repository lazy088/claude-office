// 传话：听到一件事，只在内存里记一笔就放行；遮钥匙、往外送，都放到定时器里做，不占客户端的时间。
//
// 世界没开：不联网，也不遮，只隔几秒看一眼那个小文件在不在。
// 世界开着：有新的，几十毫秒内送一趟；它说"再来一份"，就把"现在的样子"整份送过去。
// 送不出去就当它关了，回头再看。哪一步出了错都不往外抛，不影响客户端。

import type { EngineInterface, SessionMessage, ToolUseSummary } from 'claude-code'
import { cleanUp, forget, keep, kept } from './keep'
import { bill, fill, load, lost, note, oldBill, save, wipe } from './ledger'
import { mask, type Row } from './mask'
import { halfway, type Piece } from './step'
import { cut, trim, type Json } from './trim'

const SOON_MS = 60 // 有新的，最多等这么久就送
const TICK_MS = 1000 // 没新的，也隔这么久报个平安，顺便问问要不要再来一份
const LOOK_MS = 3000 // 世界没开时，隔多久看一眼
const LOOK_MAX = 30000 // 小文件在、却连不上：越敲越疏，最疏这么久一次
const AGENTS_MS = 2000 // 有小助手在跑时，隔多久看一眼用了多少 Token

const BODY_MAX = 900000 // 一趟最多送这么多字
const FRESH_MAX = 5000 // 还没来得及处理的，最多攒这么多笔

type World = { url: string; key: string; reply: string }

let kick: (() => void) | undefined // 过一小会儿送一趟
let sid = ''
let about: { [key: string]: Json } = {}
let head: string[] = [] // 装上之前就有的对话
let ready: Promise<void> = Promise.resolve() // 上面这份备好了没有
let fresh: Row[] = []
let world: World | undefined
let open = false // 那边有窗口在看
let owed = false // 那边要整份"现在的样子"
let planned = false
let turning = false
let isQuiet = true // 上回报平安以后，还没往那边送过东西
let posts = 0 // 送成过几趟

/** 听到一件事。`make` 出错就算了，不会影响客户端。 */
export function hear(e: string, make: () => unknown, t = Date.now()): void {
  if (fresh.length >= FRESH_MAX) return
  try {
    fresh.push({ t, e, d: make() as Json })
  } catch {
    return
  }
  soon()
}

/** 一段段流过来的字：接在上一片后面，攒到下一趟一起送。没人看就不攒。 */
export function flow(piece: Piece): void {
  if (!open) return
  const last = fresh[fresh.length - 1]
  const d = last?.e === 'step.piece' ? (last.d as unknown as Piece) : undefined
  const isNext = d !== undefined && d.turnId === piece.turnId && d.at === piece.at && piece.from === d.from + d.add.length
  if (isNext) d.add += piece.add
  else hear('step.piece', () => ({ ...piece, id: piece.id ?? null }))
}

function soon(): void {
  if (kick === undefined || !open || planned) return
  planned = true
  kick()
}

// ---- 送一趟 ----

async function post($: EngineInterface, body: string, more = ''): Promise<void> {
  if (world === undefined) return
  isQuiet = false
  const answer = await $.http.fetch(world.url + more, {
    method: 'POST',
    headers: { 'x-key': world.key, 'content-type': 'text/plain; charset=utf-8' },
    body,
    timeoutMs: 5000,
    redirect: 'manual',
  })
  const said = JSON.parse(answer.text)
  if (!answer.ok || said.k !== world.reply) throw new Error('对面不是它')
  posts += 1
  open = said.open === true
  if (said.again === true) owed = true
}

async function send($: EngineInterface, lines: string[]): Promise<void> {
  let body = ''
  for (const line of lines) {
    if (body !== '' && body.length + line.length > BODY_MAX) {
      await post($, body)
      body = ''
    }
    body += `${line}\n`
  }
  await post($, body)
}

const line = (e: string, d: Json) => JSON.stringify({ t: Date.now(), e, d })

// 流过来的字，客户端自带的那道也过一遍。认出有钥匙的那一片就不送：遮过以后字数变了，
// 后面的接不上。世界那边会等这一步写完，拿遮好的整份。
async function passed($: EngineInterface, rows: Row[]): Promise<Row[]> {
  const out: Row[] = []
  for (const row of rows) {
    const text = row.e === 'step.piece' ? (row.d as unknown as Piece).add : ''
    if (text === '' || (await $.session.redact(text).catch(() => '')) === text) out.push(row)
  }
  return out
}

// 整份"现在的样子"。写到一半的那一步，从头补给它
async function whole($: EngineInterface, half: Piece[]): Promise<string[]> {
  await ready.catch(() => undefined)
  const use = await $.session.usage().catch(() => undefined)
  const info = await $.session.info().catch(() => undefined)
  await cleanUp(text => $.session.redact(text))
  const top: Row = { t: Date.now(), e: 'past', d: trim({ on: true, ...about, state: info?.state?.status, mail: true }) } // mail：这个会话收得了信
  await mask([top], text => $.session.redact(text))
  const doing = half.map(p => ({ t: Date.now(), e: 'step.piece', d: { ...p, id: p.id ?? null } }))
  return [
    JSON.stringify(top),
    ...head,
    ...kept(),
    ...(await passed($, doing)).map(row => JSON.stringify(row)),
    ...(use ? [line('session.measure', trim({ context: use.context, rateLimits: use.rateLimits }))] : []),
    line('past', { on: false }),
  ]
}

async function turn($: EngineInterface, isBeat = false): Promise<void> {
  if (turning) return
  turning = true
  try {
    // 这两样要同一刻取：后面再来的字，都接在这一刻之后
    let rows = fresh
    const half = owed ? halfway() : []
    fresh = []
    const isLive = world !== undefined && open && !owed
    if (isLive) {
      await mask(rows.filter(row => row.e !== 'step.piece'), text => $.session.redact(text))
      rows = await passed($, rows)
    }
    const lines = rows.map(row => JSON.stringify(row))
    rows.forEach((row, n) => row.e !== 'step.piece' && keep(row, lines[n]!, isLive))
    if (world === undefined) return
    if (owed) {
      owed = false
      await send($, await whole($, half))
    } else if (isLive && lines.length > 0) {
      await send($, lines)
    } else if (isBeat) {
      await post($, '')
    }
  } catch {
    if (world !== undefined) lose()
  } finally {
    turning = false
    if (fresh.length > 0 || owed) soon()
  }
}

// ---- 世界开着没有 ----

let waited = 0
let looking = false
let stale = '' // 上回敲不开的那把口令。没正常关的世界会把旧的小文件留在那儿
let gap = 0 // 还是那把：隔多久再敲一次，越敲越疏
let left = 0

function lose(): void {
  stale = world?.key ?? ''
  world = undefined
  open = owed = false
}

/** 有窗口开着、在看：它在哪儿。没有就是空的。 */
export const door = () => (open ? world : undefined)

/** 往窗口送成过几趟。没新的也隔两秒报一趟平安，所以平时一直在涨。 */
export const delivered = () => posts

async function look($: EngineInterface): Promise<void> {
  if (looking || world !== undefined || sid === '') return
  looking = true
  waited = 0
  try {
    const home = await $.env.get('USERPROFILE') ?? await $.env.get('HOME')
    const path = `${home}/.claude-office-world/live.json`
    if (!home || !(await $.fs.exists(path))) return
    const note = JSON.parse(await $.fs.read(path))
    if (!Number.isInteger(note.port) || typeof note.key !== 'string' || typeof note.reply !== 'string') return
    if (note.key !== stale) gap = left = 0
    if ((left -= LOOK_MS) > 0) return
    left = gap = Math.min(gap * 2 || LOOK_MS, LOOK_MAX)
    world = { url: `http://127.0.0.1:${note.port}/rows?s=${sid}`, key: note.key, reply: note.reply }
    await post($, '') // 先空着手敲一下门：回话钥匙对得上，才送内容
    gap = left = 0
    if (open) owed = true // 断过一次，中间漏了什么说不清，整份重来
    if (owed) soon()
  } catch {
    if (world !== undefined) lose()
  } finally {
    looking = false
  }
}

function tick($: EngineInterface): void {
  if (world === undefined) {
    waited += TICK_MS
    if (waited >= LOOK_MS) void look($)
    if (fresh.length > 0) void turn($)
  } else {
    void turn($, isQuiet)
    isQuiet = true
  }
}

// ---- 小助手用了多少 Token：没有"变了告诉我"的口子，有人在看时隔一会儿瞄一眼 ----

const tokens = new Map<string, number>()
let watching = false

export const watchAgents = () => {
  watching = true
}

async function count($: EngineInterface): Promise<void> {
  if (!watching || !open) return
  try {
    const list = await $.agent.list()
    for (const a of list) {
      if (tokens.get(a.id) === a.tokenCount) continue
      tokens.set(a.id, a.tokenCount)
      hear('agent.look', () => ({ id: a.id, tokenCount: a.tokenCount }))
    }
    watching = list.some(a => a.taskStatus === 'running' || a.taskStatus === 'pending')
  } catch {
    watching = false
  }
}

// ---- 没有下文的工具：叫了工具，却没等到"干完了"也没等到"没干成" ----
//
// 多半是你点了拒绝。没有专门的口子报这件事（能报的那个，光是挂上就会让网页搜索
// 不能转到后台），所以等这一步过去了，看一眼对话记录里那次工具的结果。

const calls = new Map<string, string>()
let strays: [id: string, name: string][] = []

export const toolCalled = (id: string, name: string) => {
  calls.set(id, name)
}

export const toolSettled = (id: string) => {
  calls.delete(id)
}

/** 断流重来，前面那半截里叫的工具作废：不用等下文，也不去查。 */
export const dropped = (ids: string[]) => ids.forEach(toolSettled)

/** 又往下走了一步：之前叫的工具要是还没下文，就去查。 */
export function movedOn($: EngineInterface): void {
  strays.push(...calls)
  strays = strays.slice(-50)
  calls.clear()
  void lookUp($, false)
}

// 平时没下文的，是没让做、半路停了的那些。公司管着的账号里，"干完了"那一声我们收不到（classic 开头的钩子都跳过），
// 件件都没下文：做成了没有、结果是什么，全从对话记录里补。isLast：查过一回了，这回还没有就算没有
async function lookUp($: EngineInterface, isLast: boolean): Promise<void> {
  if (strays.length === 0) return
  const asked = strays
  strays = []
  let uses: ToolUseSummary[] = []
  try {
    const past = await $.session.messages({ last: 12 + asked.length * 2 })
    if (Array.isArray(past)) uses = past.flatMap(row => ('toolUses' in row && row.toolUses) || [])
  } catch {
    // 查不到就只说"没有下文"
  }
  for (const [id, name] of asked) {
    const use = uses.find(item => item.tool_use_id === id)
    if (use?.text === undefined && !isLast) {
      strays.push([id, name])
    } else if (use?.text === undefined || use.isError) {
      hear('tool.stray', () => ({ id, name, text: cut(use?.text ?? '', 1500) }))
    } else {
      const at = Date.now()
      note(at, use.tool, use.input, use.result)
      hear('tool.done', () => trim({ id, tool: use.tool, input: use.input, result: use.result }), at)
    }
  }
  void save($).catch(() => undefined)
}

// ---- 装上之前就有的对话 ----

const PAST_LAST = 240 // 往回看这么多条消息
const PAST_MAX = 300000 // 从最近的往回补，补满这么多字为止
const PAST_TEXT = 800 // 工具的参数和结果，每段留这么多字，够看个大概

// 也记在你那边，却不是你说的：机器替你带的话、加载工具的回执、图片的附注
const MACHINE = /^(?:<[a-z][\w-]*[ />]|\[(?:SYSTEM NOTIFICATION|Image: )|Tool loaded\.$|\w+ hook feedback:\n)/i
// 客户端攒着的提醒，会夹在一句话前头。那不是谁说的，剥掉再看；整句都是提醒的，原样留着
export const bare = (text: string): string =>
  text.replace(/^(?:\s*<system-reminder\b[^>]*>[\s\S]*?<\/system-reminder>)+\s*/, '') || text
// 里头也有真来信的：你开的会话干完了一轮、盯着的 PR 有了动静。客户端写"收到消息"，字不用带
const LETTER = /^<(?:side-sessions-event|ci-monitor-event|github-webhook-activity)\b/
// 客户端压缩过，开头就是它写的总结；再往前的，它不给。总结前面有时先有两行它自己的记号，比如"里头有别人写的东西"
const TIDY = /^(?:<[a-z][\w-]*\/>[\s\S]{0,600}?\n)?This session is being continued from a previous conversation/
// 斜杠命令和技能，存下来是几个标签。名字带斜杠的是你打的，不带的是她自己用的
const COMMAND = /^<command-(?:name|message)>/
const inTag = (text: string, tag: string) => new RegExp(`<${tag}>([^]*?)</${tag}>`).exec(text)?.[1]?.trim() ?? ''
const isPlan = (tool: string) => /__update_plan$|^TodoWrite$/.test(tool)

// 她一口气叫了好几样的时候，旧记录里是一样一条，中间还夹着先做完的结果，看不出哪几样是一批。
// 平时用不着分。只有给你发过文件的要分清：客户端会把文件挪到这一批的最后，图才排在那道题下面。
// 换成"接口的写法"再读一遍，那里头一次回复是合在一起的。它会往回退到你最近亲口说的一句，最多 4096 条，
// 连图带全文；只在内存里过一下，拿走的只有编号。量过三千条、三千多万字，约 20 毫秒
async function batches($: EngineInterface, uses: ToolUseSummary[]): Promise<Map<string, number>> {
  const lots = new Map<string, number>()
  if (!uses.some(use => use.tool === 'SendUserFile')) return lots
  const told = await $.session.messages({ as: 'api', last: PAST_LAST + 1 }).catch(() => [])
  if (!Array.isArray(told)) return lots
  told.forEach((row, n) => {
    if (row.role !== 'assistant' || !Array.isArray(row.content)) return
    const ids = row.content.flatMap(b => (b.type === 'tool_use' && typeof b.id === 'string' ? [b.id] : []))
    if (ids.length > 1) for (const id of ids) lots.set(id, n + 1)
  })
  return lots
}

// 一条旧消息拆成几行：谁说了什么、做了什么。写成什么样，由世界那边定。lot：同一批的，数字一样
const rowsOf = ({ role, text, toolUses }: SessionMessage, max: number, lots: Map<string, number>): Json[] => {
  const said = role === 'user' ? bare(text).trim() : text.trim()
  if (role === 'assistant') {
    const uses = toolUses.filter(use => use.text !== undefined && !isPlan(use.tool)) // 没有下文的，是手上正做着的
    const rows = uses.map(use => {
      const end = use.isError ? { error: use.text } : { result: use.result }
      return trim({ who: 'do', tool: use.tool, input: use.input, ...end, lot: lots.get(use.tool_use_id) }, PAST_TEXT)
    })
    return said === '' ? rows : [{ who: 'claude', text: cut(said, max) }, ...rows]
  }
  if (said === '') return []
  if (TIDY.test(said)) return [{ who: 'tidy' }]
  if (said.startsWith('[Request interrupted')) return [{ who: 'stop' }]
  if (said.startsWith('<task-notification>')) return [{ who: 'told', text: cut(said, PAST_TEXT) }]
  if (!MACHINE.test(said)) return [{ who: 'you', text: cut(said, 4000) }]
  return (LETTER.exec(said) ?? []).map(tag => ({ who: 'you', text: `${tag}>` }))
}

// 你打的命令写成"/名字 参数"。在本机跑完就算的（后面跟着它的输出），客户端不当你开口
const command = (said: string, next = ''): Json[] => {
  const name = inTag(said, 'command-name')
  if (!name.startsWith('/') || next.trim().startsWith('<local-command-std')) return []
  return [{ who: 'you', text: cut(`${name} ${inTag(said, 'command-args')}`.trim(), 4000) }]
}

function talked(past: SessionMessage[], missing: string[], lots: Map<string, number>): Row[] {
  let isManual = false // 技能的说明书紧跟在命令后面，不是谁说的
  let spokeAt = -1 // 你最近一回开口是第几条
  const all = past.flatMap((row, n) => {
    const lines = linesOf(row, n)
    if (lines.some(line => (line as { who?: string }).who === 'you')) spokeAt = n
    return lines
  })
  function linesOf(row: SessionMessage, n: number): Json[] {
    const max = n > past.length - 4 ? 20000 : 4000 // 最后那段多半是总结，留全
    const said = row.role === 'user' ? bare(row.text).trim() : ''
    // 只发了一张图：她说完话，跟着一条空的，又不是工具的结果
    const isPicture = said === '' && past[n - 1]?.role === 'assistant' && row.toolUses.length === 0 && !row.toolResults?.length
    if (row.role === 'user' && said === '') return isPicture ? [{ who: 'you', text: '' }] : []
    const isBook = isManual && !said.startsWith('[Request interrupted')
    isManual = COMMAND.test(said)
    if (isManual) return command(said, past[n + 1]?.text)
    return isBook && row.role === 'user' ? [] : rowsOf(row, max, lots)
  }
  let room = PAST_MAX
  const rows = all.reverse().filter(row => (room -= JSON.stringify(row).length) > 0).reverse()
  // 待办。isOld：你最近一回开口以前动的，那张单子客户端不再摆出来
  const plans = past.flatMap((row, n) =>
    row.toolUses
      .filter(use => (isPlan(use.tool) || use.tool.endsWith('__wrap_up')) && !use.isError) // 收尾时会全打勾
      .map(use => {
        const old = n < spokeAt ? { isOld: true } : {}
        return { t: Date.now(), e: 'tool.done', d: trim({ id: use.tool_use_id, tool: use.tool, input: use.input, ...old }, 300) }
      }),
  )
  return [...(rows.length > 0 ? [{ t: Date.now(), e: 'history', d: { rows, ...oldBill(), ...(missing.length > 0 && { lost: missing }) } as Json }] : []), ...plans]
}

async function begin($: EngineInterface, isEarly: boolean): Promise<void> {
  const id = sid
  await load($, id).catch(() => undefined)
  const got = await $.session.messages({ last: PAST_LAST + 1 }).catch(() => undefined) // 多要一条，才知道前面还有没有
  // 客户端关掉重开一个会话时，头一声（classic.SessionStart）来得太早：编号问得到，对话还读不出来。
  // 别当成"没有旧记录"，退回去当没来过，几十毫秒后 session.start 那一声再备
  if (got === undefined && isEarly) {
    if (sid === id) sid = ''
    return
  }
  about = {
    ...about,
    root: await $.session.root().catch(() => ''),
    repo: (await $.session.repo().catch(() => null))?.root ?? '', // 不在 Git 项目里就是空的
    version: (await $.session.version().catch(() => undefined))?.version ?? '',
  }
  const all = Array.isArray(got) ? (got as SessionMessage[]) : []
  const past = all.slice(-PAST_LAST)
  const uses = past.flatMap(row => row.toolUses)
  const missing = await lost($, uses).catch(() => [])
  const isLate = fill(id, uses, missing, !Array.isArray(got) || all.length > PAST_LAST || past.some(row => TIDY.test(row.text.trim())))
  if (isLate) {
    void save($).catch(() => undefined)
    hear('ledger', () => ({ made: bill().made }))
  }
  const rows = talked(past, missing, await batches($, uses))
  await mask(rows, text => $.session.redact(text))
  if (sid === id) head = rows.map(row => JSON.stringify(row)) // 备着的工夫，会话可能换了
}

/** 会话标题：客户端肯给就用。 */
export function titled(title: string | undefined): void {
  if (title === undefined || title === about.title) return
  about = { ...about, title }
  hear('session.title', () => trim({ title }, 200))
}

// ---- 开工、收工 ----

// 忘掉手上这个会话的一切。还没处理的（fresh）留着：可能已经是下一个会话的头几件事了
function blank(): void {
  sid = ''
  head = []
  about = {}
  world = undefined
  open = owed = false
  waited = LOOK_MS - TICK_MS // 头一次很快就看
  forget()
  wipe()
}

/** 看看还是不是原来那个会话。清空重来以后会话号就换了，换了就从头记。isEarly：这一声可能来得太早，读不出旧记录就先不算。 */
export async function check($: EngineInterface, isEarly = false): Promise<void> {
  try {
    const id = await $.session.id()
    if (id === sid) return
    if (sid !== '') blank()
    sid = id
    await (ready = begin($, isEarly))
  } catch {
    // 问不到就算了，下回再问
  }
}

/** 开工。定时器要从"会话开始"那里起，才一直走得下去。 */
export function start($: EngineInterface): void {
  if (kick !== undefined) return
  kick = () => {
    $.clock.after(SOON_MS, () => {
      planned = false
      void turn($)
    })
  }
  waited = LOOK_MS - TICK_MS
  $.clock.every(TICK_MS, () => tick($))

  $.clock.every(AGENTS_MS, () => {
    void count($)
    void lookUp($, true)
  })
  // 头一声可能还在备，备完了才知道成没成：没成就再来一遍
  void check($)
    .then(() => ready)
    .catch(() => undefined)
    .then(() => check($))
}

/** 会话要结束了：说一声再走，但最多等一小会儿，不拖着客户端退出。 */
export async function leave($: EngineInterface): Promise<void> {
  if (world !== undefined) {
    await Promise.race([post($, '', '&bye=1'), $.clock.sleep(300)]).catch(() => undefined)
  }
  fresh = []
  blank()
}
