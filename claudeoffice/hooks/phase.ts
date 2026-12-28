// 工作流里的每个智能体，属于哪一步。
//
// 接口里没有这一项。可客户端自己给每个智能体存了一张小卡片（agent-编号.meta.json），上面写着。
// 只读那一项，别的不看。说明书里没写这张卡片，哪天它变了、没了，就当没分步，别的照常。

import type { EngineInterface } from 'claude-code'
import { hear } from './book'
import { cut } from './trim'

// 智能体开工以后，卡片要晚零点几秒才写好。没有就过一会儿再看，越隔越久；看完这几回还没有，就算了（毫秒）
const WAITS = [300, 700, 2000, 6000, 20000]

type Card = { runId: string; agentId: string; tries: number }

let later: ((card: Card) => void) | undefined // 过一会儿去看

// 写着什么；undefined 是还没写好
async function read($: EngineInterface, card: Card): Promise<string | undefined> {
  const { transcriptPath } = await $.session.info()
  if (!transcriptPath) return '' // 这个会话不在这台电脑上留记录
  const path = `${transcriptPath.replace(/\.jsonl$/, '')}/subagents/workflows/${card.runId}/agent-${card.agentId}.meta.json`
  if (!(await $.fs.exists(path))) return undefined
  const { workflowPhase } = JSON.parse(await $.fs.read(path))
  return typeof workflowPhase === 'string' ? workflowPhase : ''
}

async function look($: EngineInterface, card: Card): Promise<void> {
  const phase = await read($, card).catch(() => undefined) // 正写到一半的，读出来不成样子，也当没写好
  if (phase === undefined) later?.({ ...card, tries: card.tries + 1 })
  else if (phase !== '') hear('agent.phase', () => ({ agentId: card.agentId, phase: cut(phase, 120) }))
}

/** 开工。定时器要从"会话开始"那里起，才一直走得下去。 */
export function readCards($: EngineInterface): void {
  later = card => {
    const wait = WAITS[card.tries]
    if (wait !== undefined) $.clock.after(wait, () => void look($, card))
  }
}

/** 工作流派出了一个智能体：去看它属于哪一步。 */
export const whichStep = (runId: string, agentId: string): void => {
  if (/^[\w-]+$/.test(runId) && /^[\w-]+$/.test(agentId)) later?.({ runId, agentId, tries: 0 })
}
