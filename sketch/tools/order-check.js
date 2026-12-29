// 图、题、命令这些的先后，有两条路：当场看着她做的，和重开以后从旧记录补回来的。两条路排出来要一样。
// 改过 client.js 的 seat、blocks，或者 translate.js 里的 lot、ord，就跑一遍：在开着的页面里把这一段整个执行，每行开头都是"同"才算过。
// 每一步写成一串代号加名字：b 命令、f 发文件、q 问你、t 和 k 待办、a 小助手、w 工作流、e 改文件、r 读文件；后面跟 ! 的是没成的。旁边那串数字是做完的先后。
(async () => {
  const { translator } = await import('cw/translate.js'), C = await import('cw/client.js'), out = [];
  const res = { SendUserFile: c => ({ attachments: [{ path: `C:/w/${c.n}.png`, size: 10 }] }), Bash: () => ({ stdout: 'a' }), AskUserQuestion: c => ({ answers: { [c.n]: '行' } }), TodoWrite: () => ({}), TaskCreate: () => ({}), Agent: c => ({ agentId: 'ag' + c.n }), Workflow: c => ({ taskId: 'w' + c.n, workflowName: c.n }), Edit: () => ({ structuredPatch: [] }) };
  const inp = { SendUserFile: c => ({ files: [`C:/w/${c.n}.png`], caption: c.n }), Bash: c => ({ command: c.n, description: c.n }), AskUserQuestion: c => ({ questions: [{ question: c.n, header: c.n, options: [] }] }), TodoWrite: () => ({ todos: [] }), TaskCreate: () => ({ subject: 'x' }), Agent: c => ({ name: c.n, description: c.n, prompt: 'p' }), Workflow: c => ({ name: c.n, script: '' }), Edit: c => ({ file_path: 'C:/w/' + c.n, old_string: 'a', new_string: 'b' }), Read: c => ({ file_path: 'C:/w/' + c.n }) };
  const T = { b: 'Bash', f: 'SendUserFile', q: 'AskUserQuestion', t: 'TodoWrite', k: 'TaskCreate', a: 'Agent', w: 'Workflow', e: 'Edit', r: 'Read' };
  const step = (s, done, text) => ({ calls: s.split(' ').filter(Boolean).map((x, i) => ({ t: T[x[0]], n: x.replace('!', ''), bad: x.endsWith('!'), i })), done, text });
  const sc = {
    '1 文件在最前': [step('f1 b1 q1', [0, 1, 2])], '1b 前面有别的步': [step('b0'), step('f1 b1 q1', [0, 1, 2])], '2 中间': [step('b1 f1 q1', [1, 0, 2])], '3 最后': [step('b1 q1 f1', [0, 2, 1])],
    '4 一批两次发文件': [step('b1 f1 b2 f2 q1', [1, 3, 0, 2, 4])], '4b 只有两次发文件': [step('b0'), step('f1 f2', [1, 0])], '4c 头一样是文件再穿插': [step('f1 b1 f2 q1', [0, 2, 1, 3])],
    '5 文件失败': [step('b1 f1! q1', [1, 0, 2])], '5b 命令失败': [step('b1! f1 q1', [1, 0, 2])], '5c 题失败(跳过)': [step('b1 f1 q1!', [1, 0, 2])],
    '6 待办混': [step('t1 f1 b1', [0, 1, 2])], '6b': [step('b1 t1 f1 k1 q1', [1, 2, 3, 0, 4])], '7 小助手': [step('a1 f1 a2 b1', [1, 3, 0, 2])], '7b 助手后': [step('b1 f1 a1', [1, 2, 0])], '8 工作流': [step('b1 f1 w1', [1, 2, 0])], '8b': [step('w1 f1 b1', [1, 0, 2])],
    '9 穿插倒序': [step('b1 b2 f1 b3 q1', [2, 3, 1, 0, 4])], '10 连着两步': [step('b1 f1 q1', [1, 0, 2]), step('f2 b2'), step('b3 f3 b4', [1, 2, 0])], '11 步里有话': [step('b1 f1 q1', [1, 0, 2], '说句话'), step('b2 f2', [1, 0], '再说')], '12 不是一批': [step('b1'), step('f1'), step('q1')], '13 读图同批': [step('r1 f1 e1', [1, 0, 2])],
    '14 两道题': [step('b1 q1 f1 q2', [2, 0, 1, 3])], '15 两道题相连': [step('q1 f1 q2', [1, 0, 2])] };
  const name = { SendUserFile: '图', AskUserQuestion: '题' };
  const show = rows => C.blocks(rows).map(b => b.l ? '[' + b.l.map(r => `${r.kind}:${r.text.replace(/.*\//, '')}${r.end ? '×' : ''}`).join(' ') + ']' : b.r.kind === 'send' ? `图${b.r.cap}${b.r.end ? '×' : ''}` : b.r.kind === 'ask' ? `题${b.r.text}` : b.r.who === 'do' ? `${b.r.kind}:${b.r.text}` : b.r.who + ':' + b.r.text).join(' → ');
  let id = 0;
  const past = (steps, lots = true) => { const rows = [{ who: 'you', text: 'hi' }]; steps.forEach((s, k) => { if (s.text) rows.push({ who: 'claude', text: s.text }); for (const c of s.calls) if (c.t !== 'TodoWrite') rows.push({ who: 'do', tool: c.t, input: inp[c.t](c), ...(c.bad ? { error: 'no' } : { result: (res[c.t] ?? (() => ({})))(c) }), ...(lots && s.calls.length > 1 && { lot: k + 2 }) }); }); return show(translator(() => {}, { root: 'C:/w' }).past(rows, {}).map((r, i) => ({ n: i + 1, ...(r.it ? { who: 'do', ...C.rowOf(r.it) } : r) }))); };
  const live = steps => { const log = [], tools = new Map(); let n = 0, ask = null; const note = (who, text, o) => { const r = { n: ++n, who, text: String(text ?? ''), ...o }; log.push(r); return r; };
    const tr = translator(e => { if (e.t === 'task') note('you', e.text); if (e.t === 'say') note('claude', e.text); if (e.t === 'tool') { if (e.at === 'start') tools.set(e.id, { ...e }); else { const t = tools.get(e.id); if (!t) return; Object.assign(t, e, { kind: t.kind, name: e.name ?? t.name }); if (e.at === 'end') { tools.delete(e.id); if (t.kind !== 'agent' && !(t.silent && t.ok !== false)) { const r = C.rowOf(t); note('do', r.text, r); } } } }
      if (e.t === 'agent' && e.state === 'spawn' && !e.flow) note('do', e.name, { kind: 'agent', id: e.id, lot: e.lot, ord: e.ord, state: 'run' }); if (e.t === 'work' && e.state === 'start') note('do', e.name, { kind: 'flow', id: e.id, lot: e.lot, ord: e.ord, state: 'run' });
      if (e.t === 'ask') ask = e; if (e.t === 'askEnd' && ask) { const a = ask; ask = null; note('do', a.questions[0].question, { kind: 'ask', lot: a.lot, ord: a.ord, list: [] }); } }, { root: 'C:/w' });
    let t = 1e6; const go = (e, d) => tr.take({ t: t += 100, e, d }); go('prompt.submit', { text: 'hi', origin: { kind: 'composer' } });
    for (const s of steps) { const ids = s.calls.map(() => 'toolu_' + ++id); go('step.open', {}); if (s.text) go('step.piece', { at: 0, so: s.text }); s.calls.forEach((c, i) => go('step.tool', { id: ids[i], name: c.t, at: i + 1 }));
      go('step.close', { stopReason: 'tool_use', blocks: [...(s.text ? [{ kind: 'text', at: 0, text: s.text }] : []), ...s.calls.map((c, i) => ({ kind: 'tool', at: i + 1, id: ids[i], name: c.t, input: inp[c.t](c) }))] });
      s.calls.forEach((c, i) => c.t === 'AskUserQuestion' && go('ask.open', { id: ids[i], questions: inp[c.t](c).questions }));
      for (const i of s.done ?? s.calls.map((_, i) => i)) { const c = s.calls[i]; if (c.t === 'Agent') { go('agent.spawn', { toolUseId: ids[i], name: c.n }); go('agent.spawned', { toolUseId: ids[i], agentId: 'ag' + c.n }); } if (c.t === 'AskUserQuestion') go('ask.shut', { id: ids[i], answers: c.bad ? {} : { [c.n]: '行' }, by: c.bad ? undefined : 'client' }); go(c.bad ? 'tool.failed' : 'tool.done', { id: ids[i], tool: c.t, input: inp[c.t](c), ...(c.bad ? { error: 'no' } : { result: (res[c.t] ?? (() => ({})))(c) }) }); } }
    return show(log); };
  for (const [k, s] of Object.entries(sc)) { let p, l; try { p = past(s); } catch (e) { p = 'ERR ' + e; } try { l = live(s); } catch (e) { l = 'ERR ' + e.stack; } out.push(`${p === l ? '同' : '不同'} ${k}\n   旧 ${p}${p === l ? '' : `\n   当场 ${l}`}`); }
  return out.join('\n');
})()
