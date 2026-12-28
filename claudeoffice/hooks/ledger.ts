// 小账：这一轮改过哪些文件，整个会话里写过、递给你过哪些文件。只记路径、几点、加减几行，不记内容。
//
// 为什么要记：客户端压缩过以后，之前做过的事从对话记录里翻不全，世界那边数出来就比客户端少。
// 只记在内存里，不写进对话文件：存的时候别带 lasts，一带，客户端就会往对话文件里添行。
// 压缩过、小模组换了新版，账都还在。客户端关掉重开、另开分支，就从头记：先把旧记录里翻得到的补上，翻不到头的说一声不全（isShort）。
// 你把对话倒回去，写过的还列着，等文件不在硬盘上了才划掉。
// 哪些摆出来、哪些不摆，是世界那边照客户端的规矩挑的（sketch/src/client.js）。这里只管照实记。

import type { EngineInterface, ToolUseSummary } from 'claude-code'
import type { Change, Kept, Ledger, Made } from '../types'

const LEDGER = { plugin: 'claudeoffice', key: 'ledger' } as const
const FILES_MAX = 400 // 一轮最多记这么多个文件
const MADE_MAX = 200 // 写过、递过的最多记这么多个，满了丢最早的
const ROOM = 90000 // 整份最多这么多字，别越攒越大
const LONG_AGO = 1 // 从旧记录里补的，不知道是几点写的，就记成这个

const WRITES = /^(?:Write|Edit|MultiEdit|NotebookEdit)$/
// 草稿夹、计划、记忆：客户端哪张单子上都不列，不用记
const ASIDE = /\/scratchpad\/|\/\.claude\/(?:plans|projects\/[^/]+\/memory)\//i

type When = { by: string; from: number; to: number } // 谁干的（空着就是她自己），从几点干到几点
type Span = When & { plus: number; minus: number; isGone: boolean; isCommand: boolean; isShared: boolean }

let files = new Map<string, Change>()
let spans = new Map<string, Span[]>() // 每个文件：谁在哪段时间加减了几行。只在内存里，用来认重复的。换了一轮也留着：跨着两轮的命令，会把上一轮的又报一遍
let made = new Map<string, Made>()
let old: Partial<Ledger> | undefined // 接手的时候就有的：格子里的那份，或者从旧记录里补的
let left: Made[] = [] // 0.5.0 以前的账里写过、递过的
let owner = '' // 账是哪个会话的
let isLoaded = false // 格子里的那份取过了
let isOut = false // 账存过、送出去过了
let isShort = false // 账不全：从头记的时候，旧记录翻不到头
let isTurned = false // 接手以后，你又开过口了
let isQueued = false // 你说了话，她还没看到
let isChanged = false
let line: Promise<unknown> = Promise.resolve() // 存、取排着队来，免得先存的后到，盖掉新的

export const wipe = () => {
  files = new Map()
  spans = new Map()
  made = new Map()
  old = undefined
  left = []
  isLoaded = isOut = isShort = isTurned = isQueued = isChanged = false
}

// 交出去的都抄一份：往外送之前要就地遮钥匙，不能遮到账上来
const copy = <T extends object>(rows: Iterable<T>): T[] => Array.from(rows, row => ({ ...row }))

const all = (): Ledger => ({ files: copy(files.values()), made: copy(made.values()) })

/** 现在的账：每一轮做完，随"做完了"那一笔送出去。 */
export const bill = (): Ledger => {
  isOut = true
  return all()
}

// 要存的：写上是哪个会话的。会话说换就换，得在要存的那一刻写，不能等排到了再写
const mine = (): Kept => ({ ...all(), sid: owner, ...(isShort && { isShort }) })

/** 接手之前的账，配着以前的对话送。 */
export const oldBill = (): Partial<Kept> => ({
  ...(old?.files && { files: copy(old.files) }),
  ...(old?.made && { made: copy(old.made) }),
  ...(isShort && { isShort }),
})

// ---- 记 ----

const slash = (file: unknown) => (typeof file === 'string' && file.length < 1000 ? file.replaceAll('\\', '/') : '')

type Step = { plus?: number; minus?: number; isNew?: boolean; isGone?: boolean; isWhole?: boolean; isCommand?: boolean; isShared?: boolean }

const BLINK = 25 // 毫秒。同一个人是一件接一件地做，报上来又总会晚一点点，看着会叠上几毫秒，那不算撞
const SPANS_MAX = 200 // 一个文件最多留这么多段，满了丢最早的

// 这两笔，说的会不会是同一处
function isSame(was: Span, now: Span): boolean {
  if (!was.isCommand && !now.isCommand) return false // 用编辑工具改的，只报自己改的，不会重
  if (was.isCommand && now.isCommand && !was.isShared && !now.isShared) return false // 客户端说了，没有别的命令同时在跑
  if (now.isGone && !was.isGone) return false // 删掉的那些行，不是改的时候减的那些
  const both = Math.min(was.to, now.to) - Math.max(was.from, now.from)
  return both > 0 && (was.by !== now.by || both >= Math.min(BLINK, was.to - was.from, now.to - now.from))
}

// 几条命令同时在跑，同一处改动每条都报一遍。客户端分不清是谁改的，干脆不写行数。
// 我们知道每条是谁跑的、几点跑到几点：撞上的那几笔，加起来已经够这么多了，就是报过的；多出来的才算新的。
// 回话是新的有多少，全报过了就是空的。
function unsaid(key: string, now: Span): Span | undefined {
  const all = spans.get(key) ?? []
  const hit = all.filter(was => isSame(was, now))
  const had = (kind: 'plus' | 'minus') => hit.reduce((sum, was) => sum + was[kind], 0)
  const more = { ...now, plus: Math.max(0, now.plus - had('plus')), minus: Math.max(0, now.minus - had('minus')) }
  if (hit.length > 0 && more.plus + more.minus === 0) return undefined
  spans.set(key, [...all.slice(1 - SPANS_MAX), more])
  return more
}

// 加减几行，每回都累上
function change(file: unknown, step: Step, when: When): void {
  const { isNew = false, isGone = false, isWhole = false, isCommand = false, isShared = false } = step
  const path = slash(file)
  if (path === '' || ASIDE.test(path)) return
  const key = path.toLowerCase()
  const was = files.get(key)
  if (was === undefined && files.size >= FILES_MAX) return
  if (isWhole) spans.delete(key)
  const told = { plus: step.plus ?? 0, minus: step.minus ?? 0 }
  const more = unsaid(key, { ...when, ...told, isGone, isCommand, isShared })
  // 行数全报过了，在不在也没变：没有新鲜事。在不在听后来的：删了又重建的，记号要改过来。这一轮还没列过的，列上名字
  if (more === undefined && isCommand && (was === undefined ? isGone : (was.isGone ?? false) === isGone)) return
  const { plus, minus } = more ?? { plus: 0, minus: 0 }
  // 从头数：整份重写的；还有列着的文件又说是新建的，那是中间没了一回
  const isFresh = isWhole || (isNew && plus === told.plus && minus === told.minus)
  isChanged = true
  if (isGone && isCommand && was?.isNew && was.isCommand) {
    files.delete(key) // 命令建的，又被命令删了：等于没有过
    return
  }
  files.set(key, {
    path: was?.path ?? path,
    plus: plus + (isFresh ? 0 : (was?.plus ?? 0)),
    minus: minus + (isFresh ? 0 : (was?.minus ?? 0)),
    ...((was ? was.isNew : isNew) && { isNew: true }),
    ...(isGone && { isGone: true }),
    ...(isCommand && (was === undefined || was.isCommand) && { isCommand: true }),
  })
}

function give(file: unknown, at: number, isSent: boolean): void {
  const path = slash(file)
  if (path === '' || (!isSent && ASIDE.test(path))) return // 递给你的，放在哪儿都算
  const key = path.toLowerCase()
  const wasSent = made.get(key)?.isSent
  made.delete(key) // 又写了一次的，挪到最后
  made.set(key, { path, at, ...((isSent || wasSent) && { isSent: true }) })
  if (made.size > MADE_MAX) made.delete([...made.keys()][0]!)
  isChanged = true
}

// 早先的在前，手上刚记的照样再记一遍：又写了一次的挪到最后，递过的记号也留着
function merge(was: Map<string, Made>): void {
  const now = made
  made = new Map(was)
  for (const { path, at, isSent = false } of now.values()) give(path, at, isSent)
}

// 一件做成了的工具，她写成了哪份、递给你哪几份
const given = (tool: string, input: any, result: any): { file: unknown; isSent: boolean }[] =>
  tool === 'Write'
    ? [{ file: input?.file_path, isSent: false }]
    : tool === 'SendUserFile'
      ? list(result?.attachments).map(item => ({ file: item?.path, isSent: true }))
      : []

const linesIn = (text: unknown) => (typeof text === 'string' ? text.replace(/\n$/, '').split('\n').length : 0)

const linesOf = (hunks: unknown, sign: string) =>
  (Array.isArray(hunks) ? hunks : []).flatMap(hunk => hunk?.lines ?? []).filter(line => String(line).startsWith(sign)).length

/** 一件工具做成了：它动过哪些文件，记下来。agent：哪个小助手干的，空着就是她自己；小助手的只算进"改过的"。ms：跑了多久，不知道就空着。 */
export function note(at: number, tool: string, input: any, result: any, agent?: string, ms?: number): void {
  const isMain = agent === undefined
  const when = { by: agent ?? '', from: at - Math.max(1, ms ?? 1), to: at }
  try {
    if (WRITES.test(tool)) {
      const file = input?.file_path ?? input?.notebook_path
      const isWhole = tool === 'Write'
      const isNew = isWhole && result?.type !== 'update'
      const hunks = result?.structuredPatch
      change(file, { plus: isNew ? linesIn(input?.content) : linesOf(hunks, '+'), minus: linesOf(hunks, '-'), isNew, isWhole }, when)
    }
    if (isMain) for (const { file, isSent } of given(tool, input, result)) give(file, at, isSent)
    // 用命令改的：客户端数好了，带在结果里
    const diff = result?.bashEditDiff
    if (!Array.isArray(diff?.changedFiles)) return
    const has = (list: unknown, file: unknown) => Array.isArray(list) && list.includes(file)
    diff.changedFiles.forEach((file: unknown, n: number) => {
      const count = diff.shared && ms === undefined ? undefined : diff.changedLines?.[n] // 撞上了又不知道跑了多久：和客户端一样，不写行数
      const isNew = has(diff.createdFiles, file)
      const isGone = has(diff.deletedFiles, file)
      change(file, { plus: count?.added, minus: count?.removed, isNew, isGone, isCommand: true, isShared: diff.shared === true }, when)
      if (isGone && made.delete(slash(file).toLowerCase())) isChanged = true
    })
  } catch {
    // 记不上就算了，不影响客户端
  }
}

// ---- 存、取 ----

const inLine = <T>(job: () => Promise<T>): Promise<T> => {
  const done = line.then(job)
  line = done.catch(() => undefined)
  return done
}

async function write($: EngineInterface, now: Kept): Promise<void> {
  if (now.sid === owner) isOut = true // 上一个会话排着队的那次不算
  // 放不下就先丢：哪边长丢哪边，写过递过的丢最早的，这一轮改过的丢最后的
  while (JSON.stringify(now).length > ROOM)
    if (now.files.length > now.made.length) now.files.splice(-Math.ceil(now.files.length / 10))
    else now.made.splice(0, Math.ceil(now.made.length / 10))
  try {
    await $.state.set(LEDGER, now)
  } catch (error) {
    isChanged = true // 没存上，下回接着存
    throw error
  }
}

// 那格子别的小模组也拦得下、改得了：形状对的才要
const list = (value: unknown): any[] => (Array.isArray(value) ? value : [])
const mapOf = <T extends { path: string }>(rows: T[]) => new Map(rows.map(row => [row.path.toLowerCase(), row]))
const changesIn = (value: any) =>
  mapOf<Change>(list(value?.files).filter(x => typeof x?.path === 'string' && Number.isFinite(x.plus) && Number.isFinite(x.minus)))
const madeIn = (value: any) =>
  mapOf<Made>(list(value?.made).filter(x => typeof x?.path === 'string' && Number.isFinite(x.at)))

// 哪些已经不在硬盘上了。查不了的当还在
async function gone($: EngineInterface, paths: string[]): Promise<Set<string>> {
  const isThere = await Promise.all(paths.map(path => $.fs.exists(path).catch(() => true)))
  return new Set(paths.filter((_, n) => !isThere[n]))
}

/** 写过、递过的，文件已经不在硬盘上了，就划掉：客户端也不列。回话是划掉了几个。 */
async function sweep($: EngineInterface): Promise<number> {
  const rows = [...made]
  const out = await gone($, rows.map(([, row]) => row.path))
  return rows.filter(([key, row]) => out.has(row.path) && made.get(key) === row && made.delete(key)).length
}

/** 旧记录里写过、递过的，哪些已经不在了：世界会照旧记录再数一遍，得告诉它别数这些。 */
export async function lost($: EngineInterface, uses: ToolUseSummary[]): Promise<string[]> {
  const paths = uses.flatMap(use => given(use.tool, use.input, use.result).map(({ file }) => slash(file)))
  return [...(await gone($, [...new Set(paths.filter(path => path !== ''))]))]
}

/** 刚换新：接着上回的账记。换新的时候你又说了话，那上一轮改过的就不接了。sid：现在是哪个会话，别的会话留下的不要。
 *  0.5.0 以前的账没写是谁的，写在对话文件里，客户端重开时会带回来（这一版存过一次以后还带不带，拿不准）：那是早先的，后来写的不在里头。
 *  先放着，备旧记录的时候垫在底下（fill）。别急着重存：存过一次，照说明书下回就不带了，只打开看看的旧对话会白白丢了它。 */
export function load($: EngineInterface, sid: string): Promise<void> {
  owner = sid
  return inLine(async () => {
    const { value } = await $.state.get(LEDGER)
    if (owner !== sid) return // 取账的工夫，会话换了
    isLoaded = true
    if (value === undefined || (value.sid ?? sid) !== sid) return
    const [was, wasMade] = [changesIn(value), madeIn(value)]
    if (value.sid === undefined) {
      const rows = [...wasMade.values()]
      const out = await gone($, rows.map(row => row.path))
      if (owner === sid) left = rows.filter(row => !out.has(row.path))
      return
    }
    isShort = value.isShort === true
    if (!isTurned) files = new Map([...was, ...files])
    merge(wasMade)
    await sweep($)
    if (owner !== sid) return // 查硬盘的工夫，会话换了
    old = { files: [...was.values()], made: [...wasMade].filter(([key]) => made.has(key)).map(([, row]) => row) }
    if (isTurned && was.size > 0) await write($, mine())
  })
}

/** 没接到上回的账，就从头记：先把旧记录里翻得到的补上，往后再压缩也丢不了。missing：已经不在硬盘上的。isCut：旧记录翻不到头。
 *  回话是补晚了没有：缺着早先那些的，已经存过、送出去过了，得再来一遍。 */
export function fill(sid: string, uses: ToolUseSummary[], missing: string[], isCut: boolean): boolean {
  if (owner !== sid || old !== undefined) return false
  const [now, isGone] = [made, new Set(missing)]
  const was = (made = new Map<string, Made>())
  for (const { path, isSent = false } of left) give(path, LONG_AGO, isSent) // 是不是最近一次写的，说不准：也当不知道几点
  for (const { tool, input, result, text, isError } of uses)
    if (text !== undefined && !isError)
      for (const { file, isSent } of given(tool, input, result)) if (!isGone.has(slash(file))) give(file, LONG_AGO, isSent)
  old = { made: [...was.values()] }
  made = now
  merge(was)
  isShort = isCut
  isChanged = true // 一个都没有，也存一份空账：下回换新才分得清，是没写过，还是没记着
  return isOut
}

/** 你说了话，排着队：等她看到了再算。 */
export const said = () => {
  isQueued = true
}

/** 她又开始一步：看到你的话了，改过的从头记。客户端就是照你那边的每条消息切的，半路插的也算；后台报信叫醒她的不算。 */
export async function stepped($: EngineInterface): Promise<void> {
  if (!isQueued) return
  isQueued = false
  isTurned = true
  const hadSome = files.size > 0
  files = new Map()
  const now = mine() // 先定住：排到的时候，会话可能已经换了
  if (hadSome && isLoaded) await inLine(() => write($, now)) // 当场就记下换了一轮：半路换新，上一轮改过的才不会混进来
}

/** 记了新的，当场存下来：干到一半小模组换新，前面的也还在。 */
export async function save($: EngineInterface): Promise<void> {
  if (!isChanged || !isLoaded) return
  isChanged = false
  const now = mine()
  await inLine(() => write($, now))
}

/** 一轮做完：存一次，没变就不存。回话是有没有划掉已经不在硬盘上的。 */
export function store($: EngineInterface): Promise<boolean> {
  const [now, kept, wasChanged, isReady] = [mine(), made, isChanged, isLoaded] // 先定住：轮到存的时候，你可能已经又开口了，会话也可能换了
  isChanged = !isReady // 上回的账还没取到，手上的缺早先那些，不能存，留到下回
  return inLine(async () => {
    const isSwept = (await sweep($)) > 0
    if (isReady && (isSwept || wasChanged)) await write($, { ...now, made: now.made.filter(row => kept.has(row.path.toLowerCase())) })
    return isSwept
  })
}
