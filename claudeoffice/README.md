# Claude Office mod

[中文](README.zh-CN.md)

This mod runs inside Claude Code. It sends what happens in your session, live, to the Claude Office window open on the same computer. What you say and answer in that window, it passes back to Claude. It does nothing else for you. This is an unofficial fan project, not affiliated with Anthropic. Below, "she" means Claude, as you see her in the office.

**What it passes on for you**

- **Answers.** When Claude asks you something, the card shows up in the app as usual, and you can answer in the window too. Whichever comes first counts, and the other side closes by itself.
- **What you say.** If she's idle, it starts a new turn. If she's busy, it goes into the current one, and she reads it after the step she's on.
- **Claude reads it as your own words**, just as if you had typed it in the app. The app's record also notes that it came through the mod. The mod can't press the approval buttons, so permission requests and plans are still yours to click in the app.
- **Two things it won't send for you.** Slash commands, and anything you say after pressing Stop until you've sent something in the app yourself, only go into the app's input box. Go there and press Enter. If they can't be put there, you're told so. A slash command isn't added when the box already has text, because it wouldn't count as a command there.
- **If it didn't get through, it says so.** Every message and answer waits for a reply. Without one, you get your words and your picks back. Nothing is resent on its own.

**What it sends**

- What you say and what Claude says. Her words go out piece by piece as she writes them, so the big screen can keep up.
- Which tool she used, with what input, and what came back. Long texts are shortened. For images, only the size is sent.
- Subagents (the helpers in the office) and background tasks: name, task, state, result, and which phase of a workflow a subagent belongs to. Also to-dos, waiting for approval, stopping (and why), compacting, and usage. When a background task ends, its ID and result go out right away, without waiting for Claude to get to the notice.
- Which tool a helper is using, with the first 300 characters of each input. When it changes a file or waits for your approval, more is sent, up to 3,000 characters each. Of the results, only the ones that changed files. A helper's own writing is not sent, except the start of its final report.
- The session's title, where the project folder is, and the Claude Code version.
- The most recent part of the earlier conversation, from before the mod was installed or Claude Code was restarted: what was said, which tools were used (only the start of each), and the to-dos, so the window can pick up where you are.
- A small ledger: which files changed this turn and by how many lines, and which files she wrote or handed to you in this session. Paths, times and line counts only, no contents. When several commands run at the same time, each of them reports the same change; the ledger matches them by time and counts it once.

**What it doesn't send**

- Environment variables, or images you send. But if a command prints environment variables, they count as its output and are sent. What she is really thinking: Claude doesn't give that out, so we don't have it either. The short lines of thinking you can see in the app are sent.
- Keys and passwords it recognizes: they are masked twice, first by name and shape, then with the app's own check. It can still miss some, such as a short password in ordinary text. If the check fails on a piece of text, that piece isn't sent at all.
- Pictures, video and audio shown in the window, and files you open with Preview, don't go through the mod. The program reads them straight from your disk, and nothing inside them is masked.

**Where it goes, and where messages come from**

It connects only to the Claude Office window open on this computer, and to nothing else. The two keys it needs are in a small file, `live.json`, in the `.claude-office-world` folder in your user folder. They change every time the window opens, and the file is deleted when it closes normally.

It checks the other side's key before sending anything, and every later reply must carry the right key too. If one doesn't, it stops at once and ignores what came back. One small gap remains: if another program grabs the same port within a second or two of the window closing, it could receive the one batch being sent at that moment.

While the window is closed it sends no content. It checks every three seconds whether that small file is there, and keeps the latest part of the conversation in memory (up to 1.5 million characters, never on disk) so the window can pick up where you are. If an old file was left behind, it knocks on that port on this computer every few seconds to half a minute, with only the session ID and the old key, no content.

The window itself uses a different key that isn't in that file, so having the file isn't enough to speak as you. What this can't stop is something that can already run programs and change files on your computer. It wouldn't need to come through here: it could change Claude's own settings directly.

**Company accounts: no promises**

Signed in with a Team or Enterprise account, or on a computer managed by a company, Claude Code by default doesn't let mods you installed yourself receive some of its events (the ones whose names start with `classic.`). Then the window can't show approval requests or compacting. Whether a tool succeeded is filled in from the transcript. Answering and talking don't depend on those events, so according to Claude Code's documentation they should work. An admin can also turn mods off completely, and then nothing connects. We have no company account, so none of this has been tested.

**What it leaves behind**

It writes no files of its own. For files Claude wrote, it only checks whether they still exist, without reading them. Claude Code doesn't tell mods which phase a workflow's subagent belongs to, so for that it reads the small card Claude Code keeps for each one (`agent-<id>.meta.json`, next to the session's record) and takes that one item. The small ledger sits in the place Claude Code gives mods for their state. It stays in memory, and nothing is added to the session's record. It survives compacting the session and updating the mod. Clearing the session empties it. Restarting Claude Code or branching off also starts it over, but first it's filled in from the conversation. That only covers the most recent part, and the window tells you when some may be missing. If you rewind the conversation, files written after that point may stay on the list until they're gone from the disk.

**Does it affect Claude Code?**

- Apart from a question you answer in the window, everything passes through unchanged. It doesn't edit, block or click anything. If it breaks, it goes quiet.
- We measured whether it slows things down: 0.03 ms for each small piece of text she writes, 0.2 ms for a tool result of 260,000 characters, and 1 to 3 ms for each "task finished" notice.
- We also tested with the window closed, unreachable, and hanging without an answer. In all three cases Claude Code behaves exactly as it does without the mod.

**Tests**

Run this in the project folder of the source code (the download doesn't include the tests). It needs the Claude Code command line tool installed.

```powershell
claude plugin test claudeoffice
```
