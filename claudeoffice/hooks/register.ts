// Claude Office 的小模组：把这个会话里正在发生的事，送给同一台电脑上开着的世界；
// 你在窗口里答的题、说的话，转给客户端。
//
// 除了这两样，都只是旁听：原来的东西一律原样放行，不改、不拦，批准和计划也不替你点。
// 只连本机那个窗口，别处一概不连；窗口没开就什么都不送。
// 不画界面。自己出了错就闭嘴，不影响客户端。

import type { EngineInterface, Register } from 'claude-code'
import { bare, check, dropped, flow, hear, leave, movedOn, start, titled, toolCalled, toolSettled, watchAgents } from './book'
import { bill, note, said, save, stepped, store } from './ledger'
import { ask, collectMail, turnBegan, turnEnded } from './mail'
import { readCards, whichStep } from './phase'
import { openStep } from './step'
import { cut, trim } from './trim'

// 客户端里摆在你那边的消息：你打的，和客户端替你发的
const YOURS = new Set(['composer', 'bridge', 'auto-continuation', 'plugin'])

// 一轮完了：账存下来。存的时候发现有文件已经不在硬盘上了，就再补送一次单子
async function settle($: EngineInterface): Promise<void> {
  const isSwept = await store($).catch(() => false)
  if (isSwept) hear('ledger', () => ({ made: bill().made }))
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const out = await next(e)
    start($)
    collectMail($)
    readCards($)
    return out
  })

  // 开头、清空重来：会话号换了就从头记；客户端肯给标题就用
  on('classic.SessionStart', ($, e, next) => {
    void check($, true).then(() => titled(e.session_title))
    return next(e)
  })

  on('session.end', async ($, e, next) => {
    const out = next(e)
    await leave($)
    return await out
  })

  // ---- 你说的话 ----

  on('prompt.submit', ($, e, next) => {
    void check($)
    if (e.origin?.kind === 'plugin' && e.origin.name === $.plugin.name) return next(e) // 从窗口来的那句，mail.ts 自己记
    // 忙着的时候收到的，只有你说的算数；闲着的时候，后台报信的不算
    if (e.turnId === undefined ? e.origin?.kind !== 'task-notification' : YOURS.has(e.origin?.kind) && !e.isMeta) said()
    hear('prompt.submit', () =>
      trim({ text: bare(e.text), origin: e.origin, isMeta: e.isMeta, duringTurn: e.turnId }, 6000),
    )
    return next(e)
  })

  on('classic.UserPromptSubmit', ($, e, next) => {
    titled(e.session_title)
    return next(e)
  })

  // ---- 她问你：客户端的卡照常弹，窗口里也能答，谁先答算谁的。小助手问的不管 ----

  on('tool.call', { tool: 'AskUserQuestion' }, ($, e, next) =>
    e.agentId === undefined && e.tool_use_id !== undefined ? ask(e.tool_use_id, e.questions, next(e)) : next(e),
  )

  // ---- 一轮、一步 ----

  on('turn.start', ($, e, next) => {
    if (e.agentId === undefined) turnBegan(e.turnId, e.text)
    return next(e)
  })

  on('turn.step', async function* ($, e, next) {
    const isMain = e.agentId === undefined
    if (isMain) turnBegan(e.turnId) // 半路才装上的，没听见这一轮开头
    if (isMain) void stepped($).catch(() => undefined)
    if (isMain) movedOn($)
    const step = openStep(e, { hear, flow, drop: dropped })
    const stream = next(e)
    try {
      for await (const piece of stream) {
        yield piece // 先交上去，再记
        step.piece(piece)
        if (isMain && piece.kind === 'tool') toolCalled(piece.id, piece.name)
      }
      const out = await stream.result
      step.close(out)
      return out
    } finally {
      step.close() // 正常收过尾就什么都不做；被打断才在这里补记
    }
  })

  on('turn.complete', ($, e, next) => {
    if (e.agentId !== undefined) {
      hear('turn.complete', () => trim({ agentId: e.agentId, reason: e.reason, isAborted: e.isAborted, answer: e.answer }, 800))
      return next(e)
    }
    turnEnded()
    movedOn($)
    hear('turn.complete', () => ({
      ...(trim({ reason: e.reason, isAborted: e.isAborted, answer: e.answer }, 20000) as object),
      ...bill(),
    }))
    void settle($)
    return next(e)
  })

  on('session.state', ($, e, next) => {
    hear('session.state', () => trim({ status: e.status, waitingFor: e.waitingFor }))
    return next(e)
  })

  on('session.measure', ($, e, next) => {
    hear('session.measure', () => trim({ context: e.context, rateLimits: e.rateLimits }))
    return next(e)
  })

  // ---- 小助手 ----

  on('agent.spawn', async ($, e, next) => {
    watchAgents()
    hear('agent.spawn', () =>
      trim({
        toolUseId: e.tool_use_id,
        description: e.description,
        prompt: cut(e.prompt, 300),
        type: e.subagentType,
        name: e.name,
        workflow: e.workflow,
      }),
    )
    const out = await next(e)
    hear('agent.spawned', () =>
      trim({ toolUseId: e.tool_use_id, agentIndex: e.workflow?.agentIndex, agentId: out.agentId }),
    )
    if (e.workflow !== undefined && out.agentId !== undefined) whichStep(e.workflow.runId, out.agentId)
    return out
  })

  on('agent.report', ($, e, next) => {
    hear('agent.report', () => trim({ agentId: e.agentId, status: e.status, text: cut(e.text, 800) }))
    return next(e)
  })

  // ---- 工具干完、没干成、等批准。小助手的不送：它们在用什么，上面那一步里已经有了。只有动了文件的送：那也算这一轮改的 ----

  on('classic.PostToolUse', ($, e, next) => {
    const at = Date.now() // 账上写的几点，和送出去的这一笔是同一个
    note(at, e.tool_name, e.tool_input, e.tool_response, e.agent_id, e.duration_ms)
    void save($).catch(() => undefined)
    if (e.agent_id !== undefined) {
      if (/^(Write|Edit|MultiEdit|NotebookEdit)$/.test(e.tool_name) || (e.tool_response as any)?.bashEditDiff !== undefined)
        hear(
          'tool.done',
          () => trim({ agentId: e.agent_id, id: e.tool_use_id, tool: e.tool_name, input: e.tool_input, result: e.tool_response }, 2000),
          at,
        )
      return next(e)
    }
    toolSettled(e.tool_use_id)
    hear('tool.done', () => trim({ id: e.tool_use_id, tool: e.tool_name, input: e.tool_input, result: e.tool_response }), at)
    return next(e)
  })

  on('classic.PostToolUseFailure', ($, e, next) => {
    if (e.agent_id !== undefined) return next(e)
    toolSettled(e.tool_use_id)
    hear('tool.failed', () =>
      trim({ id: e.tool_use_id, tool: e.tool_name, input: e.tool_input, error: e.error }),
    )
    return next(e)
  })

  on('classic.PermissionRequest', ($, e, next) => {
    hear('permission.ask', () => trim({ agentId: e.agent_id, tool: e.tool_name, input: e.tool_input }))
    return next(e)
  })

  // ---- 停下来、压缩 ----

  on('classic.Stop', ($, e, next) => {
    hear('stop', () => trim({ background: e.background_tasks }, 200))
    return next(e)
  })

  // 出错停的，这里说得出为什么：额度用完了、那边太忙、登录失效了……"这一轮完了"那一声只说出错
  on('classic.StopFailure', ($, e, next) => {
    if (e.agent_id === undefined) hear('stop.failure', () => ({ error: e.error }))
    return next(e)
  })

  // 后台任务一完，客户端当场往排队的条子上记一笔；她忙着的时候，条子要排几秒到几分钟才轮到她。只听编号和结果，条子原样放行
  on('session.append', { door: 'queue' }, ($, e, next) => {
    const block = e.message.content[0]
    const text = block?.type === 'text' ? block.text : ''
    if (/^\s*<task-notification>/.test(text) && text.includes('<status>'))
      hear('job.end', () => ({ text: cut(text.split('<summary>')[0]!, 1000) }))
    return next(e)
  })

  on('classic.SubagentStop', ($, e, next) => {
    hear('subagent.stop', () => trim({ background: e.background_tasks }, 200))
    return next(e)
  })

  on('classic.Interrupt', ($, e, next) => {
    turnEnded()
    hear('interrupt', () => ({ ...(trim({ reason: e.reason }) as object), ...bill() }))
    void settle($)
    return next(e)
  })

  on('classic.PreCompact', ($, e, next) => {
    if (e.agent_id === undefined) hear('compact.start', () => ({ trigger: e.trigger }))
    return next(e)
  })

  on('classic.PostCompact', ($, e, next) => {
    if (e.agent_id === undefined) hear('compact.end', () => ({ trigger: e.trigger }))
    return next(e)
  })
}
