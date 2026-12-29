# What it leaves on your computer

English · [中文](what-it-leaves.zh-CN.md) · [Back to the README](../README.md)

**In one line:** it creates three folders. Close the window and the program quits. Delete the three folders and it's uninstalled.

## What it creates

| Where | What it is | Size | When |
| --- | --- | --- | --- |
| The folder you extracted | The program itself. It writes nothing here while running | About 40 MB | When you extract it |
| `%USERPROFILE%\.claude-office-world` | The window's own settings and cache, explained below | Under 30 MB at first, growing to 50 or 60 MB with use | The first time you open it |
| `%USERPROFILE%\.claude\skills\claudeoffice` | The mod: a small plugin for Claude | About 90 KB | Only after you click "Install" |

`%USERPROFILE%` is your user folder, for example `C:\Users\YourName`. Paste one of these paths into the address bar of File Explorer and press Enter to get there.

## What's in `.claude-office-world`

The window's own settings and cache, kept in one place so they don't get mixed up with anything else. It isn't a program. Deleting it breaks nothing, and it's rebuilt the next time you open Claude Office. It normally holds two things, and a third while the window is open:

- **`window`** takes up nearly all of the space. The office window is opened with Edge, and this is a separate Edge profile just for it: small settings such as graphics, language and look speed; the last few dozen stutters (when, how long, and what she was doing); the page cache; a browsing history that contains only this window's own address; and the key the window uses to get in, which Edge encrypts and which stops working when the window closes. It has nothing to do with the Edge you use every day. Bookmarks, passwords and history are not shared.
- **`port`** remembers which local port was used last time. Claude Office tries to use the same one again, because your small settings are tied to it.
- **`live.json`** exists only while the window is open, and it's how the mod finds the window. It holds the port and two keys: one the mod uses to get in, and one that lets it check it's really talking to Claude Office. The program makes up new keys every time it starts, so there's nothing for you to remember. The file is deleted when you close the window. If you shut down the computer without closing the window first, or the program crashes, an old one is left behind. Its keys no longer work, and the next start replaces them. The window itself uses a third key that isn't in this file, so having the file isn't enough to speak as you.

Close the window before you delete this folder. All you lose is those small settings.

**Be careful with the folder next to it.** `.claude` belongs to Claude itself. Your settings and conversations are in there.

## Where your conversations go

Claude saves your conversations in its own `.claude` folder and sends them to Anthropic's servers, as always. That's the same with or without Claude Office. What Claude Office adds:

- **The copy Claude Office gets only passes through your computer's memory. Claude Office doesn't write it to disk or send it online. A window crash is the one exception, explained below.** The mod tells the Claude Office window what's going on, and the window shows it. Once both the session and the window are closed, it's gone.
- The mod keeps a **small ledger**: which files changed this turn and by how many lines, and which files she wrote or handed to you in this session, and when. Paths, times and line counts only, no contents. It stays in memory too: **it isn't written to disk, and it adds nothing to Claude's record of the conversation**. So the ledger starts over when you restart Claude, and "Outputs" in the window only gets back the recent ones. To find older ones, scroll up in the Claude app.
- **What you say and answer in the window** is passed on to Claude, just as if you had typed it in the app: it becomes part of the conversation and uses your Claude usage. The program and the mod save no copy to disk. The browser's own spell checker and text prediction are turned off in the boxes you type in, because Edge sends what you type to Microsoft for those.
- **The program reads a few things on your disk.** It never changes them, keeps no copy, and sends nothing online. They are: pictures, video and audio shown in the window; a file you click "Preview" on; and the Claude app's own list of sessions (in `%LOCALAPPDATA%\Claude-Data`, or `%APPDATA%\Claude` in older versions), so the overview can show them all. It checks that list every five seconds while the window is open. From it, only the title, the project folder, the ID and the parent session reach the window. For archived sessions, side chats and sessions over SSH or in WSL, it's just the ID and the parent.
- **The mod looks at two things too**: whether the files Claude wrote still exist (it doesn't read them), and which phase a workflow's subagent belongs to (from a small card Claude keeps, taking only that). Everything it sends and doesn't send is listed on [the mod's own page](../claudeoffice/README.md).
- If you click "Copy", that text goes to the clipboard, like any other copy.
- Once a second, the window hands the program a copy of anything you've typed but not sent yet, so it can be given back if the window crashes or reloads. The program keeps it in memory only, and it's gone when you close the window.
- **A crash is the exception.** If the window crashes, Edge saves a report with the contents of its memory at that moment. It's a bit over 10 MB, it goes in the `window` folder above, and it may include parts of your conversation. The program deletes these reports when it finds them: it looks every time the window opens or closes. Edge also sends the report to Microsoft, encrypted and kept for up to 30 days [according to Microsoft](https://learn.microsoft.com/en-us/legal/microsoft-edge/privacy). Whether it does depends on a Windows setting: Settings > Privacy & security > Diagnostics & feedback > Send optional diagnostic data. In the European Economic Area, the setting is in Edge itself. With it off, the memory isn't sent, though Microsoft may still learn that a crash happened. We've seen this once while trying things out, and fixed what set it off.

## What it connects to

- **Claude Office itself connects to nothing.** Everything it needs is in the zip.
- **The Edge it borrows talks to Microsoft on its own**: it asks about updates, Bing settings, whether a site is safe, and the like while it's open. We turned some of it off: it doesn't download the few hundred MB of extra components it normally would, doesn't sign in with the Microsoft account in Windows, doesn't sync, and doesn't ask whether it can fill in a text box. Some of its background networking is off too. The rest is still on. On a computer without Edge, it uses Chrome, and then it's Google instead.
- Links in the chat open in your usual browser.
- Other computers on your network can't connect. It only listens on this computer.

## What it doesn't do

- The program itself doesn't touch the registry, start with Windows, install services, create scheduled tasks, add firewall rules or ask for administrator rights. (The browser it borrows writes a few checksums in its own section of the registry, as it always does. For Edge, that's `HKCU\Software\Microsoft\Edge`. They contain nothing you said, and they stay after you delete the folders.)
- It doesn't change Claude's settings, or the Edge you use every day.
- Apart from what you say and answer in the window, it adds nothing to your conversations, and it never spends your Claude usage on its own.
- It never approves anything for you. Approval requests and plans are yours to click in the Claude app.

## After you close it

The program and the window both quit within a second, and nothing keeps running in the background. Only the mod stays with the sessions you have open in Claude: every three seconds it checks whether `live.json` is there, and it holds the latest part of the conversation in your computer's memory, so you can open the office at any time and pick up where things are. That part isn't written to disk, and it has nothing to do with Claude's own memory feature. When the session closes, the mod stops too.

## Removing it

1. Close the Claude Office window, then quit Claude completely. Closing its window may not be enough: look for its icon near the clock, right-click it and quit.
2. Delete the three folders above, and the zip you downloaded. If Windows says a folder is in use, Claude is still running.
3. Open Claude again, and the mod is gone.

A few things stay behind. None of them runs or contains what you said, and you can leave them alone:

- **A line in Claude's own `.claude.json`.** It may still say that a plugin called claudeoffice was used, how many times and when last.
- **The graphics driver's cache.** The driver saves the shaders it has compiled so the next start is faster. They're stored together with the ones from your everyday Edge, and the driver looks after them. On an NVIDIA card, each start added roughly 0.1 to 1 MB.
- **Windows' own records.** Windows remembers that you ran the program and where it was.

## Worth knowing

- **If OneDrive backs up your desktop**, extracting the zip there uploads the whole folder too. To avoid that, extract it to "Downloads" or another drive.
- **Each Windows user** has their own copy, to be deleted separately.
- If you moved Claude's settings folder (with `CLAUDE_CONFIG_DIR`), the mod is in the `skills` folder in there.

## What was checked and what wasn't

The author checked this page against the code and tested what could be tested, all on one Windows 11 computer. Nobody else has audited it. Not tried: Windows 10, a computer that has Chrome but no Edge, company accounts, and an actual power cut.
