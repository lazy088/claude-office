# Claude Office

English · [中文](README.zh-CN.md)

**Walk into a little 3D office and watch an anime-style Claude act out, live, what Claude Code is doing on your computer.**

[![Clips from the trailer: open Claude, type a task, and fly into the office, where she writes code, calls in helpers, asks you a question, and dozes off when the limit runs out](docs/img/trailer.webp)](https://x.com/Liziyue0808/status/2137608247603593341)

▶ Full trailer, 1:13: [X](https://x.com/Liziyue0808/status/2137608247603593341) · [Bilibili](https://www.bilibili.com/video/BV1VJ2wzcEyJ/) · [Douyin](https://www.douyin.com/video/7724400560341863706) (the last two are in Chinese)

Give Claude a task in the Code tab of the Claude desktop app, and she gets to work: reading files, writing code, running commands, calling in helpers. When she has a question, walk up to her and answer it. When you want to say something, say it there. The office opens in its own window, and the Claude app keeps working as usual.

Free, Windows only. You need the Claude desktop app and a paid Claude plan (Pro or Max). **[Download](../../releases/latest)**, then see [Get it running](#get-it-running).

The code is open source (MIT). The main character's model is CC BY-NC-SA 4.0, so no commercial use. This is an unofficial fan project, not affiliated with Anthropic.

## What happens in Claude happens in the office

| In Claude | In the office |
| --- | --- |
| Thinking, reading files, writing code, running commands, searching the web | She works behind her big ring-shaped desk, and wanders over to the window when she has to think for a while. The screen behind her shows the file she's reading, the code she's writing, the command she's running |
| Starting subagents | A clawd (Claude Code's little mascot) walks in and takes a desk. Its name and what it's doing float over its head. When it's done, it gets a green check and the time it took. There are fifteen desks |
| The to-do list | The whiteboard by the big screen. It matches the app's list item for item. When the app puts the list away, usually at the end of a turn, the board is wiped clean and `T` has nothing to show |
| Asking you a question | A bubble over her head. Walk up, press `E`, and pick an answer or write your own |
| Waiting for approval, or a plan is ready | She holds up a sheet and waits. You approve these in the Claude app |
| Finishing a turn | Walk over to read the summary, with a list of the files she changed. Documents and web pages she wrote, and any file she hands you, are on her desk. Images, video, audio and most text files open right there. For anything else, you can open the folder it's in |
| Sending you pictures, video or audio | Walk up to her, and they're right there in the conversation. Click a picture to enlarge it, or a clip to play it |
| Background commands | A slot lights up in the vending machine, and a can drops out when it's done |
| Usage | Stamina, at the top right. When you hit your limit she dozes off, and wakes up when it resets |
| Several sessions | Press `Tab` for the overview. It lists the sessions on this computer that you haven't archived. Click one to switch. Click a gray one marked "Not connected" to open it in the Claude app |

![She edits a file at her desk. The code is on the big screen behind her, and helpers fill the desks by the windows](docs/img/door.jpg)

![She looks up from her desk with a question. The answers are listed next to her, and the first one is picked](docs/img/ask.jpg)

![Fifteen clawds at their desks at sunset, with their tasks over their heads](docs/img/helpers.jpg)

It only shows what really happens. It makes nothing up, and when it has no way of knowing something, it doesn't guess.

Outside the windows is Tokyo, with day, dusk and night following your computer's clock. There are four office layouts, and you can switch at any time.

![The four office layouts, by day, at dusk and at night](docs/img/layouts.jpg)

## Get it running

What you need:

- Windows 10 or 11, with Edge or Chrome. Windows usually comes with Edge.
- The Claude desktop app, and a paid plan of your own (Pro or Max). Company accounts (Team, Enterprise) and computers managed by a company: no promises. Some things may be missing, or it may not connect at all.
- Claude Code 2.1.333 or newer. Type `/status` in a Code tab session to check. If yours is older, update the desktop app.

Then:

1. Open [Releases](../../releases) and download `Claude-Office-<version>.zip` from the Assets of the latest version. Not "Source code": there's no program in that one. Right-click the zip and choose "Extract All".
2. Open the extracted folder and double-click `Claude Office`. The first time, Windows will probably show a blue window, "Windows protected your PC". If you downloaded it from this page, click "More info", then "Run anyway". Programs without a paid signature get this.
3. Once you're in, click "Install". This adds a small mod (a plugin) to Claude. Without it, the office can list your sessions by name, but it can't see what's happening in them, and she won't move.
4. In the Claude desktop app, open the Code tab and start a new session on this computer ("Local", not the cloud). Say anything, and she'll start moving.

You only install it once. Next time, just double-click `Claude Office`. When you've seen enough, press `Esc` to free the mouse and close the window.

To update, close the Claude Office window, download the new zip, extract it and open the new one. Windows may show the blue warning again: "More info", then "Run anyway". If it offers to update the mod, click "Update". If you don't see that button, press `Esc` and open "Connect to Claude": it's there. Then you can delete the old folder. Your settings are kept.

The office only sees Code tab sessions that run on this computer. Regular chats, Cowork, and sessions in the cloud, in WSL or over SSH don't show up. Sessions in a terminal or an editor haven't been tried yet.

If you install it partway through a conversation, or restart Claude, the office only picks up the most recent part: what was said, and the files she wrote. For anything older, scroll up in the Claude app.

## Controls

Click anywhere in the window to walk in. The pointer disappears, and moving the mouse looks around. When you're near something you can use, a hint shows at the bottom right. Whenever the pointer is out, it's a little orange hand. You can switch back to the system one in the menu, under Settings.

| Key | What it does |
| --- | --- |
| `W` `A` `S` `D`, mouse | Walk, look. Hold `Shift` to walk faster, hold the right button to lean in |
| `E` or left-click | Use what's in front of you. Next to her, that means talking to her or answering her |
| `Enter` | Send what you typed (`Shift`+`Enter` for a new line). If she has just finished, `E` shows her summary first, and `Enter` there starts typing |
| Number keys | Pick an answer. For a single choice, press `E` to send it. If you can pick several, press `Enter` when you're done |
| `R` | Go straight to her when she has a question, has finished, or hit an error. Approvals and plans are waiting in the Claude app |
| `Tab` | Overview: sessions, to-dos, background tasks, usage |
| `C` `T` `L` | Outputs, to-do list, a log of every step she took |
| `G` | Go to the session that's waiting for you. Press again to come back |
| `P` | Cover up the contents, for when someone's next to you or you're recording |
| `M` `N` | Sound (off by default), minimap |
| `Esc` | Close what's open. If nothing is, open the menu to change the layout or settings |
| Hold `Alt` | Free the mouse for a moment |

It opens in English, or in Chinese if your Windows is in Chinese. You can switch in the menu, under Settings.

## Talking and answering

- **You can answer on either side.** The card shows up in the app as usual. Whichever answer comes first counts, and the other side closes by itself.
- **You can chime in while she's busy.** She reads it after the step she's on.
- **If something didn't get through, it tells you**, and you get your words back.
- **For approvals and plans, click the buttons in the Claude app.** Saying "yes, go ahead" in the office doesn't press them for you. Claude still reads it as your words, though: if she asks in the chat and you say "go ahead", she may do it.
- **Two kinds of messages have to be sent from the app**: slash commands, and, after you press Stop, anything you say before you next send a message in the app itself. The office usually puts your text in the app's input box, so you just go there and press Enter. If it can't, it tells you.
- `@file` mentions and images don't carry over.

## Safety and privacy

- **What it can see**: what you and Claude say, the tools she uses and what they return (files she reads, command output), to-dos and usage, and the titles and folders of the sessions you have on this computer. Keys and passwords it recognizes are masked before they're sent, but it can miss some. Images, video and audio, and any files you open with Preview, are read straight from your disk and aren't masked at all.
- **Where it goes**: only to the Claude Office window on your own computer. Claude Office doesn't send it online or save it to disk. One exception: if the window crashes, Edge saves a crash report that may contain parts of your conversation, and may send it to Microsoft. [Details](docs/what-it-leaves.md#where-your-conversations-go).
- **What it can do on your behalf**: it passes on what you say and answer in the window. If you click a session that isn't connected, it asks the Claude app to open it. Nothing else: it never approves anything for you, and it doesn't change the Claude app.
- **Does it use up your plan?** Watching is free. Talking and answering count toward your Claude usage, just like typing in the app.
- **Does it get in Claude's way?** Apart from what you say and answer in the window, the mod only listens and passes everything through unchanged. If it breaks, it goes quiet, and Claude carries on.
- **Other computers can't connect. Other web pages can't see your sessions or send anything.** The one thing it can't protect you from is a program that's already up to no good on your computer. That program could get at your Claude directly, with or without this.
- **Like any Claude Code mod, it runs with your permissions.** All of the source is here. If you don't trust the download, [build it yourself](#for-tinkerers).
- The program itself doesn't touch the registry, start with Windows, or ask for administrator rights.

A separate page covers which folders it creates, what it connects to, and how to remove everything: [What it leaves on your computer](docs/what-it-leaves.md).

## If something's off

- **The blue window has no "Run anyway", or Windows says the app was blocked.** Smart App Control is on, or a company manages this computer. Unsigned programs aren't allowed there. There's no good way around it yet, and we don't recommend turning the protection off for this.
- **"The sketch folder isn't next to this program."** You're running it from inside the zip. Extract it first.
- **She doesn't move.** The usual reason: you haven't started a new session since installing the mod. If that's not it, press `Esc` and open "Connect to Claude". It lists what to check.
- **A session says "Not connected".** Click it, and the Claude app opens that session. Say something there and it connects, and the office switches to it by itself. It waits up to five minutes; after that, click it again. Still not connected? It was probably open before you installed the mod: type `/reload-plugins` in it, or start a new one.
- **The bottom left says "Live · view only".** That session still uses the old mod. Press `Esc`, open "Connect to Claude", and click "Update" if it's there. If it isn't, the new one is already installed: give it half a minute. If nothing changes, start a new session.
- **The view bobs as you walk, and it makes you dizzy.** Press `Esc`, open Settings, and set "Head bob" to Light or Off.
- **A video or audio clip she sent won't play and is just a small bar.** The browser probably doesn't support that format. Click the bar to open the file's folder, and try another player. If it says "Couldn't find this file", the file has been moved, renamed or deleted.
- **It stutters.** When your computer struggles, it switches to the power saver graphics by itself. You can also switch in Settings.
- **You set a proxy through environment variables (`HTTPS_PROXY` and the like) and nothing connects.** Add `127.0.0.1` to the `NO_PROXY` environment variable, then quit Claude completely and open it again. If you only run a proxy app and never set those variables, this probably isn't the cause.
- **The "Changed … files" numbers don't match the app.** After a very long turn, the app may count only the later part at first and fill in the rest later. When several commands change files at the same time, it leaves out the line counts. The office always counts the whole turn.
- **"Background tasks" or "Outputs" don't match the app.** They mostly do, but there's no way to guarantee it, which is why there's a small note next to them. The two will differ after you restart Claude or click "Clear finished tasks" in the app. When they differ, go by the app.

If you've checked everything and it still doesn't work, please open an [issue](../../issues). Found a security hole? Please don't post it in an issue. Use "Report a vulnerability" under this repository's Security tab.

## Removing it

Close the Claude Office window, then quit Claude completely. Closing its window may not be enough: look for its icon near the clock, right-click it and quit. Then delete three folders, and the zip you downloaded if you like:

1. The one you extracted.
2. The mod: paste `%USERPROFILE%\.claude\skills` into the address bar of File Explorer, press Enter, and delete the `claudeoffice` folder in there.
3. The window's own settings and cache: paste `%USERPROFILE%`, press Enter, and delete the `.claude-office-world` folder.

**Be careful with the folder next to it.** `.claude` belongs to Claude itself. Your settings and conversations are in there.

## For tinkerers

There are three folders. Events flow from left to right, and your words and answers flow back from right to left:

`claudeoffice/` (the mod in your session) ⇄ `host/` (Claude Office.exe, on 127.0.0.1 only) ⇄ `sketch/` (the office in the window)

- **`claudeoffice/`** is the mod, in TypeScript. It listens to what happens in the session, sends it to the window, and passes your words and answers back. Its [own README](claudeoffice/README.md) lists what it sends and what it doesn't.
- **`host/host.cs`** is the program: one C# file. It passes things along and borrows Edge to open a window without an address bar.
- **`sketch/`** is the office itself, in JavaScript with three.js. There's no build step. The rooms, the furniture, the clutter on the desks, Tokyo, the clawds and the sounds are all made in code. The main character is the only thing loaded from a 3D model file.

You don't need to install anything to build the zip yourself: 64-bit Windows already has everything. Run this in the project folder:

```powershell
powershell -ExecutionPolicy Bypass -File sketch\tools\pack.ps1
```

The zip lands in `dist`, ready to extract and play. To see your changes as you make them, copy `Claude Office.exe` from the zip into the project folder, next to `sketch`, and open it there. After you change the page, press `F5` in the window. To test the mod, run `claude plugin test claudeoffice`. That one needs the Claude Code command line tool installed. To try your changes to the mod in Claude, raise the `version` in `claudeoffice/.claude-plugin/plugin.json` and open the window again, and it will offer to update. With the same version number, Claude keeps using the copy that's already installed.

The comments in the code are in Chinese. The text you see on screen is written in Chinese in the code and looked up in `sketch/src/en.js` for English, sentence by sentence, so if you change one, change the other.

## Not there yet

- No Mac or Linux version.
- Images you send her don't show up in the office.
- It has only been tried on Windows 11, with a personal account and Edge. If you're on Windows 10, Chrome or a company account, or you run your sessions in a terminal or an editor, please open an issue and tell me how it went.

## Credits and license

- **The main character** is a fan character. Her look comes from ZipZipPipe's video [大AI和小AI们](https://www.bilibili.com/video/BV1tE9XBbErS/) ("Big AI and Little AIs") on Bilibili, with [Claude-Girl](https://github.com/ApprenTice-Von/AI-Fanworks/tree/main/ApprenTice/AI-Girls-and-Chibis) by ApprenTice as the reference art. The 3D model was made for this project by lazy088, using Claude Code, GPT image generation and Tripo.
- **clawd** is the mascot of Claude Code and belongs to Anthropic. The ones here are modeled on it and built entirely in code.
- **The code** is under the [MIT](LICENSE) license. **The main character's model, `sketch/src/claude-chan.js`, and the icon and pictures that show her are not.** They're under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/): use them and change them with credit, not commercially, and share changes under the same license.
- The 3D runs on three.js and three-vrm. The fonts are Smiley Sans, Noto Sans SC and JetBrains Mono. Each has its own license.

It's all listed in [CREDITS.md](CREDITS.md).

"Claude" and "Claude Code" are trademarks of Anthropic. This project is not made, endorsed or sponsored by Anthropic.

There are other projects called Claude Office on GitHub, most of them in pixel art. This one is 3D, you walk around in it yourself, and the only place to download it is this repository's Releases page.
