// 信：你在窗口里答的题、说的话，转给客户端。
//
// 答题：客户端那张卡照常弹，两边一起等，谁先答算谁的。
// 说话：她闲着，就开始新的一轮；她在忙，就插进去，她做完手上这步才看到。
// 在她看来，这些话就是你说的；客户端的记录里另外写着是小模组转来的。批准和计划不管：那要你在客户端里点。
//
// 每封信都有回音：进去了、没进去、放进输入框了。窗口没等到回音，就不会说"送到了"。

import type { EngineInterface } from 'claude-code'
import { delivered, door, hear, toolSettled } from './book'
import { said } from './ledger'
import { cut, trim } from './trim'

type Question = { question: string; options?: readonly { label: string }[] }
type Answers = { [question: string]: string }

// in 进去了；late 那道题已经有答案、或者收回了；box 没进去，字放进了客户端的输入框；no 没进去
const done = (id: string, state: 'in' | 'late' | 'box' | 'no', why = '') =>
  hear('mail.end', () => ({ id, state, why: cut(why, 300) }))

// ---- 答题 ----

const waiting = new Map<string, { questions: readonly Question[]; give: (answers: Answers) => void }>()

/** 她问你问题。`own` 是客户端那张卡等来的结果：那边先答了就用那边的，窗口里先答了就用窗口里的。 */
export async function ask<Own>(id: string, questions: readonly Question[], own: Promise<Own>) {
  const theirs = new Promise<Answers>(give => waiting.set(id, { questions, give }))
  hear('ask.open', () => trim({ id, questions }))
  let end: { by?: string; answers?: unknown; response?: unknown } = {}
  try {
    const first = await Promise.race([own.then(out => ({ out })), theirs.then(answers => ({ answers }))])
    if ('out' in first) {
      const { answers, response } = (first.out as any)?.result ?? {}
      if (answers !== undefined) end = { by: 'client', answers, response }
      return first.out
    }
    toolSettled(id)
    end = { by: 'world', answers: first.answers }
    return { result: { questions, answers: first.answers } }
  } finally {
    waiting.delete(id)
    hear('ask.shut', () => trim({ id, ...end }))
  }
}

// 送来的是选了第几个：题目和选项送过去时可能遮过、裁过，字对不上。写法照客户端：选了几个就用逗号连，自己写的排最后
function answer(id: string, letter: any): void {
  const it = waiting.get(letter.ask)
  if (it === undefined) return done(id, 'late')
  const answers: Answers = {}
  for (const [n, q] of it.questions.entries()) {
    const picks: unknown[] = Array.isArray(letter.picks?.[n]) ? letter.picks[n] : []
    const words = [...picks.map(k => q.options?.[k as number]?.label), String(letter.own?.[n] ?? '').trim()]
    const text = words.filter(Boolean).join(', ')
    if (text === '') return done(id, 'no')
    answers[q.question] = text
  }
  it.give(answers)
  done(id, 'in')
}

// ---- 说话 ----

type Going = { id: string; text: string; isIn?: boolean }
const going: Going[] = [] // 正往客户端里送的
let turn: string | undefined // 她正在做的这一轮

// 进去了。自己送的话，客户端不会再来告诉我们一遍，所以在这里记。duringTurn 有值，是插进了正在做的那一轮
function enter(one: Going, duringTurn?: string): void {
  if (one.isIn) return
  one.isIn = true
  said()
  const origin = { kind: 'plugin', name: 'claudeoffice', asUser: true }
  hear('prompt.submit', () => trim({ text: one.text, origin, duringTurn, mail: one.id }, 6000))
}

/** 新的一轮开始了。是窗口里那句开的头，就赶在她的第一步前面记上。 */
export function turnBegan(id: string, text = ''): void {
  turn = id
  const one = going.find(it => it.text === text)
  if (one !== undefined) enter(one)
}

export const turnEnded = () => {
  turn = undefined
}

async function say($: EngineInterface, id: string, text: string): Promise<void> {
  const was = turn
  hear('mail.got', () => ({ id, isBusy: was !== undefined, text: cut(text, 6000) }))
  const status = (await $.session.info().catch(() => undefined))?.state?.status
  const isBusy = status === undefined ? was !== undefined : status !== 'idle' // 刚开的会话，客户端可能还说不上来
  const one: Going = { id, text }
  let why = 'command'
  going.push(one)
  try {
    // 斜杠开头的会当成命令：有的会清空对话，有的会换权限。客户端不收小模组送的，要你本人来
    if (!text.startsWith('/')) {
      // wait: false 是不等她闲下来。真闲着的时候不用写，写了反而说不准什么时候开始
      const out = await $.prompt.submit({ text, asUser: true, ...(isBusy && { wait: false }) })
      if (out.drop === undefined) {
        enter(one, turn === was ? was : undefined)
        return done(id, 'in')
      }
      why = out.drop
    }
  } catch (error) {
    why = String(error)
  } finally {
    going.splice(going.indexOf(one), 1)
  }
  if (one.isIn) return done(id, 'in')
  // 没进去。多半是你刚按过停止：那以后客户端只等你本人开口。字替你放进输入框，过去按一下回车就行。
  // 斜杠开头的，排在最前面才算命令：你在框里已经打了字，就不往后接了
  const had = await $.prompt.read().catch(() => undefined)
  if (why === 'command' && had?.text.trim()) return done(id, 'no', why)
  const box = await $.prompt.fill({ text: had?.text ? `\n${text}` : text, mode: 'append' }).catch(() => undefined)
  done(id, box?.isFilled ? 'box' : 'no', why)
}

// ---- 取信：有窗口开着，就一直挂着一趟去取。没信的时候对面先不回，来了马上回；取到当场就办，不存 ----

const HOLD_MS = 40000 // 一趟最多挂这么久。没信的话，对面二十秒左右也会先回一声
const REST_MS = 1000 // 断了、空着手一下就回来了：歇这么久再去，别空转
const STUCK = 5 // 秒

let asked: object | undefined // 正挂着的那趟，是跟哪个窗口要的
let deaf: object | undefined // 旧版的窗口，不会送信
let seen = 0
let quiet = 0 // 取信挂着的时候，连着几秒什么都没送成
let stuck = 0 // 这样连着几趟了

// 每秒看一眼。报平安的本来隔两秒就有一趟，取信一挂上它就断了：客户端多半同时只让连一趟，被取信占住了。
// 说明书没写会不会这样。真这样，连着两趟就再也不取：说不了话事小，画面不能停
function watch(): void {
  const all = delivered()
  quiet = asked !== undefined && all === seen ? quiet + 1 : 0
  seen = all
}

// 看不懂的信不理
function take($: EngineInterface, letter: any): void {
  if (typeof letter?.id !== 'string') return
  if (letter.kind === 'answer') answer(letter.id, letter)
  else if (letter.kind === 'say' && String(letter.text ?? '').trim() !== '') void say($, letter.id, String(letter.text).trim())
}

async function collect($: EngineInterface): Promise<void> {
  const from = door()
  if (from === undefined || from === asked || from === deaf || stuck > 1) return
  asked = from
  try {
    for (let isWorth = true; isWorth && door() === from; ) {
      const began = Date.now()
      const { ok, status, text } = await $.http
        .fetch(from.url.replace('/rows?', '/mail?'), {
          method: 'POST',
          headers: { 'x-key': from.key },
          body: '',
          timeoutMs: HOLD_MS,
          redirect: 'manual',
        })
        .finally(() => (stuck = quiet > STUCK ? stuck + 1 : 0))
      if (status === 404) deaf = from
      const [first = '', ...letters] = text.split('\n').filter(line => line !== '')
      if (!ok || JSON.parse(first).k !== from.reply) return
      if (door() === from) for (const letter of letters) take($, JSON.parse(letter))
      isWorth = (letters.length > 0 || Date.now() - began > REST_MS) && stuck < 2
    }
  } catch {
    // 断了，歇一下再来
  } finally {
    if (asked === from) asked = undefined
  }
}

let isOn = false

/** 开工。 */
export function collectMail($: EngineInterface): void {
  if (isOn) return
  isOn = true
  $.clock.every(REST_MS, () => {
    watch()
    void collect($)
  })
}
