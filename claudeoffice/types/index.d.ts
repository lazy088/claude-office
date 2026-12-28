// 小账长什么样。只有路径、几点、加减几行，没有内容。放在客户端给小模组留的格子里，只在内存里，不进对话文件。

/** 这一轮改过的一个文件。 */
export type Change = {
  path: string
  plus: number
  minus: number
  isNew?: boolean // 这一轮头一回碰它，就是新建
  isGone?: boolean // 最后一回碰它，是删掉
  isCommand?: boolean // 从头到尾只有命令动过它
}

/** 她写成的、递给你的一个文件。 */
export type Made = {
  path: string
  at: number // 最近一次是几点
  isSent?: boolean // 递给你过
}

export type Ledger = { files: Change[]; made: Made[] }

/** 格子里放的：账，和它是哪个会话的。isShort：不全，从头记的时候，旧记录翻不到头。 */
export type Kept = Ledger & { sid?: string; isShort?: boolean }

declare module 'claude-code' {
  interface PluginState {
    claudeoffice: { ledger: Kept }
  }
}
