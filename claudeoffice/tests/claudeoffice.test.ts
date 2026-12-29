// 跑法：claude plugin test claudeoffice
// 这里的 `on` 站在"客户端自己"的位置上：小模组放行以后，东西才到这里。世界那一头也由这里假扮。

import { describe, expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'
import { bill, note, wipe } from '../hooks/ledger'

type Line = { t: number; e: string; d: any }
type Post = { url: string; key: string; body: string }

const SECRET = 'ghp_abcdefghijklmnopqrstuvwxyz0123456789'
const ODD = 'corpvault~9f8e7d6c5b4a39281706' // 自己那道认不出来的，要靠客户端自带的
const NOTE = { port: 53121, key: 'the-key', reply: 'the-reply', window: 1 }

type World = {
  note?: typeof NOTE | undefined // 那个小文件；没有就是没开
  reply?: string // 对面回的钥匙
  open?: boolean // 有窗口在看
  again?: boolean // 要整份
  fail?: 'refuse' | 'hang'
  gone?: string[] // 已经不在硬盘上的文件
  sid?: string // 会话号，清空重来就换一个
  stall?: Promise<void> // 查硬盘很慢，要等这个
  mail?: 'old' | 'empty' | 'single' // 取信那趟：old 是旧版的窗口，不认识；empty 是一去就空着手回来；single 是客户端同时只让连一趟，取信挂着，别的就都等着
  status?: string // 她在忙还是闲着
  cards?: { [file: string]: string } // 客户端给工作流里的智能体存的小卡片
  api?: unknown // 同一段对话，接口的写法：一次回复是合在一起的
  unbound?: boolean // 客户端刚重开，会话还没绑好：编号问得到，对话读不出
  slow?: Promise<void> // 取上回的账很慢，要等这个
}

const machine = (on: On, world: World = {}, past: unknown[] = []) => {
  const posts: Post[] = []
  const trips: Post[] = [] // 来取过几趟信
  const box: string[] = [] // 窗口那边要送的信
  let ring = () => {}
  let line: Promise<unknown> = Promise.resolve() // single：排着队，一趟完了才轮到下一趟
  let now = 0
  const naps: { at: number; wake: () => void }[] = []
  const nap = (ms: number) => new Promise<void>(wake => naps.push({ at: now + ms, wake }))
  let looks = 0
  let asApi = 0 // 换成"接口的写法"读过几遍
  const clock = mock.clock(on)
  on('session.start', ($, e) => ({ cwd: e.cwd }))
  on('session.end', ($, e) => ({ sessionId: e.sessionId }))
  on('session.id', () => ({ value: world.sid ?? 'sid-1' }) as any)
  on('session.root', () => ({ value: 'C:/work/shop' }) as any)
  on('session.repo', () => ({ value: { root: 'C:/work/shop', remote: `https://${SECRET}@example.test/shop.git`, internal: false, name: 'shop' } }) as any)
  on('session.version', () => ({ value: { version: '2.1.354' } }) as any)
  on('session.info', () => ({ value: { transcriptPath: world.cards === undefined ? '' : 'C:\\logs\\sid-1.jsonl', ...(world.status !== '说不上' && { state: { status: world.status ?? 'busy' } }) } }) as any)
  on('session.usage', () => ({ value: { startedAt: 0, context: { tokens: 5, window: 10 }, rateLimits: [] } }) as any)
  on('session.messages', ($, e: any) => {
    if (world.unbound) throw new Error('no session is bound in this process')
    if (e.as === 'api') asApi += 1
    if (e.as === 'api') return { value: world.api ?? [] } as any
    return { value: e.last ? past.slice(-e.last) : past } as any
  })
  on('session.redact', ($, e: any) => ({ value: e.text.replaceAll(ODD, '[REDACTED]') }) as any)
  on('agent.list', () => ({ value: [] }) as any)
  on('env.get', ($, e: any) => ({ value: e.name === 'USERPROFILE' ? 'C:/Users/me' : undefined }) as any)
  const cardsAsked = new Set<string>() // 去找过的小卡片，找没找到都算
  on('fs.exists', async ($, e: any) => {
    const path = e.path.replaceAll('\\', '/')
    if (path.startsWith('C:/work/')) await world.stall
    if (path.startsWith('C:/work/')) return { value: !world.gone?.includes(path) } as any // 写过、递过的文件还在不在
    if (!path.endsWith('/live.json')) cardsAsked.add(path)
    if (path.startsWith('C:/logs/')) return { value: world.cards?.[path] !== undefined } as any
    looks += 1
    expect(path).toBe('C:/Users/me/.claude-office-world/live.json')
    return { value: world.note !== undefined } as any
  })
  const cardsRead = new Set<string>()
  on('fs.read', ($, e: any) => {
    const path = e.path.replaceAll('\\', '/')
    if (path.startsWith('C:/logs/')) cardsRead.add(path)
    return { value: path.startsWith('C:/logs/') ? world.cards?.[path] : JSON.stringify(world.note) } as any
  })
  on('http.fetch', async ($, e: any) => {
    const isMail = e.url.includes('/mail?')
    ;(isMail ? trips : posts).push({ url: e.url, key: e.init.headers['x-key'], body: e.init.body })
    if (world.fail === 'refuse') throw new Error('连不上')
    if (world.fail === 'hang') await new Promise(() => {})
    if (world.mail === 'single') {
      const mine = line.then(() => (isMail ? nap(20000) : undefined))
      line = mine
      const isLate = await Promise.race([mine.then(() => false), nap(e.init.timeoutMs).then(() => true)])
      if (isLate) throw new Error('等太久了')
      if (isMail) return { value: { status: 200, ok: true, headers: {}, text: `${JSON.stringify({ k: world.note?.reply })}\n` } } as any
    }
    if (isMail) {
      if (world.mail === 'old') return { value: { status: 404, ok: false, headers: {}, text: '' } } as any
      while (world.mail !== 'empty' && box.length === 0) await new Promise<void>(done => (ring = done))
      const text = [JSON.stringify({ k: world.reply ?? world.note?.reply }), ...box.splice(0), ''].join('\n')
      return { value: { status: 200, ok: true, headers: {}, text } } as any
    }
    const { again = false } = world
    world.again = false
    const text = JSON.stringify({ k: world.reply ?? world.note?.reply, open: world.open ?? true, again })
    return { value: { status: 200, ok: true, headers: {}, text } } as any
  })
  const lines = () =>
    posts.flatMap(p => p.body.split('\n')).filter(l => l !== '').map(l => JSON.parse(l) as Line)
  const send = (letter: object) => (box.push(JSON.stringify(letter)), ring())
  // 过几秒，一秒一秒地过
  const pass = async (seconds: number) => {
    for (let n = 0; n < seconds; n++) {
      now += 1000
      for (const one of naps.filter(it => it.at <= now)) one.wake()
      await clock.advance(1000)
    }
  }
  return { clock, world, posts, trips, send, pass, lines, of: (e: string) => lines().filter(l => l.e === e).map(l => l.d), looks: () => looks, asApi: () => asApi, cardsAsked, cardsRead }
}

const BEGIN = { cwd: 'C:/work', surface: 'desktop', isInteractive: true } as const
const slip = (runId: string, agentId: string) => `C:/logs/sid-1/subagents/workflows/${runId}/agent-${agentId}.meta.json`
const STEP = { turnId: 't1', index: 0, model: 'claude-opus-5-6', messageCount: 3 }

const reply = [
  { kind: 'thinking', index: 0, text: '' },
  { kind: 'text', index: 1, text: '我来' },
  { kind: 'text', index: 1, text: '读一下。' },
  { kind: 'tool', index: 2, id: 'toolu_abcdefghijkl', name: 'Read' },
  { kind: 'input', index: 2, json: '{"file_path":' },
  { kind: 'input', index: 2, json: '"a.ts"}' },
  { kind: 'stop', stopReason: 'tool_use', usage: null },
] as const

const answer = {
  turnId: 't1',
  index: 0,
  answer: '我来读一下。',
  toolUses: [{ name: 'Read', input: { file_path: 'a.ts' } }],
  stopReason: 'tool_use',
  usage: null,
}

const drain = async (stream: any) => {
  const got: unknown[] = []
  let step = await stream.next()
  for (; !step.done; step = await stream.next()) got.push(step.value)
  return { got, end: step.value }
}

// 世界的几种情形：没开、开着、连不上、连上了不吭声。哪一种都不能影响客户端
const MOODS: [string, World][] = [
  ['世界没开', {}],
  ['世界开着', { note: NOTE }],
  ['世界连不上', { note: NOTE, fail: 'refuse' }],
  ['世界卡住不回话', { note: NOTE, fail: 'hang' }],
]

describe('原样放行', () => {
  for (const [mood, world] of MOODS) {
    test(`${mood}：一步回复，每一片、顺序、最后的结果都和没装时一样`, async ($, on) => {
      const { clock } = machine(on, world)
      on('turn.step', async function* () {
        yield* reply as any
        return answer as any
      })
      await $.session.start(BEGIN)
      await clock.advance(3500)
      const { got, end } = await drain($.turn.step(STEP as any))
      expect(got).toEqual([...reply])
      expect(end).toEqual(answer)
    })

    test(`${mood}：你说的话、小助手、工具、批准框、停下来，进去什么样，出来什么样`, async ($, on) => {
      const { clock } = machine(on, world)
      const seen: any[] = []
      on('prompt.submit', ($, e) => (seen.push(e), { text: e.text, origin: e.origin }) as any)
      on('agent.spawn', ($, e) => (seen.push(e), { model: 'm', agentId: 'a1' }) as any)
      on('agent.report', ($, e) => (seen.push(e), { text: e.text, review: 'cleared' }) as any)
      on('classic.PostToolUse', ($, e) => (seen.push(e.tool_name), {}))
      on('classic.PermissionRequest', ($, e) => (seen.push(`ask ${e.tool_name}`), {}))
      on('classic.Stop', () => (seen.push('stop'), {}))
      on('classic.StopFailure', () => (seen.push('failure'), {}))
      on('classic.Interrupt', () => (seen.push('interrupt'), {}))
      await $.session.start(BEGIN)
      await clock.advance(3500)
      const prompt = { text: '帮我看看', wait: false, origin: { kind: 'composer' } }
      const spawn = {
        tool_use_id: 'toolu_1', prompt: '查一下', description: 'Audit', subagentType: 'Explore',
        provider: { plugin: 'engine', tier: 'core' }, parentModel: 'm', background: true, fork: false,
      }
      const report = {
        agentId: 'a1', subagentType: 'Explore', provider: { plugin: 'engine', tier: 'core' },
        status: 'completed', text: '查完了',
      }
      expect(await $.prompt.submit(prompt as any)).toEqual({ text: '帮我看看', origin: { kind: 'composer' } })
      expect(await $.agent.spawn(spawn as any)).toEqual({ model: 'm', agentId: 'a1' })
      expect(await $.agent.report(report as any)).toEqual({ text: '查完了', review: 'cleared' })
      expect(
        await $.classic.PostToolUse({ tool_name: 'Read', tool_input: {}, tool_response: 'x', tool_use_id: 'toolu_1' }),
      ).toEqual({})
      expect(await $.classic.PermissionRequest({ tool_name: 'Bash', tool_input: { command: 'dir' } })).toEqual({})
      expect(await $.classic.Stop({ stop_hook_active: false })).toEqual({})
      expect(await $.classic.StopFailure({ error: 'overloaded' })).toEqual({})
      expect(await $.classic.Interrupt({ source: 'user', reason: 'stop' })).toEqual({})
      expect(seen).toEqual([prompt, spawn, report, 'Read', 'ask Bash', 'stop', 'failure', 'interrupt'])
    })
  }
})

describe('往外送', () => {
  test('世界没开：一次网都不联，只隔几秒看一眼小文件', async ($, on) => {
    const { clock, posts, looks } = machine(on)
    on('prompt.submit', ($, e) => ({ text: e.text }) as any)
    await $.session.start(BEGIN)
    await $.prompt.submit({ text: '你好', wait: false, origin: { kind: 'composer' } } as any)
    await clock.advance(30000)
    expect(posts.length).toBe(0)
    expect(looks()).toBeGreaterThan(5)
    expect(looks()).toBeLessThan(15)
  })

  test('先空着手敲门；回话钥匙不对，内容一个字都不送', async ($, on) => {
    const { clock, posts } = machine(on, { note: NOTE, reply: '别的程序', again: true })
    on('prompt.submit', ($, e) => ({ text: e.text }) as any)
    await $.session.start(BEGIN)
    await $.prompt.submit({ text: '悄悄话', wait: false, origin: { kind: 'composer' } } as any)
    await clock.advance(60000)
    expect(posts.length).toBeGreaterThan(0)
    expect(posts.every(p => p.body === '')).toBe(true)
    expect(posts.length).toBeLessThan(8) // 越看越疏，不会一直敲
  })

  test('只连本机，带着口令；没有窗口在看，就只报平安', async ($, on) => {
    const { clock, posts, world } = machine(on, { note: NOTE, open: false })
    on('prompt.submit', ($, e) => ({ text: e.text }) as any)
    await $.session.start(BEGIN)
    await clock.advance(4000)
    await $.prompt.submit({ text: '还没人看', wait: false, origin: { kind: 'composer' } } as any)
    await clock.advance(3000)
    expect(posts.length).toBeGreaterThan(2)
    expect(posts.every(p => p.url === 'http://127.0.0.1:53121/rows?s=sid-1' && p.key === 'the-key')).toBe(true)
    expect(posts.every(p => p.body === '')).toBe(true)
    world.open = true
    world.again = true
    await clock.advance(2000)
    expect(posts.some(p => p.body.includes('还没人看'))).toBe(true)
  })

  test('流过来的字：接在一起送，写着从第几个字开始；小助手的不送字', async ($, on) => {
    const { clock, of } = machine(on, { note: NOTE })
    on('turn.step', async function* ($, e) {
      yield* reply as any
      return { ...answer, turnId: e.turnId } as any
    })
    await $.session.start(BEGIN)
    await clock.advance(4000)
    await drain($.turn.step(STEP as any))
    await drain($.turn.step({ ...STEP, turnId: 't2', agentId: 'a1' } as any))
    await clock.advance(200)
    expect(of('step.piece')).toEqual([
      { turnId: 't1', at: 1, kind: 'text', id: null, from: 0, add: '我来读一下。' },
      { turnId: 't1', at: 2, kind: 'tool', id: 'toolu_abcdefghijkl', from: 0, add: '{"file_path":"a.ts"}' },
    ])
    expect(of('step.tool').map(d => [d.agentId, d.name])).toEqual([[null, 'Read'], ['a1', 'Read']])
    const [mine, helper] = of('step.close')
    expect(mine.blocks.map((b: any) => b.text ?? b.input)).toEqual([null, '我来读一下。', { file_path: 'a.ts' }])
    expect(helper.blocks.map((b: any) => b.kind)).toEqual(['tool'])
  })

  test('有新的，不到十分之一秒就送出去', async ($, on) => {
    const { clock, of } = machine(on, { note: NOTE })
    on('prompt.submit', ($, e) => ({ text: e.text }) as any)
    await $.session.start(BEGIN)
    await clock.advance(4000)
    await $.prompt.submit({ text: '快', wait: false, origin: { kind: 'composer' } } as any)
    await clock.advance(80)
    expect(of('prompt.submit').map(d => d.text)).toEqual(['快'])
  })

  test('世界关了：不再送，也不重发；换了口令再开，重新接上', async ($, on) => {
    const { clock, world, posts, of } = machine(on, { note: NOTE })
    on('prompt.submit', ($, e) => ({ text: e.text }) as any)
    await $.session.start(BEGIN)
    await clock.advance(4000)
    world.note = undefined
    world.fail = 'refuse'
    await $.prompt.submit({ text: '它关了以后说的', wait: false, origin: { kind: 'composer' } } as any)
    await clock.advance(3000)
    const n = posts.length
    await clock.advance(20000)
    expect(posts.length).toBe(n)
    Object.assign(world, { note: { ...NOTE, key: 'k2', reply: 'r2' }, fail: undefined, again: true })
    await clock.advance(5000)
    expect(posts.at(-1)!.key).toBe('k2')
    expect(of('prompt.submit').at(-1).text).toBe('它关了以后说的')
  })

  test('世界上次没正常关，小文件还留着：旧的越敲越疏，换了新口令几秒就接上', async ($, on) => {
    const { clock, world, posts } = machine(on, { note: NOTE, fail: 'refuse' })
    await $.session.start(BEGIN)
    await clock.advance(300000)
    expect(posts.length).toBeLessThan(16)
    Object.assign(world, { note: { ...NOTE, key: 'k2', reply: 'r2' }, fail: undefined })
    await clock.advance(3500)
    expect(posts.at(-1)!.key).toBe('k2')
  })

  test('断流以后在同一步里重来：前面半截不算，叫过的工具作废，不说它没干成', async ($, on) => {
    const { clock, of } = machine(on, { note: NOTE })
    on('turn.step', async function* ($, e) {
      if (e.turnId === 't2') {
        yield* [{ kind: 'text', index: 0, text: '一半，' }, { kind: 'text', index: 0, text: '一半，另一半。' }] as any
        return { ...answer, turnId: 't2', answer: '一半，另一半。', toolUses: [] } as any
      }
      yield { kind: 'text', index: 0, text: '先看一半，' } as any
      yield { kind: 'tool', index: 1, id: 'toolu_old', name: 'Write' } as any
      yield { kind: 'text', index: 0, text: '先看一半，' } as any
      yield { kind: 'text', index: 0, text: '再看另一半。' } as any
      return { ...answer, answer: '先看一半，再看另一半。', toolUses: [] } as any
    })
    on('turn.complete', () => ({ text: '' }) as any)
    await $.session.start(BEGIN)
    await clock.advance(4000)
    await drain($.turn.step(STEP as any))
    await drain($.turn.step({ ...STEP, turnId: 't2' } as any))
    await $.turn.complete({ turnId: 't2', reason: 'answer', isAborted: false, answer: '', durationMs: 1 } as any)
    await clock.advance(5000)
    expect(of('step.again')).toEqual([{ turnId: 't1', index: 0, agentId: null, dead: ['toolu_old'] }])
    expect(of('step.piece').map(d => [d.turnId, d.from, d.add])).toEqual([
      ['t1', 0, '先看一半，'], ['t1', 0, '先看一半，再看另一半。'], ['t2', 0, '一半，一半，另一半。'],
    ])
    expect(of('step.close').map(d => d.blocks.map((b: any) => b.text))).toEqual([['先看一半，再看另一半。'], ['一半，另一半。']])
    expect(of('tool.stray')).toEqual([])
  })

  test('公司管着的账号收不到"干完了"那一声：做成了没有、结果是什么，从对话记录里补，账也照记', async ($, on) => {
    const use = (id: string, tool: string, more: object) => ({ tool, tool_use_id: id, input: { file_path: 'C:/work/shop/说明.md', content: '一\n二\n' }, ...more })
    const past: any[] = [{ role: 'assistant', text: '', toolUses: [
      use('toolu_ok', 'Write', { text: '写好了', result: { type: 'create' } }), use('toolu_no', 'Bash', { text: '不让做', isError: true }), use('toolu_late', 'Read', {}),
    ] }]
    const { clock, of } = machine(on, { note: NOTE }, past)
    let n = 0
    on('turn.step', async function* ($, e) {
      if (n++ === 0) for (const [i, id] of ['toolu_ok', 'toolu_no', 'toolu_late', 'toolu_gone'].entries()) yield { kind: 'tool', index: i, id, name: 'Write' } as any
      return { ...answer, turnId: e.turnId, index: e.index, toolUses: [] } as any
    })
    on('turn.complete', () => ({ text: '' }) as any)
    await $.session.start(BEGIN)
    await clock.advance(4000)
    await drain($.turn.step(STEP as any))
    await drain($.turn.step({ ...STEP, index: 1 } as any))
    await clock.advance(100)
    expect(of('tool.done')).toEqual([{ id: 'toolu_ok', tool: 'Write', input: { file_path: 'C:/work/shop/说明.md', content: '一\n二\n' }, result: { type: 'create' } }])
    expect(of('tool.stray')).toEqual([{ id: 'toolu_no', name: 'Write', text: '不让做' }])
    Object.assign(past[0].toolUses[2], { text: '读到了', result: '内容' }) // 记录里晚一点才写上的，再查一回
    await clock.advance(3000)
    expect(of('tool.done').map(d => d.id)).toEqual(['toolu_ok', 'toolu_late'])
    expect(of('tool.stray').map(d => d.id)).toEqual(['toolu_no', 'toolu_gone'])
    await $.turn.complete({ turnId: 't1', reason: 'answer', isAborted: false, answer: '好了' } as any)
    await clock.advance(1000)
    expect(of('turn.complete')[0].files).toEqual([{ path: 'C:/work/shop/说明.md', plus: 2, minus: 0, isNew: true }])
    expect(of('turn.complete')[0].made.map((m: any) => m.path)).toEqual(['C:/work/shop/说明.md'])
  })

  test('会话结束：说一声就走，对面不吭声也不等', async ($, on) => {
    const { clock, world, posts } = machine(on, { note: NOTE })
    await $.session.start(BEGIN)
    await clock.advance(4000)
    world.fail = 'hang'
    const end = $.session.end({ reason: 'other', sessionId: 's' } as any)
    await clock.advance(400)
    await end
    expect(posts.at(-1)!.url.endsWith('&bye=1')).toBe(true)
  })
})

describe('现在的样子', () => {
  test('装上之前的：说的话、做的事、停下来的都补上；不是你说的不算你说的', async ($, on) => {
    const use = (tool: string, more: object) => ({ tool, tool_use_id: `toolu_${tool}`, input: { n: tool }, text: 'ok', ...more })
    const { clock, of } = machine(on, { note: NOTE }, [
      { role: 'user', text: 'This session is being continued from a previous conversation that ran out of context. 摘要', toolUses: [] },
      { role: 'user', text: '你说的', toolUses: [] },
      ...['<system-reminder>提醒</system-reminder>', '[Image: original 10x10]', 'Tool loaded.', '[SYSTEM NOTIFICATION - NOT USER INPUT]'].map(text => ({ role: 'user', text, toolUses: [] })),
      { role: 'assistant', text: '我看看', toolUses: [use('Read', { result: { file: { content: '字'.repeat(5000) } } }), use('Bash', { isError: true, text: `坏了 ${SECRET}` })] },
      { role: 'user', text: '', toolUses: [], toolResults: [{ tool_use_id: 'toolu_Read', text: 'ok' }] },
      { role: 'user', text: '<task-notification>\n<task-id>b1</task-id>\n</task-notification>', toolUses: [] },
      { role: 'user', text: `<system-reminder>\n你开的会话 "${SECRET}" 干完了一轮\n</system-reminder>\n\n<side-sessions-event>都停了</side-sessions-event>`, toolUses: [] },
      { role: 'assistant', text: '', toolUses: [use('Grep', { text: undefined })] },
      { role: 'user', text: '[Request interrupted by user]', toolUses: [] },
      { role: 'assistant', text: '总'.repeat(9000), toolUses: [] },
    ])
    await $.session.start(BEGIN)
    await clock.advance(4000)
    const rows = of('history')[0].rows
    expect(rows.map((r: any) => r.who)).toEqual(['tidy', 'you', 'claude', 'do', 'do', 'told', 'you', 'stop', 'claude'])
    expect(rows[6]).toEqual({ who: 'you', text: '<side-sessions-event>' }) // 只说来了一封，里头的字不带
    expect(rows[0]).toEqual({ who: 'tidy' })
    expect(rows[3].result.file.content.length).toBeLessThan(900)
    expect(rows[4]).toEqual({ who: 'do', tool: 'Bash', input: { n: 'Bash' }, error: '坏了 [遮掉]' })
    expect(rows[8].text.length).toBe(9000)
  })

  test('装上之前的：夹着提醒的、只有图的、打命令的，都算你开口；技能的说明书、钩子的回话不算', async ($, on) => {
    const you = (text: string, more?: object) => ({ role: 'user', text, toolUses: [], ...more })
    const she = (text: string, ...toolUses: object[]) => ({ role: 'assistant', text, toolUses })
    const { clock, of } = machine(on, { note: NOTE }, [
      you('<system-reminder>\n分支换了\n</system-reminder>\n\n<system-reminder>还有一条</system-reminder>\n接着做'),
      she('好'),
      you(''), // 只贴了一张图
      she('看到了', { tool: 'Skill', tool_use_id: 'toolu_s', input: { skill: 'dataviz' }, text: 'ok', result: {} }),
      you('', { toolResults: [{ tool_use_id: 'toolu_s', text: 'ok' }] }),
      you('<command-message>dataviz</command-message>\n<command-name>dataviz</command-name>\n<skill-format>true</skill-format>'),
      you('# 画图的说明书'),
      she('画好了'),
      you('<command-message>review</command-message>\n<command-name>/review</command-name>\n<command-args>src 仔细点</command-args>'),
      you('# 看代码的说明书'),
      she('看完了'),
      you('Stop hook feedback:\n- 还没跑测试'),
      she('跑了'),
      you('<command-name>/model</command-name>\n<command-message>model</command-message>\n<command-args></command-args>'),
      you('<local-command-stdout>Set model to x</local-command-stdout>'),
      you('谢谢'),
      she('不客气'),
    ])
    await $.session.start(BEGIN)
    await clock.advance(4000)
    expect(of('history')[0].rows.map((r: any) => [r.who, r.text ?? r.tool])).toEqual([
      ['you', '接着做'],
      ['claude', '好'],
      ['you', ''],
      ['claude', '看到了'],
      ['do', 'Skill'],
      ['claude', '画好了'],
      ['you', '/review src 仔细点'],
      ['claude', '看完了'],
      ['claude', '跑了'],
      ['you', '谢谢'],
      ['claude', '不客气'],
    ])
  })

  test('送给窗口的话，先剥掉客户端夹在前头的提醒；给她的那份原样不动', async ($, on) => {
    const { clock, of } = machine(on, { note: NOTE })
    let got = ''
    on('prompt.submit', ($, e) => ((got = e.text), { text: e.text }) as any)
    await $.session.start(BEGIN)
    const text = `<system-reminder>\n${'字'.repeat(7000)}\n</system-reminder>\n\n<side-sessions-event>都停了</side-sessions-event>`
    await $.prompt.submit({ text, wait: false, origin: { kind: 'auto-continuation' } } as any)
    await clock.advance(4000)
    expect(of('prompt.submit').map((d: any) => d.text)).toEqual(['<side-sessions-event>都停了</side-sessions-event>'])
    expect(got).toBe(text)
  })

  test('小助手用的工具不送，动了文件的才送', async ($, on) => {
    const { clock, of } = machine(on, { note: NOTE })
    on('classic.PostToolUse', () => ({}))
    await $.session.start(BEGIN)
    await clock.advance(4000)
    const jobs: [string, unknown][] = [
      ['Read', 'x'],
      ['Write', { type: 'create' }],
      ['Bash', { stdout: '' }],
      ['Bash', { stdout: '', bashEditDiff: { changedFiles: ['C:/work/shop/a.ts'] } }],
    ]
    for (const [tool_name, tool_response] of jobs)
      await $.classic.PostToolUse({ agent_id: 'a1', tool_name, tool_input: {}, tool_response, tool_use_id: 'toolu_1' } as any)
    await clock.advance(4000)
    expect(of('tool.done').map((d: any) => [d.agentId, d.tool])).toEqual([['a1', 'Write'], ['a1', 'Bash']])
  })

  test('旧记录里的收尾排在清单后面，那边才知道最后一条也勾上了；长内容裁短时写明共多少行', async ($, on) => {
    const done = (tool: string, input: object) => ({ tool, tool_use_id: `toolu_${tool.slice(-4)}`, input, text: 'ok' })
    const { clock, of } = machine(on, { note: NOTE }, [
      { role: 'user', text: '开工', toolUses: [] },
      {
        role: 'assistant',
        text: '好了',
        toolUses: [
          done('mcp__ccd_turn__update_plan', { items: [{ content: '甲', status: 'in_progress' }] }),
          done('Write', { file_path: 'C:/work/shop/a.md', content: '一行\n'.repeat(2000) }),
          done('mcp__ccd_turn__wrap_up', { recap: '做完了' }),
        ],
      },
    ])
    await $.session.start(BEGIN)
    await clock.advance(4000)
    expect(of('tool.done').map((d: any) => d.tool)).toEqual(['mcp__ccd_turn__update_plan', 'mcp__ccd_turn__wrap_up'])
    expect(of('history')[0].rows.find((r: any) => r.tool === 'Write').input.content.endsWith('…[共 6000 字，2000 行]')).toBe(true)
  })

  test('旧记录里的待办：你最近一回开口以前动的，标明是以前的；那以后动的不标', async ($, on) => {
    const plan = (id: string, input: object) => ({ tool: 'mcp__ccd_turn__update_plan', tool_use_id: id, input, text: 'ok' })
    const { clock, of } = machine(on, { note: NOTE }, [
      { role: 'user', text: '第一件', toolUses: [] },
      { role: 'assistant', text: '好', toolUses: [plan('toolu_1', { items: [{ content: '甲', status: 'in_progress' }] })] },
      { role: 'user', text: '<task-notification>\n<status>completed</status>\n</task-notification>', toolUses: [] },
      { role: 'assistant', text: '', toolUses: [plan('toolu_2', { advance: true })] },
      { role: 'user', text: '第二件', toolUses: [] },
      { role: 'assistant', text: '好', toolUses: [plan('toolu_3', { items: [{ content: '乙', status: 'in_progress' }] })] },
    ])
    await $.session.start(BEGIN)
    await clock.advance(4000)
    expect(of('tool.done').map((d: any) => [d.id, d.isOld])).toEqual([['toolu_1', true], ['toolu_2', true], ['toolu_3', undefined]])
  })

  // 真客户端里量过的样子：一次回复叫了三样，旧记录里拆成三条，先做完的结果夹在中间
  const three = () => {
    const did = (id: string, tool: string, input: object = {}) => ({ role: 'assistant', text: '', toolUses: [{ tool, tool_use_id: id, input, text: 'ok', result: {} }] })
    const back = (id: string) => ({ role: 'user', text: '', toolUses: [], toolResults: [{ tool_use_id: id, text: 'ok' }] })
    const past = [
      { role: 'user', text: '看看', toolUses: [] },
      did('t1', 'Bash'), did('t2', 'SendUserFile', { files: ['a.png'] }), back('t2'), did('t3', 'AskUserQuestion'), back('t1'), back('t3'),
      did('t4', 'SendUserFile', { files: ['b.png'] }), back('t4'), did('t5', 'Bash'), back('t5'),
    ]
    const call = (...ids: string[]) => ({ role: 'assistant', content: [{ type: 'text', text: '好' }, ...ids.map(id => ({ type: 'tool_use', id, name: 'x', input: {} }))] })
    const api = [{ role: 'user', content: [{ type: 'text', text: '看看' }] }, call('t1', 't2', 't3'), { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1' }] }, call('t4'), { role: 'user', content: [] }, call('t5')]
    return { past, api }
  }

  // 真客户端里量过的先后：重开一个会话，先来 classic.SessionStart，那时对话还读不出来；几十毫秒后 session.start 来了才读得到
  test('客户端关掉重开：头一声来得太早，读不出旧记录的，等下一声再备，不当成没有', async ($, on) => {
    const { clock, of, world } = machine(on, { note: NOTE, unbound: true }, three().past)
    on('classic.SessionStart', () => ({}))
    await $.classic.SessionStart({ source: 'resume', session_title: '接着干' } as any)
    await clock.advance(50)
    world.unbound = false
    await $.session.start(BEGIN)
    await clock.advance(4000)
    expect(of('history').length).toBe(1)
    expect(of('history')[0].rows.filter((r: any) => r.who === 'do').length).toBe(5)
    expect(of('past').filter((d: any) => d.on)[0].title).toBe('接着干')
  })

  test('一直读不出旧记录的：只当没有，照样连得上，后面的照送', async ($, on) => {
    const { clock, of } = machine(on, { note: NOTE, unbound: true }, three().past)
    on('classic.SessionStart', () => ({}))
    on('prompt.submit', ($, e) => ({ text: e.text }) as any)
    await $.classic.SessionStart({ source: 'resume' } as any)
    await $.session.start(BEGIN)
    await clock.advance(4000)
    await $.prompt.submit({ text: '在吗', wait: false, origin: { kind: 'composer' } } as any)
    await clock.advance(4000)
    expect(of('history')).toEqual([])
    expect(of('prompt.submit').map((d: any) => d.text)).toEqual(['在吗'])
  })

  test('旧记录里发过文件的：哪几样是一口气叫的，说得出来；单独叫的不标', async ($, on) => {
    const { past, api } = three()
    const { clock, of } = machine(on, { note: NOTE, api }, past)
    await $.session.start(BEGIN)
    await clock.advance(4000)
    const did = of('history')[0].rows.filter((r: any) => r.who === 'do')
    expect(did.map((r: any) => r.tool)).toEqual(['Bash', 'SendUserFile', 'AskUserQuestion', 'SendUserFile', 'Bash'])
    const lots = did.map((r: any) => r.lot)
    expect(lots[0]).toBeGreaterThan(0)
    expect(lots.slice(0, 3).every((n: number) => n === lots[0])).toBe(true)
    expect(lots.slice(3)).toEqual([undefined, undefined])
  })

  test('没发过文件的，不去多读那一遍；读不到、读回来的认不得，就当不知道，别的照送', async ($, on) => {
    const { past, api } = three()
    const plain = machine(on, { note: NOTE, api }, past.filter(row => !row.toolUses.some((use: any) => use.tool === 'SendUserFile')))
    await $.session.start(BEGIN)
    await plain.clock.advance(4000)
    expect(plain.asApi()).toBe(0)
    expect(plain.of('history')[0].rows.filter((r: any) => r.who === 'do').length).toBe(3)
  })

  for (const [name, api] of [['空的', []], ['说不给', { deny: '不行' }], ['缺胳膊少腿', [{ role: 'assistant' }, { role: 'assistant', content: [{ type: 'tool_use' }, { type: 'tool_use' }] }]]] as [string, unknown][])
    test(`那一遍读回来是${name}：不标，别的照送`, async ($, on) => {
      const { clock, of } = machine(on, { note: NOTE, api }, three().past)
      await $.session.start(BEGIN)
      await clock.advance(4000)
      const did = of('history')[0].rows.filter((r: any) => r.who === 'do')
      expect(did.length).toBe(5)
      expect(did.every((r: any) => r.lot === undefined)).toBe(true)
    })

  test('装上之前的有上限：从最近的往回补，补满为止', async ($, on) => {
    const { clock, of } = machine(on, { note: NOTE }, Array.from({ length: 240 }, (_, n) => ({ role: n % 2 ? 'assistant' : 'user', text: `${n} ${'字'.repeat(3900)}`, toolUses: [] })))
    await $.session.start(BEGIN)
    await clock.advance(4000)
    const rows = of('history')[0].rows
    expect(rows.at(-1).text.startsWith('239 ')).toBe(true)
    expect(JSON.stringify(rows).length).toBeLessThan(310000)
    expect(rows.length).toBeGreaterThan(60)
  })

  test('晚开也接得上：之前说的、做的都在，写到一半的字从头补', async ($, on) => {
    const { clock, world, lines } = machine(on, {}, [
      { role: 'user', text: '更早说的', toolUses: [] },
      { role: 'assistant', text: '更早答的', toolUses: [{ tool: 'mcp__ccd_turn__update_plan', tool_use_id: 'toolu_p', input: { items: [{ content: '甲', status: 'in_progress' }] }, text: 'ok' }] },
    ])
    on('prompt.submit', ($, e) => ({ text: e.text }) as any)
    let go = () => {}
    const held = new Promise<void>(done => (go = done))
    on('turn.step', async function* () {
      yield { kind: 'text', index: 0, text: '写到一半' } as any
      await held
      yield { kind: 'text', index: 0, text: '，写完了' } as any
      return answer as any
    })
    await $.session.start(BEGIN)
    await $.prompt.submit({ text: '开工', wait: false, origin: { kind: 'composer' } } as any)
    const stream = $.turn.step(STEP as any)
    await stream.next()
    const rest = stream.next()
    Object.assign(world, { note: NOTE, again: true })
    await clock.advance(5000)
    const got = lines()
    expect(got[0]!.d).toEqual({ on: true, root: 'C:/work/shop', repo: 'C:/work/shop', version: '2.1.354', state: 'busy', mail: true })
    expect(got.map(l => l.e)).toEqual([
      'past', 'history', 'tool.done', 'prompt.submit', 'step.open', 'step.piece', 'session.measure', 'past',
    ])
    expect(got[1]!.d.rows).toEqual([{ who: 'you', text: '更早说的' }, { who: 'claude', text: '更早答的' }])
    expect(got[5]!.d).toEqual({ turnId: 't1', at: 0, kind: 'text', id: null, from: 0, add: '写到一半' })
    go()
    await rest
    await drain(stream)
    await clock.advance(200)
    expect(lines().filter(l => l.e === 'step.piece').at(-1)!.d).toEqual({
      turnId: 't1', at: 0, kind: 'text', id: null, from: 4, add: '，写完了',
    })
  })

  test('额度用完才停的那次：为什么停、哪一刻满的，晚开也说得出来；平常的用量只留最新一条', async ($, on) => {
    const { clock, world, lines } = machine(on)
    on('classic.StopFailure', () => ({}))
    on('session.measure', ($, e: any) => e)
    await $.session.start(BEGIN)
    const measure = (percentUsed: number) =>
      $.session.measure({ context: { tokens: 1, window: 10 }, rateLimits: [{ kind: 'five_hour', percentUsed }], changed: ['rateLimits'] } as any)
    for (const n of [40, 60, 100, 100, 100, 3, 5]) await measure(n)
    await $.classic.StopFailure({ error: 'rate_limit' })
    await $.classic.StopFailure({ error: 'overloaded', agent_id: 'a1' } as any)
    Object.assign(world, { note: NOTE, again: true })
    await clock.advance(5000)
    const sent = lines().filter(l => l.e === 'session.measure' && l.d.rateLimits?.length).map(l => l.d.rateLimits[0].percentUsed)
    expect(sent).toEqual([100, 5])
    expect(lines().filter(l => l.e === 'stop.failure').map(l => l.d)).toEqual([{ error: 'rate_limit' }])
  })

  test('工作流里的智能体属于哪一步：读客户端存的小卡片，晚写好的等得到；没分步的、一直没有的不送', async ($, on) => {
    const cards: { [file: string]: string } = {
      [slip('wf_1', 'a1')]: JSON.stringify({ description: '对代码', workflowPhase: '挑毛病', prompt: '别的不送' }),
      [slip('wf_1', 'a3')]: '{"description":"没分步"}',
      [slip('wf_1', 'a4')]: '{"workflowPha', // 正写到一半
    }
    const { clock, lines, cardsAsked, cardsRead } = machine(on, { note: NOTE, cards })
    let made = 0
    on('agent.spawn', () => ({ model: 'm', agentId: `a${++made}` }) as any)
    const spawn = (more: object) =>
      $.agent.spawn({
        tool_use_id: 'toolu_w', prompt: '查', description: '查', subagentType: 'workflow-subagent',
        provider: { plugin: 'engine', tier: 'core' }, parentModel: 'm', background: true, fork: false, ...more,
      } as any)
    await $.session.start(BEGIN)
    for (let n = 1; n <= 5; n++) await spawn({ workflow: { runId: 'wf_1', agentIndex: n } })
    await spawn({ workflow: { runId: '../../别处', agentIndex: 6 } }) // 不像编号的，不拿去拼路径
    await spawn({ subagentType: 'Explore' }) // 普通的小助手不看
    await clock.advance(400)
    cards[slip('wf_1', 'a2')] = '{"workflowPhase":"反驳"}'
    cards[slip('wf_1', 'a4')] = '{"workflowPhase":"反驳"}'
    await clock.advance(40000)
    const got = lines().filter(l => l.e === 'agent.phase').map(l => l.d)
    expect(got).toEqual([{ agentId: 'a1', phase: '挑毛病' }, { agentId: 'a2', phase: '反驳' }, { agentId: 'a4', phase: '反驳' }])
    expect([...cardsRead].sort()).toEqual(['a1', 'a2', 'a3', 'a4'].map(id => slip('wf_1', id)))
    expect([...cardsAsked].sort()).toEqual(['a1', 'a2', 'a3', 'a4', 'a5'].map(id => slip('wf_1', id)))
    expect(lines().some(l => JSON.stringify(l).includes('别的不送'))).toBe(false)
  })

  test('会话不在这台电脑上留记录的：不去找小卡片，别的照常', async ($, on) => {
    const { clock, lines, cardsAsked } = machine(on, { note: NOTE })
    on('agent.spawn', () => ({ model: 'm', agentId: 'a1' }) as any)
    await $.session.start(BEGIN)
    await $.agent.spawn({
      tool_use_id: 'toolu_w', prompt: '查', description: '查', subagentType: 'workflow-subagent', workflow: { runId: 'wf_1', agentIndex: 1 },
      provider: { plugin: 'engine', tier: 'core' }, parentModel: 'm', background: true, fork: false,
    } as any)
    await clock.advance(40000)
    expect(lines().filter(l => /^agent\./.test(l.e)).map(l => l.e)).toEqual(['agent.spawn', 'agent.spawned'])
    expect(cardsAsked.size).toBe(0)
  })

  test('有上限：干再久也不越攒越多；你最近说的、待办、还没完的小助手（连它属于哪一步）都还在', async ($, on) => {
    const { clock, world, lines, posts } = machine(on, { cards: { [slip('wf_1', 'a1')]: '{"workflowPhase":"查资料"}' } })
    on('prompt.submit', ($, e) => ({ text: e.text }) as any)
    on('agent.spawn', () => ({ model: 'm', agentId: 'a1' }) as any)
    on('classic.PostToolUse', () => ({}))
    await $.session.start(BEGIN)
    await $.prompt.submit({ text: '最近说的', wait: false, origin: { kind: 'composer' } } as any)
    const tool = (tool_name: string, tool_input: any, tool_response: any, n: number | string) =>
      $.classic.PostToolUse({ tool_name, tool_input, tool_response, tool_use_id: `toolu_${n}` })
    await tool('mcp__ccd_turn__update_plan', { items: [{ content: '甲', status: 'in_progress' }] }, '', 'plan')
    await $.agent.spawn({
      tool_use_id: 'toolu_s', prompt: '查', description: '没做完的', subagentType: 'workflow-subagent', workflow: { runId: 'wf_1', agentIndex: 1 },
      provider: { plugin: 'engine', tier: 'core' }, parentModel: 'm', background: true, fork: false,
    } as any)
    await tool('Bash', { command: 'npm run dev' }, { stdout: '', backgroundTaskId: 'bjob00001' }, 'job')
    for (let n = 0; n < 40; n++) {
      for (let k = 0; k < 30; k++) await tool('Bash', { command: 'x' }, { stdout: '很长的输出 '.repeat(400) }, `${n}-${k}`)
      await clock.advance(1000)
    }
    Object.assign(world, { note: NOTE, again: true })
    await clock.advance(5000)
    const total = posts.reduce((sum, p) => sum + p.body.length, 0)
    expect(total).toBeGreaterThan(900000)
    expect(total).toBeLessThan(1600000)
    expect(posts.every(p => p.body.length < 1000000)).toBe(true)
    const got = lines()
    expect(got.filter(l => l.e === 'prompt.submit').map(l => l.d.text)).toEqual(['最近说的'])
    expect(got.filter(l => /^agent\./.test(l.e)).map(l => l.e)).toEqual(['agent.spawn', 'agent.spawned', 'agent.phase'])
    expect(got.filter(l => l.d.result?.backgroundTaskId).length).toBe(1)
    expect(got.filter(l => /update_plan/.test(l.d.tool)).length).toBe(1)
  })
})

// 客户端给小模组留的那个格子。held 是里头的东西
const box = (on: On, held: { value?: any; version: number } = { version: 0 }) => {
  const writes: any[] = []
  on('state.get', () => ({ value: { ...held } }) as any)
  on('state.set', ($, e: any) => {
    writes.push(e)
    Object.assign(held, { value: e.value, version: held.version + 1 })
    return { value: { isSet: true, version: held.version } } as any
  })
  return { held, writes }
}

// 和小模组换了新版一样：手上记的都没了，格子还在。换走会话再换回来，走的就是这条路
const renew = async ($: any, { world, clock }: any) => {
  for (const id of ['sid-9', 'sid-1']) {
    world.sid = id
    world.again = true
    await $.classic.SessionStart({ source: 'resume' })
  }
  await clock.advance(4000)
}

// 旧记录里的几条
const YOU = { role: 'user', text: '开工', toolUses: [] }
const TIDIED = { role: 'user', text: 'This session is being continued from a previous conversation that ran out of context.', toolUses: [] }
const used = (tool: string, input: object, result: object, more: object = {}) => ({ tool_use_id: tool, tool, input, result, text: '', ...more })
const EARLY = { role: 'assistant', text: '好', toolUses: [used('Write', { file_path: 'C:\\work\\shop\\早先.md', content: 'x' }, { type: 'create' })] }
const SENT = { role: 'assistant', text: '好', toolUses: [used('SendUserFile', {}, { attachments: [{ path: 'C:\\work\\shop\\甲.ts' }] }), used('Write', { file_path: 'C:\\work\\shop\\乙.md', content: 'x' }, { type: 'create' })] }
const names = (rows: any[]) => rows.map(row => row.path.slice('C:/work/shop/'.length))

const actor = ($: any, on: On) => {
  on('prompt.submit', ($, e) => ({ text: e.text }) as any)
  on('turn.complete', () => ({ text: '' }) as any)
  on('turn.step', async function* () { return answer as any })
  on('classic.PostToolUse', () => ({}))
  on('classic.Interrupt', () => ({}))
  const step = () => drain($.turn.step(STEP as any)) // 她又开始一步：排着的话，这时才看到
  const tell = (text: string, kind = 'composer', more = {}) => $.prompt.submit({ text, wait: false, origin: { kind }, ...more })
  return {
    step,
    tell,
    say: async (text = '开工') => {
      await tell(text)
      await step()
    },
    did: (tool_name: string, tool_input: any, tool_response: any, agent_id?: string, duration_ms?: number) =>
      $.classic.PostToolUse({ tool_name, tool_input, tool_response, tool_use_id: 'toolu_1', ...(agent_id && { agent_id }), ...(duration_ms && { duration_ms }) }),
    end: () => $.turn.complete({ turnId: 't1', reason: 'answer', isAborted: false, answer: '好了' }),
  }
}
const DIR = 'C:\\work\\shop\\'
const patch = (plus: number, minus: number) => [{ lines: [' 原样', ...Array(plus).fill('+新'), ...Array(minus).fill('-旧')] }]

// 几条命令同时在跑，同一处改动每条都报一遍。要紧的是谁跑的、从几点跑到几点，假时钟管不到，所以直接考账本：几点、跑了多久都写明
describe('同时在跑的几条命令', () => {
  type Seen = [name: string, plus?: number, minus?: number]
  const T0 = 1e12
  // 一条命令在 at 秒跑完，跑了 s 秒（不知道就空着），看见这些文件变了。没写行数的是图片。by：哪个小助手跑的
  const ran = (at: number, s: number | undefined, rows: Seen[], more: object = {}, by = 'a1') =>
    note(T0 + at * 1000, 'Bash', {}, {
      bashEditDiff: {
        files: [],
        moreFiles: rows.length,
        changedFiles: rows.map(row => DIR + row[0]),
        changedLines: rows.map(([, added, removed]) => (added === undefined ? null : { added, removed })),
        shared: true,
        ...more,
      },
    }, by === '' ? undefined : by, s === undefined ? undefined : s * 1000)
  const edited = (at: number, ms: number, name: string, plus: number, minus: number, by?: string) =>
    note(T0 + at * 1000, 'Edit', { file_path: DIR + name }, { structuredPatch: patch(plus, minus) }, by, ms)
  const born = (...names: string[]) => ({ createdFiles: names.map(name => DIR + name) })
  const gone = (...names: string[]) => ({ deletedFiles: names.map(name => DIR + name) })
  const files = () => {
    const rows = bill().files.map(f => `${f.path.slice(13)} +${f.plus} -${f.minus}${f.isNew ? ' 新' : ''}${f.isGone ? ' 删' : ''}`)
    wipe()
    return rows
  }

  test('同一处改动报了几遍，只算一次', async () => {
    // 2026-12-26 真出过的一轮：主对话改了两回文档，后台小助手的命令正跑着，另一个会话又往同一个文件夹里写了个网页
    const docs: Seen[] = [['路线.md', 1, 1], ['方案.md', 4, 4], ['单子.md', 4, 4]]
    ran(45.3, 0.6, docs, {}, '')
    ran(45.8, 5, docs)
    ran(67.7, 0.6, [['方案.md', 1, 1]], {}, '')
    ran(69.6, 22.3, [['方案.md', 1, 1], ['两颗头.html', 42, 0]], born('两颗头.html'), 'a2')
    ran(70.2, 20.2, [['方案.md', 1, 1], ['两颗头.html', 42, 0]], born('两颗头.html'), 'a3')
    expect(files()).toEqual(['路线.md +1 -1', '方案.md +5 -5', '单子.md +4 -4', '两颗头.html +42 -0 新'])
  })

  test('谁先报上来都一样', async () => {
    ran(10, 10, [['a.ts', 4, 0]]) // 跑得久的先报
    ran(10.1, 0.5, [['a.ts', 4, 0]], {}, 'a2') // 真动手的那条后报
    expect(files()).toEqual(['a.ts +4 -0'])
  })

  test('一条接一条的，照样累上：报得晚了一点点，看着叠上几毫秒，也不算撞', async () => {
    for (const [at, s] of [[1, 0.5], [1.497, 0.5], [2.1, 0.5]] as const) ran(at, s, [['a.ts', 1, 1]])
    expect(files()).toEqual(['a.ts +3 -3'])
    ran(1, 0.5, [['a.ts', 1, 1]])
    ran(1.497, 0.5, [['a.ts', 1, 1]], {}, 'a2') // 换成两个人的，叠上一点点也是撞
    expect(files()).toEqual(['a.ts +1 -1'])
  })

  test('同一句话里连着改同一个文件，每回都是一行换一行：一回都不漏', async () => {
    for (const at of [1, 1.004, 1.009]) edited(at, 6, 'a.ts', 1, 1)
    ran(1.2, 0.1, [['a.ts', 1, 1]], { shared: undefined }, '')
    ran(1.25, 0.1, [['a.ts', 1, 1]], { shared: undefined }, '') // 客户端说了没有别的命令同时在跑，那就是两回
    expect(files()).toEqual(['a.ts +5 -5'])
  })

  test('长的一条包着好几条短的：加起来够数就是报过的，多出来的才算新的', async () => {
    ran(5, 0.5, [['a.ts', 4, 0]])
    ran(12, 0.5, [['a.ts', 1, 0]])
    ran(20, 20, [['a.ts', 5, 0]], {}, 'a2')
    ran(21, 20, [['a.ts', 7, 0]], {}, 'a3') // 自己又加了两行
    expect(files()).toEqual(['a.ts +7 -0'])
  })

  test('报过的那一处干完以后才开始的，算另一处', async () => {
    ran(9, 1, [['a.ts', 1, 1]])
    ran(10, 10, [['a.ts', 1, 1]], {}, 'a2')
    ran(12, 2.5, [['a.ts', 1, 1]], {}, 'a3')
    expect(files()).toEqual(['a.ts +2 -2'])
  })

  test('两个小助手同时用编辑工具改同一个文件：各报各的，不会重', async () => {
    edited(5, 10, 'a.ts', 1, 1, 'a1')
    edited(5.004, 10, 'a.ts', 1, 1, 'a2')
    expect(files()).toEqual(['a.ts +2 -2'])
  })

  test('撞上的是写文件的工具，也只算一次。快得不到一毫秒的也认得', async () => {
    edited(5, 5, 'a.ts', 3, 1)
    edited(6, 0, 'c.ts', 2, 2, 'a2')
    note(T0 + 8000, 'Write', { file_path: `${DIR}b.md`, content: '一\n二\n' }, { type: 'create' }, undefined, 5)
    ran(20, 20, [['a.ts', 3, 1], ['c.ts', 2, 2], ['b.md', 2, 0]], born('b.md'))
    expect(files()).toEqual(['a.ts +3 -1', 'c.ts +2 -2', 'b.md +2 -0 新'])
  })

  test('临时文件建了又删，删的那一下报了两遍：还是等于没有过', async () => {
    ran(1, 0.3, [['tmp.txt', 3, 0]], born('tmp.txt'))
    ran(3, 0.3, [['tmp.txt', 0, 3]], gone('tmp.txt'))
    ran(4, 2, [['tmp.txt', 0, 3]], gone('tmp.txt'), 'a2')
    expect(files()).toEqual([])
  })

  test('在不在，听最后报上来的：撞在一起删了又重建的，不能还写着删掉', async () => {
    ran(5, 5, [['图.png'], ['gen.ts', 0, 100]], gone('图.png', 'gen.ts'))
    ran(8, 5, [['图.png'], ['gen.ts', 0, 40]], {}, 'a2')
    expect(files()).toEqual(['图.png +0 -0', 'gen.ts +0 -100'])
    ran(3, 3, [['tmp.png']], born('tmp.png'))
    ran(4, 3, [['tmp.png']], gone('tmp.png'), 'a2')
    ran(5, 3, [['tmp.png']], born('tmp.png'), 'a3')
    expect(files()).toEqual(['tmp.png +0 -0 新'])
  })

  test('改过再删：删的行数要算进去。没了又新建的，从头数', async () => {
    edited(5, 5, 'a.ts', 5, 3)
    ran(10, 10, [['a.ts', 0, 98]], gone('a.ts'))
    expect(files()).toEqual(['a.ts +5 -101 删'])
    edited(5, 5, 'a.ts', 3, 1)
    ran(10, 1, [['a.ts', 0, 50]], gone('a.ts'))
    ran(20, 1, [['a.ts', 52, 0]], born('a.ts'))
    expect(files()).toEqual(['a.ts +52 -0'])
  })

  test('整份重写的从头数，之前那几笔也不再拿来抵', async () => {
    ran(5, 5, [['a.md', 2, 0]])
    note(T0 + 6000, 'Write', { file_path: `${DIR}a.md`, content: 'x' }, { type: 'update', structuredPatch: patch(1, 1) }, undefined, 5)
    ran(9, 8, [['a.md', 3, 1]], {}, 'a2') // 看见的是重写的那一下，外加它自己的两行
    expect(files()).toEqual(['a.md +3 -1'])
  })

  test('不知道跑了多久，就和客户端一样：只列文件，不写行数。没撞上的照写', async () => {
    ran(1, undefined, [['a.ts', 4, 4]])
    ran(2, undefined, [['b.ts', 2, 0]], { shared: undefined })
    expect(files()).toEqual(['a.ts +0 -0', 'b.ts +2 -0'])
  })

  test('从客户端来的信号一路走到账上：跑了多久、谁跑的，都带着。你又开口以后，跨着两轮的那条只列名字', async ($, on) => {
    const { clock, of } = machine(on, { note: NOTE })
    box(on)
    const { say, did, end } = actor($, on)
    const diff = { bashEditDiff: { files: [], moreFiles: 1, changedFiles: [`${DIR}a.ts`], changedLines: [{ added: 4, removed: 4 }], shared: true } }
    await $.session.start(BEGIN)
    await clock.advance(4000)
    await say()
    await did('Bash', {}, diff, undefined, 600)
    await did('Bash', {}, diff, 'a1', 5000)
    await did('Write', { file_path: `${DIR}scratchpad\\b.md`, content: 'x' }, { type: 'create' }, 'a1')
    await did('Write', { file_path: `${DIR}c.md`, content: 'x' }, { type: 'create' }, 'a1')
    await end()

    await say('再来')
    await did('Bash', {}, diff, 'a2', 9000)
    await end()
    await clock.advance(1000)
    const row = { path: 'C:/work/shop/a.ts', isCommand: true }
    const page = { path: 'C:/work/shop/c.md', plus: 1, minus: 0, isNew: true }
    expect(of('turn.complete').map((d: any) => d.files)).toEqual([[{ ...row, plus: 4, minus: 4 }, page], [{ ...row, plus: 0, minus: 0 }]])
    expect(of('turn.complete')[0].made).toEqual([]) // 小助手写的，不算她交给你的
  })
})

describe('小账', () => {
  test('这一轮改过的、整个会话里写过递过的，随"做完了"一起送；你又开口，改过的从头记，写过的接着留', async ($, on) => {
    const { clock, of } = machine(on, { note: NOTE })
    const { writes } = box(on)
    const { say, did, end } = actor($, on)
    await $.session.start(BEGIN)
    await clock.advance(4000)
    await say()
    await did('Write', { file_path: `${DIR}说明.md`, content: '一\n二\n三\n' }, { type: 'create', structuredPatch: [] })
    await did('Edit', { file_path: `${DIR}说明.md` }, { structuredPatch: patch(2, 1) })
    await did('Edit', { file_path: `${DIR}pay.ts` }, { structuredPatch: patch(4, 3) }, 'a1')
    await did('Write', { file_path: `${DIR}scratchpad\\试.js`, content: 'x' }, { type: 'create' })
    await did('SendUserFile', { files: ['图.png'] }, { attachments: [{ path: `${DIR}scratchpad\\图.png`, size: 9, isImage: true }] })
    await end()
    await say('再来')
    await did('Read', {}, 'x')
    await end()
    await clock.advance(1000)
    const [one, two] = of('turn.complete')
    expect(one.files).toEqual([
      { path: 'C:/work/shop/说明.md', plus: 5, minus: 1, isNew: true },
      { path: 'C:/work/shop/pay.ts', plus: 4, minus: 3 },
    ])
    expect(one.made.map((m: any) => [m.path, m.isSent])).toEqual([['C:/work/shop/说明.md', undefined], ['C:/work/shop/scratchpad/图.png', true]])
    expect(of('tool.done').some((d: any) => d.tool === 'Write')).toBe(true)
    expect(two.files).toEqual([])
    expect(two.made).toEqual(one.made)
    expect(writes.every(w => w.plugin === 'claudeoffice' && w.key === 'ledger')).toBe(true)
    expect(writes.some(w => 'lasts' in w)).toBe(false) // 只在内存里：带了 lasts，客户端就会往对话文件里添行
    expect(writes.at(-1).value).toEqual({ files: [], made: one.made, sid: 'sid-1' })
    expect(JSON.stringify(writes)).not.toContain('一\\n二') // 只有路径和行数，没有内容
  })

  test('哪儿算新的一轮，和客户端一样：你半路插的话，等她看到了才算；后台报信、别的会话来信，都不算', async ($, on) => {
    const { clock, of } = machine(on, { note: NOTE })
    const { held } = box(on)
    const { say, step, tell, did, end } = actor($, on)
    const edit = (name: string) => did('Edit', { file_path: `${DIR}${name}` }, { structuredPatch: patch(1, 0) })
    const bell = '<task-notification>\n<task-id>b1</task-id>'
    await $.session.start(BEGIN)
    await clock.advance(4000)
    await say()
    await edit('a.ts')
    await tell(bell, 'task-notification', { turnId: 't1' }) // 她忙着时来的
    await tell('别的会话说了一句', 'peer', { turnId: 't1', isMeta: true })
    await step()
    await edit('b.ts')
    await end()
    await tell(bell, 'task-notification') // 她闲着时来的，把她叫醒了
    await step()
    await edit('c.ts')
    await tell('再改 e', 'composer', { turnId: 't1' }) // 你插了一句，她手上还有一件没完
    await edit('d.ts')
    await clock.advance(100)
    expect(held.value.files.map((f: any) => f.path.slice(-4))).toEqual(['a.ts', 'b.ts', 'c.ts', 'd.ts'])
    await step()
    await edit('e.ts')
    await tell('再改 f', 'composer', { turnId: 't1' }) // 她正说最后一段话，这句留到下一轮
    await end()
    await step()
    await edit('f.ts')
    await end()
    await clock.advance(1000)
    expect(of('turn.complete').map((d: any) => d.files.map((f: any) => f.path.slice(-4)).join(' '))).toEqual(['a.ts b.ts', 'e.ts', 'f.ts'])
  })

  test('当场就存：干到一半小模组换新，上一轮的不混进来，这一轮前面的不丢', async ($, on) => {
    const { clock } = machine(on, { note: NOTE })
    const { held } = box(on, { value: { files: [{ path: 'C:/work/shop/last.ts', plus: 1, minus: 0 }], made: [], sid: 'sid-1' }, version: 3 })
    const { say, did } = actor($, on)
    await $.session.start(BEGIN)
    await clock.advance(4000)
    await say()
    await clock.advance(10)
    expect(held.value.files).toEqual([])
    await did('Write', { file_path: `${DIR}说明.md`, content: 'x' }, { type: 'create' })
    await clock.advance(10)
    expect(held.value.files.map((f: any) => f.path)).toEqual(['C:/work/shop/说明.md'])
    expect(held.value.made.length).toBe(1)
  })

  test('只聊天、没动文件的会话，只存一份空账：下回换新才分得清，是没写过，还是没记着', async ($, on) => {
    const { clock } = machine(on, { note: NOTE })
    const { writes } = box(on)
    const { say, did, end } = actor($, on)
    await $.session.start(BEGIN)
    await clock.advance(4000)
    await say()
    await did('Read', {}, 'x')
    await end()
    await say('再聊两句')
    await end()
    await clock.advance(1000)
    expect(writes.map(w => w.value)).toEqual([{ files: [], made: [], sid: 'sid-1' }])
  })

  test('送出去的时候遮钥匙，不遮到账上：下一轮路径还认得', async ($, on) => {
    const { clock, of, posts } = machine(on, { note: NOTE })
    const { held } = box(on)
    const { say, did, end } = actor($, on)
    await $.session.start(BEGIN)
    await clock.advance(4000)
    await say()
    await did('Write', { file_path: `${DIR}${ODD}.md`, content: 'x' }, { type: 'create' })
    await end()
    await clock.advance(1000)
    await say()
    await did('Write', { file_path: `${DIR}乙.md`, content: 'x' }, { type: 'create' })
    await end()
    await clock.advance(1000)
    expect(of('turn.complete')[1].made.map((m: any) => m.path)).toEqual(['C:/work/shop/[REDACTED].md', 'C:/work/shop/乙.md'])
    expect(posts.some(p => p.body.includes(ODD))).toBe(false)
    expect(held.value.made.map((m: any) => m.path)).toEqual([`C:/work/shop/${ODD}.md`, 'C:/work/shop/乙.md'])
  })

  test('文件再多、路径再长，也放得进客户端给的格子', async ($, on) => {
    const { clock } = machine(on, { note: NOTE })
    const { held } = box(on)
    const { say, did, end } = actor($, on)
    const far = `${DIR}${'很长的文件夹名\\'.repeat(20)}`
    await $.session.start(BEGIN)
    await clock.advance(4000)
    await say()
    for (let n = 0; n < 200; n++) await did('Write', { file_path: `${far}${n}.md`, content: 'x' }, { type: 'create' })
    await did('Bash', {}, { bashEditDiff: { changedFiles: Array.from({ length: 400 }, (_, n) => `${far}${n}.ts`) } })
    await end()
    await clock.advance(1000)
    expect(JSON.stringify(held.value).length).toBeLessThan(100000)
    expect(held.value.files.length).toBeGreaterThan(100)
    expect(held.value.made.at(-1).path).toMatch(/\/199\.md$/) // 最近的留着
  })

  test('账上写的几点，和送出去的那一笔一样：世界靠它认出是不是同一次', async ($, on) => {
    const { clock, lines, of } = machine(on, { note: NOTE })
    box(on)
    const { did, end } = actor($, on)
    await $.session.start(BEGIN)
    await clock.advance(4000)
    await did('Write', { file_path: `${DIR}a.md`, content: 'x' }, { type: 'create' })
    await clock.advance(1000)
    await end()
    await clock.advance(1000)
    expect(of('turn.complete')[0].made[0].at).toBe(lines().find(l => l.e === 'tool.done')!.t)
  })

  test('用命令改的：客户端数好了就照它的；自己建了又删的不算，她写的又删了算删掉', async ($, on) => {
    const { clock, of } = machine(on, { note: NOTE })
    box(on)
    const { did, end } = actor($, on)
    const ran = (o: object) => did('Bash', { command: 'x' }, { stdout: '', bashEditDiff: { files: [], moreFiles: 0, ...o } })
    const [a, b, c, tmp] = ['a.ts', 'b.jpg', 'c.md', 'tmp.txt'].map(n => DIR + n)
    await $.session.start(BEGIN)
    await clock.advance(4000)
    await did('Write', { file_path: c, content: 'x' }, { type: 'create' })
    await ran({ changedFiles: [a, b, tmp], changedLines: [{ added: 3, removed: 1 }, null, { added: 1, removed: 0 }], createdFiles: [b, tmp] })
    await ran({ changedFiles: [a, c, tmp], changedLines: [{ added: 2, removed: 0 }, { added: 0, removed: 1 }, { added: 0, removed: 1 }], deletedFiles: [c, tmp] })
    await end()
    await clock.advance(1000)
    const got = of('turn.complete')[0]
    expect(got.files).toEqual([
      { path: 'C:/work/shop/c.md', plus: 1, minus: 1, isNew: true, isGone: true },
      { path: 'C:/work/shop/a.ts', plus: 5, minus: 1, isCommand: true },
      { path: 'C:/work/shop/b.jpg', plus: 0, minus: 0, isNew: true, isCommand: true },
    ])
    expect(got.made).toEqual([]) // 删掉的不再算交过
  })

  test('小模组换了新版：接着上回的账，配着以前的对话一起送', async ($, on) => {
    const { clock, of } = machine(on, { note: NOTE, again: true }, [
      { role: 'user', text: '开工', toolUses: [] },
      { role: 'assistant', text: '好了', toolUses: [] },
    ])
    const was = { files: [{ path: 'C:/work/shop/a.ts', plus: 3, minus: 1 }], made: [{ path: 'C:/work/shop/说明.md', at: 7 }] }
    box(on, { value: { files: [...was.files, { path: 5 }], made: [...was.made, '坏的'], sid: 'sid-1' }, version: 3 })
    const { did, end } = actor($, on)
    await $.session.start(BEGIN)
    await clock.advance(4000)
    expect(of('history')[0]).toEqual({ rows: [{ who: 'you', text: '开工' }, { who: 'claude', text: '好了' }], ...was })
    await did('Edit', { file_path: `${DIR}a.ts` }, { structuredPatch: patch(1, 0) })
    await end()
    await clock.advance(1000)
    expect(of('turn.complete')[0].files).toEqual([{ path: 'C:/work/shop/a.ts', plus: 4, minus: 1 }])
  })

  test('换新的时候你又说了话：上一轮改过的不混进这一轮', async ($, on) => {
    const { clock, of } = machine(on, { note: NOTE }, [{ role: 'user', text: '开工', toolUses: [] }])
    box(on, { value: { files: [{ path: 'C:/work/shop/a.ts', plus: 3, minus: 1 }], made: [{ path: 'C:/work/shop/说明.md', at: 7 }], sid: 'sid-1' }, version: 3 })
    const { say, did, end } = actor($, on)
    await $.session.start(BEGIN)
    await say()
    await did('Edit', { file_path: `${DIR}b.ts` }, { structuredPatch: patch(1, 0) })
    await clock.advance(4000)
    await end()
    await clock.advance(1000)
    const got = of('turn.complete')[0]
    expect(got.files.map((f: any) => f.path)).toEqual(['C:/work/shop/b.ts'])
    expect(got.made.map((m: any) => m.path)).toEqual(['C:/work/shop/说明.md'])
  })

  test('客户端关掉重开：格子是空的，先把旧记录里写过、递过的补上，再接着记', async ($, on) => {
    const { clock, of } = machine(on, { note: NOTE, again: true, gone: ['C:/work/shop/没了.md'] }, [
      YOU,
      EARLY,
      { role: 'assistant', text: '', toolUses: [
        used('Write', { file_path: `${DIR}没了.md`, content: 'x' }, { type: 'create' }),
        used('Write', { file_path: `${DIR}没写成.md`, content: 'x' }, {}, { isError: true }),
        used('Write', { file_path: `${DIR}正写着.md`, content: 'x' }, {}, { text: undefined }),
        used('Edit', { file_path: `${DIR}改的.ts` }, { structuredPatch: patch(1, 0) }),
        used('SendUserFile', {}, { attachments: [{ path: `${DIR}图.png` }] }),
      ] },
    ])
    const { held } = box(on)
    const { say, did, end } = actor($, on)
    await $.session.start(BEGIN)
    await clock.advance(4000)
    const [past] = of('history')
    expect(past.made).toEqual([{ path: 'C:/work/shop/早先.md', at: 1 }, { path: 'C:/work/shop/图.png', at: 1, isSent: true }])
    expect([past.files, past.isShort]).toEqual([undefined, undefined]) // 改过哪些，由窗口从旧记录里数；翻得到头，不算不全
    await say()
    await did('Write', { file_path: `${DIR}新的.md`, content: 'x' }, { type: 'create' })
    await end()
    await clock.advance(1000)
    expect(names(held.value.made)).toEqual(['早先.md', '图.png', '新的.md'])
    expect(names(of('turn.complete')[0].made)).toEqual(['早先.md', '图.png', '新的.md'])
  })

  test('更早的翻不到了，就说一声账不全；换新以后也还记得', async ($, on) => {
    const bench = machine(on, { note: NOTE, again: true }, [TIDIED, YOU])
    const { clock, of } = bench
    on('classic.SessionStart', () => ({}) as any)
    const { held } = box(on)
    const { say, did, end } = actor($, on)
    await $.session.start(BEGIN)
    await clock.advance(4000)
    expect(of('history')[0]).toEqual({ rows: [{ who: 'tidy' }, { who: 'you', text: '开工' }], made: [], isShort: true })
    await say()
    await did('Write', { file_path: `${DIR}新的.md`, content: 'x' }, { type: 'create' })
    await end()
    await clock.advance(1000)
    expect(held.value).toMatchObject({ sid: 'sid-1', isShort: true })
    await renew($, bench)
    expect(of('history').at(-1)).toMatchObject({ made: [{ path: 'C:/work/shop/新的.md' }], isShort: true })
  })

  for (const isChat of [true, false])
    test(`从头就装着的，${isChat ? '只聊过天，' : ''}压缩过再换新版：账是全的，不说不全`, async ($, on) => {
      const past: unknown[] = []
      const bench = machine(on, { note: NOTE }, past)
      on('classic.SessionStart', () => ({}) as any)
      box(on)
      const { say, did, end } = actor($, on)
      await $.session.start(BEGIN)
      await bench.clock.advance(4000)
      await say()
      if (!isChat) await did('Write', { file_path: `${DIR}新的.md`, content: 'x' }, { type: 'create' })
      await end()
      await bench.clock.advance(1000)
      past.push(TIDIED, YOU) // 压缩了：客户端只给压缩以后的
      await renew($, bench)
      const last = bench.of('history').at(-1)
      expect([names(last.made), last.isShort]).toEqual([isChat ? [] : ['新的.md'], undefined])
    })

  test('重开时从旧记录里补上的，后来压缩过、又换了新版，也都还在', async ($, on) => {
    const past: unknown[] = [YOU, EARLY]
    const bench = machine(on, { note: NOTE }, past)
    on('classic.SessionStart', () => ({}) as any)
    box(on)
    const { say, did, end } = actor($, on)
    await $.session.start(BEGIN)
    await bench.clock.advance(4000)
    await say()
    await did('Write', { file_path: `${DIR}新的.md`, content: 'x' }, { type: 'create' })
    await end()
    await bench.clock.advance(1000)
    past.splice(0, past.length, TIDIED, YOU)
    await renew($, bench)
    const last = bench.of('history').at(-1)
    expect([names(last.made), last.isShort]).toEqual([['早先.md', '新的.md'], undefined])
  })

  for (const many of [240, 241])
    test(`旧记录有 ${many} 条：只送最近 240 条，${many > 240 ? '前面还有，算账不全' : '前面没有了，不算不全'}`, async ($, on) => {
      const { clock, of } = machine(on, { note: NOTE, again: true }, Array.from({ length: many }, (_, n) => ({ role: 'user', text: `第 ${n + 1} 句`, toolUses: [] })))
      box(on)
      await $.session.start(BEGIN)
      await clock.advance(4000)
      const [past] = of('history')
      expect([past.rows.length, past.rows.at(-1).text, past.isShort]).toEqual([240, `第 ${many} 句`, many > 240 ? true : undefined])
    })

  test('别的会话留下的账不要', async ($, on) => {
    const { clock, of } = machine(on, { note: NOTE, again: true }, [{ role: 'user', text: '开工', toolUses: [] }])
    box(on, { value: { files: [{ path: 'C:/work/shop/a.ts', plus: 3, minus: 1 }], made: [{ path: 'C:/work/shop/别人的.md', at: 7 }], sid: 'sid-0' }, version: 3 })
    const { say, end } = actor($, on)
    await $.session.start(BEGIN)
    await clock.advance(4000)
    expect(of('history')[0]).toEqual({ rows: [{ who: 'you', text: '开工' }], made: [] })
    await say()
    await end()
    await clock.advance(1000)
    expect(of('turn.complete')[0]).toMatchObject({ files: [], made: [] })
  })

  test('总结前面先有客户端自己的几行记号：也认得出是压缩过', async ($, on) => {
    const mark = '<artifact-content-authored-by-others/>\nThe summarized conversation included Artifact content written by people other than you.\n'
    const { clock, of } = machine(on, { note: NOTE, again: true }, [{ ...TIDIED, text: mark + TIDIED.text }, { ...YOU, text: `${mark}别的话` }, YOU])
    box(on)
    await $.session.start(BEGIN)
    await clock.advance(4000)
    expect(of('history')[0]).toEqual({ rows: [{ who: 'tidy' }, { who: 'you', text: '开工' }], made: [], isShort: true })
  })

  for (const kind of ['平时', '账还没取回来', '旧记录还没补完'])
    test(`早先递过的又写了一次（${kind}）：挪到最后，几点是真的，递过的记号还在`, async ($, on) => {
      const isSlow = kind === '账还没取回来'
      const { clock, world } = machine(on, { note: NOTE }, isSlow ? [YOU] : [YOU, SENT])
      let go = () => {}
      const wait = new Promise<void>(done => (go = done))
      const held: any = { version: 0 }
      if (isSlow) held.value = { files: [], made: [{ path: 'C:/work/shop/甲.ts', at: 7, isSent: true }, { path: 'C:/work/shop/乙.md', at: 8 }], sid: 'sid-1' }
      on('state.get', async () => (isSlow && (await wait), { value: { ...held } }) as any)
      on('state.set', ($, e: any) => ((held.value = e.value), { value: { isSet: true, version: 4 } }) as any)
      if (kind === '旧记录还没补完') world.stall = wait
      const { did, end } = actor($, on)
      await $.session.start(BEGIN)
      await clock.advance(kind === '平时' ? 4000 : 10)
      await did('Write', { file_path: `${DIR}甲.ts`, content: 'x' }, { type: 'update', structuredPatch: [] })
      await did('SendUserFile', {}, { attachments: [{ path: `${DIR}丙.ts` }] })
      await clock.advance(10)
      go()
      await clock.advance(4000)
      await end()
      await clock.advance(1000)
      expect(names(held.value.made)).toEqual(['乙.md', '甲.ts', '丙.ts'])
      expect(held.value.made.map((row: any) => row.isSent === true)).toEqual([false, true, true])
      expect(held.value.made[1].at).toBeGreaterThan(8)
    })

  test('写过的最多记 200 个，丢最早的', async () => {
    wipe()
    for (let n = 0; n < 201; n++) note(100 + n, 'Write', { file_path: `${DIR}${n}.md`, content: 'x' }, { type: 'create' })
    expect([bill().made.length, names(bill().made)[0]]).toEqual([200, '1.md'])
    wipe()
  })

  for (const isCut of [false, true])
    test(`客户端重开，把旧版写在对话文件里的账又带回来了${isCut ? '，旧记录还翻不到头' : ''}：垫在底下，后来写的照旧记录补`, async ($, on) => {
      const later = { role: 'assistant', text: '好', toolUses: [used('Write', { file_path: `${DIR}早先.md`, content: 'x' }, { type: 'update' }), used('Write', { file_path: `${DIR}后来.md`, content: 'x' }, { type: 'create' })] }
      const { clock, of } = machine(on, { note: NOTE, again: true, gone: ['C:/work/shop/没了.md'] }, [isCut ? TIDIED : YOU, later])
      const was = { files: [{ path: 'C:/work/shop/a.ts', plus: 3, minus: 1 }], made: ['早先.md', '没了.md', '递过.md'].map((name, n) => ({ path: `C:/work/shop/${name}`, at: 7 + n, ...(n === 2 && { isSent: true }) })) }
      const { writes } = box(on, { value: was, version: 3 }) // 0.5.0 以前的，没写是哪个会话的
      const { say, end } = actor($, on)
      await $.session.start(BEGIN)
      await clock.advance(4000)
      const made = [{ path: 'C:/work/shop/递过.md', at: 1, isSent: true }, { path: 'C:/work/shop/早先.md', at: 1 }, { path: 'C:/work/shop/后来.md', at: 1 }]
      const { rows: _, ...told } = of('history')[0]
      expect(told).toEqual({ made, ...(isCut && { isShort: true }) }) // 上回改过的是哪一轮的说不准，不送：窗口自己照旧记录数
      await say()
      await end()
      await clock.advance(1000)
      expect(writes.map(w => w.value)).toEqual([{ files: [], made, sid: 'sid-1', ...(isCut && { isShort: true }) }])
      expect('lasts' in writes[0]).toBe(false)
    })

  for (const [isOld, isOver] of [[false, true], [true, true], [true, false]])
    test(`补账很慢，她先${isOver ? '做完了一轮' : '写了一个'}（${isOld ? '旧版的账带回来了' : '照旧记录补'}）：补好以后，格子里和窗口里都是全的`, async ($, on) => {
      const { clock, of, world } = machine(on, { note: NOTE, again: true }, [YOU, EARLY])
      const { writes } = isOld ? box(on, { value: { files: [], made: [{ path: 'C:/work/shop/旧的.md', at: 7 }] }, version: 3 }) : box(on)
      let go = () => {}
      world.stall = new Promise<void>(done => (go = done)) // 查硬盘很慢
      const { say, did, end } = actor($, on)
      await $.session.start(BEGIN)
      await clock.advance(10)
      await say()
      await did('Write', { file_path: `${DIR}新.md`, content: 'x' }, { type: 'create' })
      if (isOver) await end()
      await clock.advance(10)
      go()
      await clock.advance(4000)
      const all = [...(isOld ? ['旧的.md'] : []), '早先.md', '新.md']
      expect(names(writes.at(-1).value.made)).toEqual(all)
      expect(names(of('ledger').at(-1)?.made ?? [])).toEqual(all)
    })

  test('补账很慢，她先聊完了一轮、没动文件：补好以后，也给窗口再送一遍', async ($, on) => {
    const { clock, of, world } = machine(on, { note: NOTE, again: true }, [YOU, EARLY])
    box(on)
    let go = () => {}
    world.stall = new Promise<void>(done => (go = done))
    const { say, end } = actor($, on)
    await $.session.start(BEGIN)
    await clock.advance(10)
    await say()
    await end()
    await clock.advance(10)
    go()
    await clock.advance(4000)
    expect([of('turn.complete')[0].made, names(of('ledger').at(-1)?.made ?? [])]).toEqual([[], ['早先.md']])
  })

  test('旧版的账带回来了，只打开看看、没说话：不重存，下回还带得回来', async ($, on) => {
    const { clock } = machine(on, { note: NOTE, again: true }, [YOU, EARLY])
    const { writes } = box(on, { value: { files: [], made: [{ path: 'C:/work/shop/旧的.md', at: 7 }] }, version: 3 })
    await $.session.start(BEGIN)
    await clock.advance(8000)
    expect(writes).toEqual([])
  })

  for (const isSlow of [false, true])
    test(`旧版的账${isSlow ? '还在查硬盘' : '垫好了'}，会话就换了：不带到新会话里`, async ($, on) => {
      const { clock, of, world } = machine(on, { note: NOTE })
      on('classic.SessionStart', () => ({}) as any)
      const { held } = box(on, { value: { files: [], made: [{ path: 'C:/work/shop/早先.md', at: 7 }] }, version: 3 })
      let go = () => {}
      if (isSlow) world.stall = new Promise<void>(done => (go = done))
      const { say, end } = actor($, on)
      await $.session.start(BEGIN)
      await clock.advance(isSlow ? 10 : 4000)
      held.value = undefined
      world.sid = 'sid-2'
      await $.classic.SessionStart({ source: 'clear' } as any)
      await clock.advance(10)
      go()
      await clock.advance(4000)
      await say()
      await end()
      await clock.advance(1000)
      expect(of('turn.complete')[0].made).toEqual([])
    })

  test('会话说换就换：上一个会话的账还没弄完，也不混进新的', async ($, on) => {
    const { clock, of, world } = machine(on, { note: NOTE, again: true }, [{ role: 'user', text: '开工', toolUses: [] }])
    on('classic.SessionStart', () => ({}) as any)
    const was = { files: [{ path: 'C:/work/shop/a.ts', plus: 3, minus: 1 }], made: [{ path: 'C:/work/shop/早先.md', at: 7 }], sid: 'sid-1' }
    const { held, writes } = box(on, { value: was, version: 3 })
    const { say, did, end } = actor($, on)
    let go = () => {}
    world.stall = new Promise<void>(done => (go = done)) // 接手的时候查硬盘很慢
    await $.session.start(BEGIN)
    await clock.advance(10)
    await did('Write', { file_path: `${DIR}上一个.md`, content: 'x' }, { type: 'create' })
    world.sid = 'sid-2'
    await $.classic.SessionStart({ source: 'clear' } as any)
    go()
    await clock.advance(4000)
    expect(writes.map(w => w.value.sid)).toEqual(['sid-1'])
    expect(of('history')).toEqual([{ rows: [{ who: 'you', text: '开工' }], made: [] }])
    await say()
    await did('Write', { file_path: `${DIR}新的.md`, content: 'x' }, { type: 'create' })
    await end()
    await clock.advance(1000)
    expect(held.value.sid).toBe('sid-2')
    expect(of('turn.complete').map((d: any) => d.made.map((m: any) => m.path))).toEqual([['C:/work/shop/新的.md']])
  })

  test('取账很慢，还没取回来会话就换了：上一个会话的不混进新的', async ($, on) => {
    const { clock, of, world } = machine(on, { note: NOTE })
    on('classic.SessionStart', () => ({}) as any)
    const was = { files: [], made: [{ path: 'C:/work/shop/早先.md', at: 7 }], sid: 'sid-1', isShort: true }
    let go = () => {}
    const wait = new Promise<void>(done => (go = done))
    on('state.get', async () => (await wait, { value: { value: was, version: 3 } }) as any)
    const writes: any[] = []
    on('state.set', ($, e: any) => (writes.push(e.value), { value: { isSet: true, version: 4 } }) as any)
    const { say, did, end } = actor($, on)
    await $.session.start(BEGIN)
    await clock.advance(10)
    world.sid = 'sid-2'
    await $.classic.SessionStart({ source: 'clear' } as any)
    go()
    await clock.advance(4000)
    await say()
    await did('Write', { file_path: `${DIR}新的.md`, content: 'x' }, { type: 'create' })
    await end()
    await clock.advance(1000)
    expect(names(of('turn.complete')[0].made)).toEqual(['新的.md'])
    expect([names(writes.at(-1).made), writes.at(-1).sid, writes.at(-1).isShort]).toEqual([['新的.md'], 'sid-2', undefined])
  })

  test('备旧记录的工夫会话换了：上一个会话的旧记录不送给窗口', async ($, on) => {
    const past: unknown[] = [YOU, EARLY]
    const { clock, of, world } = machine(on, { note: NOTE, again: true }, past)
    on('classic.SessionStart', () => ({}) as any)
    const { held } = box(on)
    let go = () => {}
    world.stall = new Promise<void>(done => (go = done))
    await $.session.start(BEGIN)
    await clock.advance(10)
    past.splice(0, past.length, { role: 'user', text: '另一个会话', toolUses: [] })
    world.sid = 'sid-2'
    await $.classic.SessionStart({ source: 'resume' } as any)
    await clock.advance(10)
    go()
    await clock.advance(4000)
    expect(of('history')).toEqual([{ rows: [{ who: 'you', text: '另一个会话' }], made: [] }])
    expect(held.value).toBe(undefined)
  })

  test('备旧记录的工夫会话换了，新会话的账还没取回来：上一个会话的不记到新的账上', async ($, on) => {
    const past: unknown[] = [YOU, EARLY]
    const { clock, of, world } = machine(on, { note: NOTE }, past)
    on('classic.SessionStart', () => ({}) as any)
    let [goDisk, goBook] = [() => {}, () => {}]
    world.stall = new Promise<void>(done => (goDisk = done))
    const waits = [undefined, new Promise<void>(done => (goBook = done))] // 第二回取账很慢
    on('state.get', async () => (await waits.shift(), { value: { version: 0 } }) as any)
    on('state.set', () => ({ value: { isSet: true, version: 1 } }) as any)
    const { say, end } = actor($, on)
    await $.session.start(BEGIN)
    await clock.advance(10)
    past.splice(0, past.length)
    world.sid = 'sid-2'
    await $.classic.SessionStart({ source: 'clear' } as any)
    await clock.advance(10)
    goDisk()
    await clock.advance(10)
    goBook()
    await clock.advance(4000)
    await say()
    await end()
    await clock.advance(1000)
    expect(of('turn.complete')[0].made).toEqual([])
  })

  test('只聊了一轮，正慢慢查硬盘，会话就换了：从旧记录里补上的也存得进去', async ($, on) => {
    const { clock, world } = machine(on, { note: NOTE }, [YOU, EARLY])
    on('classic.SessionStart', () => ({}) as any)
    const { writes } = box(on)
    const { say, end } = actor($, on)
    await $.session.start(BEGIN)
    await clock.advance(4000)
    await say()
    let go = () => {}
    world.stall = new Promise<void>(done => (go = done))
    await end()
    world.sid = 'sid-2'
    await $.classic.SessionStart({ source: 'clear' } as any)
    await clock.advance(10)
    go()
    await clock.advance(1000)
    expect(writes.map(w => [w.value.sid, names(w.value.made)])).toEqual([['sid-1', ['早先.md']]])
  })

  test('你又开口，换一轮的那次存还排着队，会话就换了：存的还是上一个会话的', async ($, on) => {
    const { clock, world } = machine(on, { note: NOTE })
    on('classic.SessionStart', () => ({}) as any)
    const { writes } = box(on)
    const { say, did, end } = actor($, on)
    await $.session.start(BEGIN)
    await clock.advance(4000)
    await say()
    await did('Write', { file_path: `${DIR}甲.md`, content: 'x' }, { type: 'create' })
    await clock.advance(10)
    let go = () => {}
    world.stall = new Promise<void>(done => (go = done)) // 一轮做完，正慢慢查硬盘
    await end()
    await say('再来')
    world.sid = 'sid-2'
    await $.classic.SessionStart({ source: 'clear' } as any)
    await clock.advance(10)
    go()
    await clock.advance(1000)
    expect(writes.map(w => [w.value.sid, names(w.value.made)])).toEqual(writes.map(() => ['sid-1', ['甲.md']]))
    expect(writes.length).toBeGreaterThan(1)
  })

  for (const isOver of [false, true])
    test(`换新时账还没取回来，她又写了一个${isOver ? '，还做完了一轮' : ''}：存进去的不缺早先的`, async ($, on) => {
      const { clock } = machine(on, { note: NOTE })
      const held: any = { value: { files: [], made: [{ path: 'C:/work/shop/早先.md', at: 7 }], sid: 'sid-1' }, version: 3 }
      let go = () => {}
      const wait = new Promise<void>(done => (go = done))
      on('state.get', async () => (await wait, { value: { ...held } }) as any)
      on('state.set', ($, e: any) => ((held.value = e.value), { value: { isSet: true, version: 4 } }) as any)
      const { say, did, end } = actor($, on)
      await $.session.start(BEGIN)
      await clock.advance(10)
      await did('Write', { file_path: `${DIR}新的.md`, content: 'x' }, { type: 'create' })
      if (isOver) await end()
      await clock.advance(10)
      go()
      await clock.advance(1000)
      expect(names(held.value.made)).toContain('早先.md')
      await say('接着')
      await end()
      await clock.advance(1000)
      expect(names(held.value.made)).toEqual(['早先.md', '新的.md'])
    })

  test('写过、递过的，文件不在硬盘上了就划掉：换新的时候划一次，每一轮做完划一次', async ($, on) => {
    const [a, b, c] = ['a.md', 'b.png', 'c.md'].map(n => `C:/work/shop/${n}`)
    const { clock, of, world } = machine(on, { note: NOTE, again: true, gone: [a!] }, [{ role: 'user', text: '开工', toolUses: [] }])
    const { held } = box(on, { value: { files: [], made: [{ path: a, at: 1 }, { path: b, at: 2, isSent: true }], sid: 'sid-1' }, version: 3 })
    const { say, did, end } = actor($, on)
    await $.session.start(BEGIN)
    await clock.advance(4000)
    expect(of('history')[0].made).toEqual([{ path: b, at: 2, isSent: true }])
    await did('Write', { file_path: c, content: 'x' }, { type: 'create' })
    world.gone = [a!, c!] // 用别的办法删的，没人告诉小模组
    await end()
    await clock.advance(500)
    expect(held.value.made.map((m: any) => m.path)).toEqual([b])
    expect(of('turn.complete')[0].made.length).toBe(2) // 不等查完硬盘就先送
    expect(of('ledger')).toEqual([{ made: [{ path: b, at: 2, isSent: true }] }]) // 查出少了，再补送一次
    await say()
    await end()
    await clock.advance(1000)
    expect(of('turn.complete')[1].made.map((m: any) => m.path)).toEqual([b])
  })

  test('旧记录里写过、递过，现在已经不在的，单列出来：世界会照旧记录再数一遍', async ($, on) => {
    const [a, b, c] = ['a.md', 'b.png', 'c.md'].map(n => `C:/work/shop/${n}`)
    const use = (tool: string, input: object, result: object) => ({ tool_use_id: tool, tool, input, result, text: '' })
    const { clock, of } = machine(on, { note: NOTE, again: true, gone: [a!, b!] }, [
      { role: 'user', text: '开工', toolUses: [] },
      { role: 'assistant', text: '', toolUses: [use('Write', { file_path: a, content: 'x' }, { type: 'create' }), use('Write', { file_path: c, content: 'x' }, { type: 'create' }), use('SendUserFile', {}, { attachments: [{ path: b }] })] },
    ])
    box(on)
    await $.session.start(BEGIN)
    await clock.advance(4000)
    expect(of('history')[0].lost).toEqual([a, b])
  })

  test('存不进去、取不出来：照样放行，照样送', async ($, on) => {
    const { clock, of } = machine(on, { note: NOTE })
    on('state.get', () => { throw new Error('坏了') })
    on('state.set', () => { throw new Error('坏了') })
    const { say, did, end } = actor($, on)
    await $.session.start(BEGIN)
    await clock.advance(4000)
    await say()
    await did('Edit', { file_path: `${DIR}a.ts` }, { structuredPatch: patch(1, 0) })
    await end()
    await clock.advance(1000)
    expect(of('turn.complete')[0].files.length).toBe(1)
  })
})

describe('钥匙', () => {
  test('两道遮：长得像钥匙的、名字像密码的、客户端自己认得的，送出去的都没有原文', async ($, on) => {
    const { clock, posts, lines } = machine(on, { note: NOTE })
    on('prompt.submit', ($, e) => ({ text: e.text }) as any)
    on('classic.PostToolUse', () => ({}))
    await $.session.start(BEGIN)
    await clock.advance(4000)
    await $.prompt.submit({ text: `用这个 ${SECRET} 和 ${ODD}`, wait: false, origin: { kind: 'composer' } } as any)
    await $.classic.PostToolUse({
      tool_name: 'Bash', tool_input: { command: `curl -H "Authorization: Bearer ${SECRET}"`, api_key: 'plain-old-value' },
      tool_response: { stdout: `${'x '.repeat(3000)}${SECRET}` }, tool_use_id: 'toolu_1',
    })
    await clock.advance(200)
    const all = posts.map(p => p.body).join('')
    expect(all.includes('用这个')).toBe(true)
    for (const bad of [SECRET, SECRET.slice(8, 30), ODD, 'plain-old-value']) expect(all.includes(bad)).toBe(false)
    expect(lines().find(l => l.e === 'tool.done')!.d.result.stdout.length).toBeLessThan(3200)
  })

  test('流过来的字也遮：钥匙拆成几片到，一片都不漏；别的字一个不少', async ($, on) => {
    const { clock, posts, of } = machine(on, { note: NOTE })
    const parts = ['先看 Bear', 'er ', 'zz11yy22xx33', 'ww44vv55，再用 gh', 'p_abcdef', SECRET.slice(10), ' 登录，看 https://exam', 'ple.com/a/b/c 就行 src/a.ts']
    on('turn.step', async function* () {
      for (const text of parts) yield { kind: 'text', index: 0, text } as any
      yield { kind: 'tool', index: 1, id: 'toolu_abcdefghijkl', name: 'Write' } as any
      for (const json of ['{"content":"a\\nsk-ab', 'cdefghijklmnopqrst', 'uv\\nb"}']) yield { kind: 'input', index: 1, json } as any
      return answer as any
    })
    await $.session.start(BEGIN)
    await clock.advance(4000)
    const stream = $.turn.step(STEP as any)
    for (let step = await stream.next(); !step.done; step = await stream.next()) await clock.advance(100)
    await clock.advance(200)
    const text = (at: number) => of('step.piece').filter(d => d.at === at).map(d => d.add).join('')
    expect(of('step.piece').length).toBeGreaterThan(6) // 真是分好几趟送的
    expect(text(0)).toBe('先看 Bearer [遮掉]，再用 gh[遮掉] 登录，看 https://example.com/a/b/c 就行 src/a.ts')
    expect(text(1)).toBe('{"content":"a\\nsk-ab[遮掉]\\nb"}')
    const all = posts.map(p => p.body).join('')
    for (const bad of [SECRET.slice(8, 30), 'zz11yy22', 'sk-abcdef']) expect(all.includes(bad)).toBe(false)
    let n = 0
    for (const d of of('step.piece').filter(d => d.at === 0)) {
      expect(d.from).toBe(n)
      n += d.add.length
    }
  })

  test('流过来的字：很长的令牌、名字是密码的参数、只有客户端认得的，也都不漏', async ($, on) => {
    const { clock, world, posts, of } = machine(on, { note: NOTE })
    const jwt = `eyJ${'aB3dE5gH7jK9'.repeat(130)}`
    const said = `curl -H "Authorization: Bearer ${jwt}" 就行`
    const args = JSON.stringify({ user: 'a', password: 'hunter2-real-pass', note: '后面的' })
    on('turn.step', async function* () {
      for (let n = 0; n < said.length; n += 12) yield { kind: 'text', index: 0, text: said.slice(n, n + 12) } as any
      yield { kind: 'tool', index: 1, id: 'toolu_a', name: 'Login' } as any
      for (let n = 0; n < args.length; n += 9) yield { kind: 'input', index: 1, json: args.slice(n, n + 9) } as any
      yield { kind: 'tool', index: 2, id: 'toolu_b', name: 'Bash' } as any
      yield { kind: 'input', index: 2, json: `{"command":"用 ${ODD} 登录"}` } as any
      return answer as any
    })
    on('classic.UserPromptSubmit', () => ({}))
    await $.session.start(BEGIN)
    await clock.advance(4000)
    await $.classic.UserPromptSubmit({ prompt: 'x', session_title: `标题 ${SECRET}` })
    const stream = $.turn.step(STEP as any)
    for (let step = await stream.next(); !step.done; step = await stream.next()) await clock.advance(70)
    await clock.advance(200)
    world.again = true
    await clock.advance(3000)
    const all = posts.map(p => p.body).join('')
    for (const bad of [jwt.slice(9, 40), jwt.slice(-30), 'hunter2', ODD, SECRET.slice(8, 30)]) expect(all.includes(bad)).toBe(false)
    expect(of('step.piece').filter(d => d.at === 0).map(d => d.add).join('')).toContain('[遮掉]" 就行')
    expect(of('step.close')[0].blocks[1].input).toEqual({ user: 'a', password: '[遮掉]', note: '后面的' })
    expect(of('past').at(-2).title).toBe('标题 [遮掉]')
  })

  test('提问里提到 Token、密码：你的答案不是密码，照样送', async ($, on) => {
    const { clock, of } = machine(on, { note: NOTE })
    on('classic.PostToolUse', () => ({}))
    await $.session.start(BEGIN)
    await clock.advance(4000)
    const long = `${'这道题写得特别长，'.repeat(20)}选哪个？`
    await $.classic.PostToolUse({
      tool_name: 'AskUserQuestion', tool_use_id: 'toolu_q', tool_input: { questions: [] },
      tool_response: { answers: { '头顶要不要显示 Token 数？': '要', [long]: '第二个' } },
    })
    await clock.advance(200)
    expect(of('tool.done')[0].result.answers).toEqual({ '头顶要不要显示 Token 数？': '要', [long]: '第二个' })
  })
})

// ---- 信：在窗口里答题、说话 ----

const option = (label: string) => ({ label, description: '' })
const QUESTIONS = [
  { question: '先做哪一个？', header: '先做', multiSelect: false, options: [option('登录页'), option('首页')] },
  { question: '要带上哪些？', header: '带上', multiSelect: true, options: [option('测试'), option('文档'), option('截图')] },
]
const ASK = { tool: 'AskUserQuestion', tool_use_id: 'toolu_ask0000001', questions: QUESTIONS } as any
const given = async (got: Promise<unknown>) => ((await got) as any).result // 她最后拿到的

// 客户端那张卡：弹出来以后一直等，`pick` 是你在客户端里答了
const card = (on: On) => {
  const it = { shown: 0, isShut: false, pick: (_: unknown) => {}, fail: (_: unknown) => {} }
  on('tool.call', { tool: 'AskUserQuestion' }, ($, e, next) => {
    it.shown += 1
    next.signal.addEventListener('abort', () => (it.isShut = true))
    return new Promise<any>((give, no) => Object.assign(it, { pick: give, fail: no }))
  })
  return it
}

describe('在窗口里答题', () => {
  test('窗口里先答：她拿到的是你选的那几条的原文，客户端的卡收掉', async ($, on) => {
    const { clock, send, of, lines } = machine(on, { note: NOTE })
    const it = card(on)
    await $.session.start(BEGIN)
    await clock.advance(4000)
    const got = $.tool.call(ASK)
    await clock.advance(200)
    expect(it.shown).toBe(1) // 客户端的卡照常弹
    expect(of('ask.open')).toEqual([{ id: ASK.tool_use_id, questions: QUESTIONS }])
    send({ id: 'm1', kind: 'answer', ask: ASK.tool_use_id, picks: [[1], [0, 2]], own: ['', ' 还有说明书 '] })
    await clock.advance(200)
    const answers = { '先做哪一个？': '首页', '要带上哪些？': '测试, 截图, 还有说明书' }
    expect(await given(got)).toEqual({ questions: QUESTIONS, answers })
    expect(it.isShut).toBe(true)
    expect(of('ask.shut')).toEqual([{ id: ASK.tool_use_id, by: 'world', answers }])
    expect(of('mail.end')).toEqual([{ id: 'm1', state: 'in', why: '' }])
    await clock.advance(5000)
    expect(lines().filter(l => l.e === 'tool.stray')).toEqual([])
  })

  test('客户端先答：原样交给她；窗口里晚到的那一下不算', async ($, on) => {
    const { clock, send, of } = machine(on, { note: NOTE })
    const it = card(on)
    await $.session.start(BEGIN)
    await clock.advance(4000)
    const got = $.tool.call(ASK)
    await clock.advance(200)
    const result = { questions: QUESTIONS, answers: { '先做哪一个？': '登录页', '要带上哪些？': '文档' }, annotations: {} }
    it.pick({ result })
    expect(await given(got)).toEqual(result)
    send({ id: 'm2', kind: 'answer', ask: ASK.tool_use_id, picks: [[1], [0]], own: ['', ''] })
    await clock.advance(200)
    expect(of('ask.shut')).toEqual([{ id: ASK.tool_use_id, by: 'client', answers: result.answers }])
    expect(of('mail.end')).toEqual([{ id: 'm2', state: 'late', why: '' }])
  })

  test('送来的看不懂、少答一道：不算，题还开着，接着等', async ($, on) => {
    const { clock, send, of } = machine(on, { note: NOTE })
    const it = card(on)
    await $.session.start(BEGIN)
    await clock.advance(4000)
    const got = $.tool.call(ASK)
    await clock.advance(200)
    send({ id: 'm3', kind: 'answer', ask: ASK.tool_use_id, picks: [[0], []], own: [] })
    send({ id: 'm4', kind: 'answer', ask: ASK.tool_use_id, picks: [[7], ['constructor']] })
    send({ id: 'm5', kind: 'answer', ask: ASK.tool_use_id })
    send({ id: 'm6', kind: '别的' })
    send({ kind: 'answer', ask: ASK.tool_use_id, picks: [[0], [0]] })
    await clock.advance(200)
    expect(of('mail.end').map(d => [d.id, d.state])).toEqual([['m3', 'no'], ['m4', 'no'], ['m5', 'no']])
    expect(of('ask.shut')).toEqual([])
    expect(it.isShut).toBe(false)
    send({ id: 'm7', kind: 'answer', ask: ASK.tool_use_id, picks: [[0], []], own: ['', '都不带'] })
    await clock.advance(200)
    expect((await given(got)).answers).toEqual({ '先做哪一个？': '登录页', '要带上哪些？': '都不带' })
  })

  test('没答就被停下、被拒：客户端给什么就是什么，窗口那边收回这道题', async ($, on) => {
    const { clock, send, of } = machine(on, { note: NOTE })
    const it = card(on)
    await $.session.start(BEGIN)
    await clock.advance(4000)
    const got = $.tool.call(ASK)
    await clock.advance(200)
    it.pick({ deny: '你按了停止' })
    expect((await got).deny ?? (await got).text).toBe('你按了停止')
    await clock.advance(200)
    expect(of('ask.shut')).toEqual([{ id: ASK.tool_use_id }])
    send({ id: 'm8', kind: 'answer', ask: ASK.tool_use_id, picks: [[0], [0]] })
    await clock.advance(200)
    expect(of('mail.end').map(d => d.state)).toEqual(['late'])
  })

  test('小助手问的不管；世界没开、连不上、不吭声，客户端照常答', async ($, on) => {
    const { clock, world, of } = machine(on, { note: NOTE })
    const it = card(on)
    await $.session.start(BEGIN)
    await clock.advance(4000)
    const helper = $.tool.call({ ...ASK, agentId: 'a1' })
    await clock.advance(200)
    it.pick({ result: { questions: QUESTIONS, answers: { 甲: '乙' } } })
    expect((await given(helper)).answers).toEqual({ 甲: '乙' })
    expect(of('ask.open')).toEqual([])
    for (const fail of ['refuse', 'hang', undefined] as const) {
      Object.assign(world, { fail, note: fail === undefined ? undefined : NOTE })
      const got = $.tool.call(ASK)
      await clock.advance(9000)
      it.pick({ result: { questions: QUESTIONS, answers: { 甲: String(fail) } } })
      expect((await given(got)).answers).toEqual({ 甲: String(fail) })
    }
  })

  test('问着的时候才打开世界：这道题也在"现在的样子"里，照样能答', async ($, on) => {
    const { clock, world, send, of } = machine(on)
    card(on)
    await $.session.start(BEGIN)
    const got = $.tool.call(ASK)
    await clock.advance(9000)
    Object.assign(world, { note: NOTE, again: true })
    await clock.advance(5000)
    expect(of('ask.open').map(d => d.id)).toEqual([ASK.tool_use_id])
    send({ id: 'm9', kind: 'answer', ask: ASK.tool_use_id, picks: [[0], [1]] })
    await clock.advance(200)
    expect((await given(got)).answers).toEqual({ '先做哪一个？': '登录页', '要带上哪些？': '文档' })
  })
})

describe('在窗口里说话', () => {
  // 客户端收话的地方。`how` 是它怎么回；`then` 是收下以后它接着做什么
  const desk = (on: On, how: { drop?: string; box?: string; isFull?: boolean; then?: (e: any) => Promise<unknown> } = {}) => {
    const got: any[] = []
    const fills: any[] = []
    on('turn.start', ($, e: any) => ({ turnId: e.turnId }) as any)
    on('turn.step', async function* ($, e) {
      return { ...answer, turnId: e.turnId, toolUses: [] } as any
    })
    on('turn.complete', () => ({ text: '' }) as any)
    on('prompt.submit', async ($, e: any) => {
      got.push(e)
      if (how.drop !== undefined) return { drop: how.drop } as any
      await how.then?.(e)
      return { text: e.text, origin: e.origin } as any
    })
    on('prompt.read', () => ({ value: { text: how.box ?? '', cursor: 0 } }) as any)
    on('prompt.fill', ($, e: any) => (fills.push(e), { isFilled: !how.isFull, text: '', cursor: 0 }) as any)
    return { got, fills }
  }
  const say = (id: string, text: string) => ({ id, kind: 'say', text })

  const MINE = { kind: 'plugin', name: 'claudeoffice', asUser: true }

  test('她闲着：开始新的一轮。记的是小模组转来的，哪封信对得上，赶在她的第一步前面', async ($, on) => {
    const { got, fills } = desk(on, {
      then: async e => (await $.turn.start({ turnId: 't9', text: e.text } as any), await drain($.turn.step({ ...STEP, turnId: 't9' } as any))),
    })
    const { clock, send, of, lines } = machine(on, { note: NOTE, status: 'idle' })
    await $.session.start(BEGIN)
    await clock.advance(4000)
    send(say('m1', ' 帮我看看登录页\n有点慢 '))
    await clock.advance(200)
    expect(got.map(e => [e.text, e.origin])).toEqual([['帮我看看登录页\n有点慢', MINE]])
    expect(of('mail.got')).toEqual([{ id: 'm1', isBusy: false, text: '帮我看看登录页\n有点慢' }])
    expect(of('prompt.submit')).toEqual([{ text: '帮我看看登录页\n有点慢', origin: MINE, mail: 'm1' }])
    expect(lines().map(l => l.e).filter(e => /^(mail|prompt|step)\./.test(e))).toEqual(['mail.got', 'prompt.submit', 'step.open', 'step.close', 'mail.end'])
    expect(of('mail.end')).toEqual([{ id: 'm1', state: 'in', why: '' }])
    expect(fills).toEqual([])
  })

  test('刚开的会话，客户端还说不上忙闲：当她闲着，头一句也能从窗口里说', async ($, on) => {
    const { got } = desk(on)
    const { clock, send, of } = machine(on, { note: NOTE, status: '说不上' })
    await $.session.start(BEGIN)
    await clock.advance(4000)
    send(say('m1', '你好'))
    await clock.advance(200)
    expect(got.map(e => e.text)).toEqual(['你好'])
    expect(of('mail.got').map(d => d.isBusy)).toEqual([false])
    expect(of('mail.end').map(d => d.state)).toEqual(['in'])
  })

  test('她在忙：插进正在做的这一轮；没进去之前只说收到了，不说进去了', async ($, on) => {
    let enter = () => {}
    const { got } = desk(on, { then: () => new Promise<void>(done => (enter = done)) })
    const { clock, send, of } = machine(on, { note: NOTE, status: 'busy' })
    await $.session.start(BEGIN)
    await clock.advance(4000)
    await $.turn.start({ turnId: 't1', text: '开工' } as any)
    send(say('m1', '先别动首页'))
    await clock.advance(3000)
    expect(got.map(e => e.text)).toEqual(['先别动首页'])
    expect(of('mail.got').map(d => d.isBusy)).toEqual([true])
    expect([...of('prompt.submit'), ...of('mail.end')]).toEqual([])
    enter()
    await clock.advance(200)
    expect(of('prompt.submit')).toEqual([{ text: '先别动首页', origin: MINE, duringTurn: 't1', mail: 'm1' }])
    expect(of('mail.end').map(d => d.state)).toEqual(['in'])
  })

  test('她在忙，等到这一轮做完才轮到这句：算新的一轮开的头', async ($, on) => {
    let enter = () => {}
    desk(on, { then: () => new Promise<void>(done => (enter = done)) })
    const { clock, send, of } = machine(on, { note: NOTE, status: 'busy' })
    await $.session.start(BEGIN)
    await clock.advance(4000)
    await $.turn.start({ turnId: 't1', text: '开工' } as any)
    send(say('m1', '下一件'))
    await clock.advance(200)
    await $.turn.complete({ turnId: 't1', reason: 'answer', isAborted: false, answer: '好了' } as any)
    enter()
    await clock.advance(200)
    expect(of('prompt.submit')).toEqual([{ text: '下一件', origin: MINE, mail: 'm1' }])
  })

  test('你按过停止、额度用完：客户端不收，就把字接在输入框里已有的后面', async ($, on) => {
    const { fills } = desk(on, { drop: 'a Stop stands', box: '打到一半' })
    const { clock, send, of } = machine(on, { note: NOTE })
    await $.session.start(BEGIN)
    await clock.advance(4000)
    send(say('m2', '接着做'))
    await clock.advance(200)
    expect(fills.map(e => [e.text, e.mode])).toEqual([['\n接着做', 'append']])
    expect(of('mail.end')).toEqual([{ id: 'm2', state: 'box', why: 'a Stop stands' }])
  })

  test('输入框也放不进去：就说没进去', async ($, on) => {
    desk(on, { drop: '满了', isFull: true })
    const { clock, send, of } = machine(on, { note: NOTE })
    await $.session.start(BEGIN)
    await clock.advance(4000)
    send(say('m3', '接着做'))
    await clock.advance(200)
    expect(of('mail.end')).toEqual([{ id: 'm3', state: 'no', why: '满了' }])
  })

  test('斜杠开头的不替你发，只放进输入框；空的不理', async ($, on) => {
    const { got, fills } = desk(on)
    const { clock, send, of } = machine(on, { note: NOTE })
    await $.session.start(BEGIN)
    await clock.advance(4000)
    for (const [n, text] of ['/clear', '/src/a.ts 看看这个', '看看 /src/a.ts', '   '].entries()) send(say(`c${n}`, text))
    await clock.advance(200)
    expect(got.map(e => e.text)).toEqual(['看看 /src/a.ts'])
    expect(fills.map(e => e.text)).toEqual(['/clear', '/src/a.ts 看看这个'])
    expect(of('mail.end').map(d => [d.id, d.state]).sort()).toEqual([['c0', 'box'], ['c1', 'box'], ['c2', 'in']])
  })

  test('斜杠开头的，你在输入框里已经打了字：不往后接，接上去就不算命令了', async ($, on) => {
    const { fills } = desk(on, { box: '打到一半' })
    const { clock, send, of } = machine(on, { note: NOTE })
    await $.session.start(BEGIN)
    await clock.advance(4000)
    send(say('m5', '/compact'))
    await clock.advance(200)
    expect(fills).toEqual([])
    expect(of('mail.end')).toEqual([{ id: 'm5', state: 'no', why: 'command' }])
  })

  test('别人送的、你自己打的，不会认成窗口来的信', async ($, on) => {
    desk(on)
    const { clock, of } = machine(on, { note: NOTE })
    await $.session.start(BEGIN)
    await clock.advance(4000)
    await $.prompt.submit({ text: '你好', wait: false, origin: { kind: 'composer' } } as any)
    await $.prompt.submit({ text: '你好', wait: false, origin: { kind: 'plugin', name: '别的' } } as any)
    await clock.advance(200)
    expect(of('prompt.submit').map(d => [d.origin.kind, d.mail])).toEqual([['composer', undefined], ['plugin', undefined]])
  })
})

describe('取信', () => {
  test('有窗口在看才去取，带着口令；来了马上到，取完接着挂下一趟', async ($, on) => {
    const { clock, world, trips, send, of } = machine(on, { note: NOTE, open: false })
    await $.session.start(BEGIN)
    await clock.advance(6000)
    expect(trips).toEqual([])
    world.open = true
    await clock.advance(3000)
    expect(trips).toEqual([{ url: 'http://127.0.0.1:53121/mail?s=sid-1', key: 'the-key', body: '' }])
    send({ id: 'm1', kind: 'answer', ask: '没有的题', picks: [] })
    await clock.advance(100)
    expect(of('mail.end').map(d => d.state)).toEqual(['late'])
    expect(trips.length).toBe(2)
  })

  test('对面答不上回话的钥匙：信一个字都不听', async ($, on) => {
    const { clock, world, send, of } = machine(on, { note: NOTE })
    await $.session.start(BEGIN)
    await clock.advance(4000)
    world.reply = '别的程序'
    send({ id: 'm1', kind: 'answer', ask: '没有的题', picks: [] })
    await clock.advance(200)
    expect(of('mail.end')).toEqual([])
  })

  test('旧版的窗口不会送信：问一回就不再问；对面总是空着手回来，也不会一直空转', async ($, on) => {
    const { clock, world, trips } = machine(on, { note: NOTE, mail: 'old' })
    await $.session.start(BEGIN)
    await clock.advance(20000)
    expect(trips.length).toBe(1)
    Object.assign(world, { note: undefined, fail: 'refuse' })
    await clock.advance(5000)
    Object.assign(world, { note: { ...NOTE, key: 'k2' }, fail: undefined, mail: 'empty' })
    await clock.advance(20000)
    expect(trips.length).toBeGreaterThan(5)
    expect(trips.length).toBeLessThan(25)
  })

  test('客户端同时只让连一趟，取信把别的都堵住了：两回以后不再取，画面照常', async ($, on) => {
    const { posts, trips, pass } = machine(on, { note: NOTE, mail: 'single' })
    await $.session.start(BEGIN)
    await pass(90)
    expect(trips.length).toBe(2)
    const before = posts.length
    await pass(30)
    expect(trips.length).toBe(2)
    expect(posts.length - before).toBeGreaterThan(12) // 报平安隔两秒一趟，没再断过
  })
})
