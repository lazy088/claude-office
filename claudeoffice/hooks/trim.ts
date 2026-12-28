// 送出去之前先裁短：屏幕放得下的那一段就够了。图片这类数据只留大小。
// 抄出来的是一份新的，后面改的都是这份，不碰客户端原来的东西。
//
// 钥匙分两道遮。这里是第一道，要在裁短之前做：
// 名字一看就是密码的，连值一起遮；长得像钥匙的，先遮再裁，免得裁剩半把认不出来。
// 第二道在 book.ts，用客户端自带的功能。

export type Json = string | number | boolean | null | Json[] | { [key: string]: Json }

export const TEXT_MAX = 3000
export const LIST_MAX = 60
const DEPTH_MAX = 8
const LOOK_AHEAD = 6000 // 裁的地方往后多看这么多字，一把钥匙跨在上面也看得全

export const COVERED = '[遮掉]'

// 用不上，又大：会话文件的路径，改文件时附带的整份原文
const DROP = new Set(['transcript_path', 'agent_transcript_path', 'session_id', 'originalFile'])

// 命令的输出，要紧的多半在末尾：头尾都留
const ENDS = new Set(['stdout', 'stderr', 'error'])

export const SECRET_NAME =
  /passw|passphrase|secret|token|api[-_]?key|access[-_]?key|private[-_]?key|authorization|cookie|credential/i

const KEY_SHAPES = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /(?:github_pat_|gh[pousr]_|glpat-|xox[abprs]-|AKIA|ASIA|AIza|eyJ)[A-Za-z0-9_\-.]{12,}/g,
  /(?:npm_|hf_|gsk_|xai-)[A-Za-z0-9]{20,}/g,
  // 前面不能是字母：task-notification 里也有 sk-，那不是钥匙。写成 \n 的换行不算字母
  /(?<=^|[^A-Za-z0-9]|\\[nrt])sk-[A-Za-z0-9_\-]{16,}/g,
  /(bearer\s+)[A-Za-z0-9_\-.=+/]{12,}/gi,
]

/** 遮掉 `s` 里的钥匙。给了 `from`，就只要那之后的部分；钥匙跨在 `from` 上，也认得出来。 */
export const cover = (s: string, from = 0): string => {
  const found = KEY_SHAPES.flatMap(shape =>
    [...s.matchAll(shape)].map(m => [m.index + (m[1]?.length ?? 0), m.index + m[0].length] as const),
  ).sort((a, b) => a[0] - b[0])
  let out = ''
  let at = from
  for (const [start, end] of found) {
    if (end <= at) continue
    out += s.slice(at, Math.max(start, at)) + COVERED
    at = end
  }
  return out + s.slice(at)
}

const isBlob = (s: string) =>
  s.startsWith('data:') || (s.length > 400 && /^[A-Za-z0-9+/=_-]+$/.test(s.slice(0, 400)))

// 切口边上那串没断开的字符也去掉：可能是半把钥匙
const HALF_END = /[A-Za-z0-9_\-.=+/~]+$/
const HALF_START = /^[A-Za-z0-9_\-.=+/~]+/

export const cut = (s: string, max = TEXT_MAX): string => {
  if (isBlob(s)) return `[一段数据，共 ${s.length} 字]`
  if (s.length <= max) return cover(s)
  const head = cover(s.slice(0, max + LOOK_AHEAD)).slice(0, max).replace(HALF_END, '')
  const lines = s.replace(/\n$/, '').split('\n').length
  return `${head}…[共 ${s.length} 字${lines > 1 ? `，${lines} 行` : ''}]`
}

export const ends = (s: string, max = TEXT_MAX): string => {
  if (s.length <= max || isBlob(s)) return cut(s, max)
  const tail = cover(s.slice(-(max + LOOK_AHEAD))).slice(-Math.round(max * 0.7)).replace(HALF_START, '')
  return `${cut(s, Math.round(max * 0.3))}\n${tail}`
}

export const trim = (value: unknown, max = TEXT_MAX, name = '', depth = 0, isSecret = false): Json => {
  if (value === null || value === undefined) return null
  if (typeof value === 'string') {
    if (isSecret && value !== '') return COVERED
    return ENDS.has(name) ? ends(value, max) : cut(value, max)
  }
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'boolean') return value
  if (typeof value !== 'object') return String(value).slice(0, 80)
  if (depth >= DEPTH_MAX) return '[太深，没记]'
  if (Array.isArray(value)) {
    return value.slice(0, LIST_MAX).map(item => trim(item, max, name, depth + 1, isSecret))
  }
  const out: { [key: string]: Json } = {}
  // 改得太长的那段，行数要裁；加了几行、减了几行先数好
  const lines = (value as { lines?: unknown }).lines
  if (Array.isArray(lines) && lines.length > LIST_MAX) {
    out.plus = lines.filter(line => String(line).startsWith('+')).length
    out.minus = lines.filter(line => String(line).startsWith('-')).length
  }
  let count = 0
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (item === undefined || DROP.has(key)) continue
    if (++count > LIST_MAX) break
    // 提问的答案，名字就是题目原文：题里提到 Token、密码，答案不是密码；也不裁短，不然和题目对不上
    const isAnswer = name === 'answers'
    out[isAnswer ? cover(key) : cut(key, 120)] = trim(item, max, key, depth + 1, isSecret || (!isAnswer && SECRET_NAME.test(key)))
  }
  return out
}
