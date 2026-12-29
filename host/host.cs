// Claude Office.exe：开一个独立的窗口放这个世界。在本机收小模组送来的消息，转给窗口；你在窗口里答的题、说的话，转给小模组。
//
// 只听 127.0.0.1，别的电脑连不进来。消息只从手上过一下：不存盘，不联网，内容也不看。窗口关了，它跟着退出。
// 硬盘上的东西，替窗口读的有四样：窗口里要摆的图片；她发来的视频、音频，要放的那一段；你点了"预览"的那个文件；客户端自己存的会话单子（只取名字、文件夹、编号和上下级），会话牌靠它列全。
//
// 钥匙有两把，每次打开都换新的：
//   key   给小模组：送消息、取信。写在你用户文件夹里的一个小文件里，关掉就删
//   pass  给窗口：看消息、替你送信。不写进那个小文件。窗口打开时带着一张票，进门换成 pass，放在 cookie 里（浏览器自己会加密存一份），关窗就作废。票头一回用过，十几秒后也作废
// 所以光拿到那个小文件，说不了话。别的网页也连不进来。防不住的，是已经能在这台电脑上随便跑程序、改文件的东西：那种东西直接就能改客户端
//
// 模组 → POST /rows?s=会话     一行一笔，原样转给窗口
//        POST /mail?s=会话     取信。没有就先挂着，来了马上回：头一行是回话钥匙，后面一行一封
// 窗口 → POST /enter           拿票换 pass
//        GET  /feed            一直开着，来一笔送一笔。每行是"会话 + Tab + 内容"，会话空着的是它自己说的话
//        POST /tell?s=会话     送一封信。回话里 took 是小模组取走了没有
//        POST /again?s=会话    让那个会话把"现在的样子"再送一遍
//        POST /keep            你写到一半的字，替你拿着。GET 是取回去：窗口崩了重开、刷新了，接着写
//        POST /bye             页面要走了：是你关的、刷新的，不是崩的
//        GET  /pic?p=路径      看过的图（只给图片）
//        GET  /media?p=路径    她发来的视频、音频（只给这两种）。页面要哪一段给哪一段
//        GET  /read?p=路径     你点开预览的那个文件（只给文字，太长的只给开头）
//        GET  /sessions        客户端里都有哪些会话，没在跑的也算
//        POST /visit?s=会话    请客户端把这个会话翻出来
//        POST /show?p=路径     在资源管理器里选中这个文件，不打开它
//        GET  /mod             小模组装了没有、装的是不是旧的
//        POST /mod?do=put      玩家点了"装上"：把它放进客户端。do=show 是在资源管理器里选中那个文件夹
//
// 用 Windows 自带的 C# 编译器就能编，语法只到 C# 5。打下载包时由 sketch\tools\pack.ps1 编，版本号和图标也在那时放进去。

using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;

// 右键看属性、任务管理器里看得到的那几样
[assembly: System.Reflection.AssemblyTitle("Claude Office")]
[assembly: System.Reflection.AssemblyProduct("Claude Office")]
[assembly: System.Reflection.AssemblyDescription("Unofficial fan project, not affiliated with Anthropic")]
[assembly: System.Reflection.AssemblyCompany("lazy088")]
[assembly: System.Reflection.AssemblyCopyright("© 2026 lazy088. MIT License")]

static class Host
{
    const int GoneSec = 12;                     // 一个会话这么多秒没动静，就当断开了
    const int BodyMax = 6 * 1024 * 1024;        // 一次最多收这么多
    const int HeldMax = 24 * 1024 * 1024;       // 窗口一直不取，最多替它攒这么多字；再多就断开，等它回来重新要一份
    const int PicMax = 20 * 1024 * 1024, TextMax = 256 * 1024;      // 文字只给开头这么多
    const int ClipMax = 1024 * 1024;            // 视频、音频一趟最多给这么多
    const int LetterMax = 256 * 1024;           // 一封信最多这么大
    const int HoldSec = 20, TellSec = 8;        // 取信那趟没信时挂这么久；信这么久没人来取就撤回
    const int TicketSec = 15;                   // 票头一回用过以后，再认这么久：Edge 偶尔会自己重开一遍，同一个网址就载入两次
    const string Title = "Claude Office";       // 窗口的标题。认窗口也靠它
    const string Mod = "claudeoffice";          // 小模组叫什么，也是它的文件夹名

    static readonly UTF8Encoding Utf8 = new UTF8Encoding(false);
    static readonly ConcurrentDictionary<string, Room> rooms = new ConcurrentDictionary<string, Room>();
    static readonly List<Page> pages = new List<Page>();
    static bool zh = System.Globalization.CultureInfo.CurrentUICulture.TwoLetterISOLanguageName == "zh";      // 弹窗说哪种话，跟着 Windows。网页那边自己挑，见 index.html
    static string root, home, key, reply, pass, ticket;
    static string kept = "{}";                  // 窗口里还没说完的字、你看着哪个会话。只记在内存里
    static volatile bool fell, left;            // fell：窗口刚才崩过，还没跟你说；left：页面打过招呼，是正常走的
    static DateTime spent = DateTime.MaxValue;  // 票到什么时候作废
    static bool quiet;
    static int port;
    static HttpListener listener;

    // 一个连着的会话。Mail 是等着取的信，动它、动 Trip 和 Shut 都要先锁住它。Trip：第几趟来取的，后来的算数；Shut：会话走了
    sealed class Room { public DateTime Seen = DateTime.UtcNow; public volatile bool Again = true; public readonly List<Letter> Mail = new List<Letter>(); public int Trip; public bool Shut; }
    sealed class Letter { public string Text; public bool Out, Took, Lost; }      // Out：交给来取的那趟了；Took：交出去了，那头真收到没有，看小模组回不回话；Lost：写的时候就断了

    // 开着的窗口。来的消息先排在这里，由它自己那条线慢慢送
    sealed class Page
    {
        readonly BlockingCollection<string> lines = new BlockingCollection<string>();
        long held;
        volatile bool gone;

        public void Add(string text)
        {
            if (gone) return;
            if (Interlocked.Add(ref held, text.Length) > HeldMax) { gone = true; return; }
            lines.Add(text);
        }

        public void Run(HttpListenerResponse res)
        {
            res.ContentType = "application/x-ndjson; charset=utf-8";
            res.SendChunked = true;
            while (!gone)
            {
                string one; var sb = new StringBuilder();
                if (!lines.TryTake(out one, 2000)) one = "\t{\"beat\":1}\n"; else Interlocked.Add(ref held, -one.Length);
                sb.Append(one);
                while (sb.Length < 1000000 && lines.TryTake(out one)) { Interlocked.Add(ref held, -one.Length); sb.Append(one); }
                var b = Utf8.GetBytes(sb.ToString());
                res.OutputStream.Write(b, 0, b.Length);
                res.OutputStream.Flush();
            }
        }
    }

    static void Tell(string text) { lock (pages) foreach (var p in pages) p.Add(text); }
    static string Random(int n) { var b = new byte[n]; using (var r = RandomNumberGenerator.Create()) r.GetBytes(b); return Convert.ToBase64String(b).Replace('+', '-').Replace('/', '_').TrimEnd('='); }
    static string Arg(string[] a, string name) { int i = Array.IndexOf(a, name); return i >= 0 && i + 1 < a.Length ? a[i + 1] : null; }
    static string Say(string cn, string en) { return zh ? cn : en; }

    [STAThread]
    static int Main(string[] args)
    {
        if (Arg(args, "--lang") != null) zh = Arg(args, "--lang") == "zh";
        try { return Run(args); }
        catch (Exception e)
        {
            if (Array.IndexOf(args, "--quiet") >= 0) Console.Error.WriteLine(e);
            else MessageBox.Show(Say("没能打开。", "Couldn’t open.") + "\n\n" + e.Message, Title, MessageBoxButtons.OK, MessageBoxIcon.Warning);
            Sweep();
            return 1;
        }
    }

    // --home：小文件和窗口资料放哪；--quiet：不开窗口，门票一行一张写出来，用掉一张再给一张；--lang：弹窗说哪种话（都是测试用的）
    static int Run(string[] args)
    {
        root = Arg(args, "--root") ?? AppDomain.CurrentDomain.BaseDirectory;
        home = Arg(args, "--home") ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".claude-office-world");
        quiet = Array.IndexOf(args, "--quiet") >= 0;
        if (!File.Exists(Path.Combine(root, "sketch", "index.html"))) throw new Exception(Say("旁边没找到 sketch 文件夹。\n\n还在压缩包里的话：先右键压缩包，点“全部解压缩”，再打开解压出来的这个程序。\n单独挪出来了的话：把它放回原来的文件夹。",
            "The sketch folder isn’t next to this program.\n\nStill inside the zip? Right-click the zip, choose “Extract All”, then open the program from the extracted folder.\nMoved the program on its own? Put it back in its folder."));
        Directory.CreateDirectory(home);

        bool first;
        using (var one = new Mutex(true, "Local\\claude-office-world-" + home.ToLowerInvariant().Replace('\\', '/'), out first))
        {
            string note = Path.Combine(home, "live.json");
            // 已经开着了：把那个窗口叫到前面。要是窗口还没出来，或者刚关、上一个还在收尾，就等一等
            for (int n = 0; !first; n++)
            {
                if (n > 80 || !Closed(note)) { Front(note); if (Other(note)) throw new Exception(Say("已经开着一个 " + Title + " 窗口，是另一版的程序开的。\n\n先把那个窗口关掉，再打开这个。", "A " + Title + " window is already open, started by another version of this program.\n\nClose that window first, then open this one.")); return 0; }
                try { first = one.WaitOne(500); } catch (AbandonedMutexException) { first = true; }
            }
            key = Random(24); reply = Random(24); pass = Random(24); ticket = Random(24);
            Listen(Path.Combine(home, "port"));
            try
            {
                var old = quiet ? null : Views();
                if (!quiet) OpenWindow();
                Jot(note, IntPtr.Zero);
                if (quiet) Console.WriteLine(ticket);
                Stay(note, old);
            }
            finally { Sweep(); try { File.Delete(note); } catch { } listener.Close(); }
        }
        return 0;
    }

    // 小文件：端口、口令、回话钥匙，哪个是我们的窗口（0 是还没找到），和这个程序是什么时候编的。小模组随时会来看，所以写好了再整个换上去
    static void Jot(string note, IntPtr view)
    {
        string text = "{\"port\":" + port + ",\"key\":\"" + key + "\",\"reply\":\"" + reply + "\",\"window\":" + view.ToInt64() + ",\"made\":" + Made + "}";
        File.WriteAllText(note + ".new", text, Utf8);
        for (int n = 0; ; n++)
            try { if (File.Exists(note)) File.Replace(note + ".new", note, null); else File.Move(note + ".new", note); return; }
            catch (IOException) { if (n > 20) throw; Thread.Sleep(50); }                  // 正好有人在看，等一下
    }

    // 端口尽量用上次那个：窗口里存的小设置（比如转头快慢）认的是网址，端口一换就没了。
    // 从 49152 起，是 Windows 随手分给各个程序上网用的，碰巧被占着就开不起来，所以只在它下面挑；上次挑在那里头的也换掉
    static void Listen(string memo)
    {
        int last; var rnd = new Random();
        int.TryParse(File.Exists(memo) ? File.ReadAllText(memo) : "", out last);
        for (int n = 0; ; n++)
        {
            port = n == 0 && last > 1024 && last < 49152 ? last : rnd.Next(20000, 49000);
            listener = new HttpListener { IgnoreWriteExceptions = false };
            listener.Prefixes.Add("http://127.0.0.1:" + port + "/");
            try { listener.Start(); break; }
            catch (HttpListenerException) { if (n > 20) throw; }
        }
        File.WriteAllText(memo, port.ToString());
        new Thread(() =>
        {
            while (true)
            {
                HttpListenerContext c;
                try { c = listener.GetContext(); }
                catch (Exception) { if (!listener.IsListening) return; Thread.Sleep(100); continue; }      // 有一个连接出了怪事，不能让后面的都进不来
                new Thread(() => Serve(c)) { IsBackground = true }.Start();
            }
        }) { IsBackground = true }.Start();
    }

    // 窗口关了就退出。它只是收起来了、切到后台、卡住了、页面崩了，都不算关。整个窗口崩掉了的，替你再开一个；接连崩到第四回就不开了（隔了十分钟以上的不算接连）。old：开之前就有的窗口，不是我们的
    static void Stay(string note, List<IntPtr> old)
    {
        DateTime seen = DateTime.UtcNow, born = seen; IntPtr view = IntPtr.Zero, run = IntPtr.Zero; int owner = 0, falls = 0;
        while (true)
        {
            Thread.Sleep(500);
            var now = DateTime.UtcNow; bool any; lock (pages) any = pages.Count > 0;
            if (any) seen = now;
            foreach (var r in rooms) if ((now - r.Value.Seen).TotalSeconds > GoneSec) Leave(r.Key, "gone");
            if (old == null) continue;
            if (view == IntPtr.Zero)
            {
                view = Views().Except(old).FirstOrDefault(); owner = Owner(view);
                if (owner == 0) view = IntPtr.Zero; else { run = OpenProcess(0x101000, false, owner); Sweep(); try { Jot(note, view); } catch { } }     // 没记上也不要紧：只是再双击时，叫不到前面来
            }
            if (view == IntPtr.Zero ? (now - seen).TotalSeconds <= 30 : Owner(view) == owner) continue;        // 一直没认出窗口的，看页面还连不连着
            bool fall = view != IntPtr.Zero && Fell(run); CloseHandle(run); run = IntPtr.Zero;
            if (view == IntPtr.Zero && falls > 0 && !left) throw new Exception(Say("窗口刚才崩了，替你重新打开时没接上。\n\n要是你自己关掉的，不用管。不是的话，再双击一次；还是不行，更新一下 Edge，或者重启电脑。", "The window crashed, and the new one never connected.\n\nIf you closed it yourself, there’s nothing to do. If not, open this program again. If that doesn’t help, update Edge or restart your computer."));
            if (!fall) return;
            if ((now - born).TotalMinutes > 10) falls = 0; if (++falls > 3) throw new Exception(Say("窗口连着崩了几回，先不替你开了。\n\n更新一下 Edge，或者重启电脑以后再试。", "The window keeps crashing, so it won’t be reopened for now.\n\nUpdate Edge or restart your computer, then try again."));
            fell = true; view = IntPtr.Zero; owner = 0; seen = born = DateTime.UtcNow; lock (pages) { ticket = Random(24); spent = DateTime.MaxValue; }
            try { Jot(note, view); } catch { } old = Views(); OpenWindow();
        }
    }

    // 窗口没了，是崩的还是你关的。你关的，页面会先打招呼，那个程序退出时报的是 0；崩的，报的数都在 0x80000000 以上。0xCFFFFFFF 是卡死了被你关掉的，0xFFFFFFFF 是别的程序把它结束掉的。
    // 窗口会比那个程序早没一小会儿，所以等它退干净了再看
    static bool Fell(IntPtr run) { uint code; return !left && run != IntPtr.Zero && WaitForSingleObject(run, 3000) == 0 && GetExitCodeProcess(run, out code) && code >= 0x80000000 && code != 0xCFFFFFFF && code != 0xFFFFFFFF; }

    // Edge 崩了，会把那一刻的内存存一份在资料夹里，十几 MB，里头可能带着你们说的话。说好了不存盘，看到就删
    static void Sweep()
    {
        try { foreach (var f in Directory.GetFiles(Path.Combine(home, "window", "Crashpad", "reports"), "*.dmp")) try { File.Delete(f); } catch { } }      // Edge 正用着的那份删不掉，下回再删
        catch { }                                               // 还没有这个文件夹
    }

    static void Leave(string id, string why)
    {
        Room r; if (!rooms.TryRemove(id, out r)) return;
        lock (r.Mail) { r.Shut = true; Monitor.PulseAll(r.Mail); }                       // 等着的都放走
        Tell("\t{\"off\":\"" + id + "\",\"why\":\"" + why + "\"}\n");
    }

    // ---- 窗口。认的是屏幕上那一个，不是开它的那个程序：Edge 有时会换一个自己来接手，先开的那个马上就退了 ----

    delegate bool Each(IntPtr h, IntPtr x);
    [DllImport("user32.dll")] static extern bool EnumWindows(Each each, IntPtr x);
    [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern int GetWindowThreadProcessId(IntPtr h, out int id);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int how);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(int what, bool pass, int id);
    [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr run, int ms);
    [DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr run, out uint code);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr run);

    // 现在开着的、标题正好是我们这个的 Edge 或 Chrome 窗口
    static List<IntPtr> Views()
    {
        var l = new List<IntPtr>(); var s = new StringBuilder(64);
        EnumWindows((h, x) =>
        {
            if (IsWindowVisible(h) && GetClassName(h, s, 64) > 0 && s.ToString().StartsWith("Chrome_") && GetWindowText(h, s, 64) > 0 && s.ToString() == Title) l.Add(h);
            return true;
        }, IntPtr.Zero);
        return l;
    }

    // 窗口是哪个程序的。窗口关了是 0
    static int Owner(IntPtr h) { int id; return GetWindowThreadProcessId(h, out id) == 0 ? 0 : id; }

    static IntPtr Noted(string note) { return new IntPtr(long.Parse(Regex.Match(File.ReadAllText(note), "\"window\":(\\d+)").Groups[1].Value)); }

    // 开着的那个是不是别的版本：看编出来的时间。挪了地方、又解压了一份，时间不变，还算同一个
    static readonly long Made = File.GetLastWriteTimeUtc(Application.ExecutablePath).Ticks;
    static bool Other(string note) { try { return !File.ReadAllText(note).Contains("\"made\":" + Made + "}"); } catch (Exception) { return false; } }

    // 小文件里记着的那个窗口，是不是不在。0 是还没认出来；小文件没了，是正在收尾
    static bool Closed(string note)
    {
        try { return !IsWindow(Noted(note)); }
        catch (FileNotFoundException) { return true; }
        catch { return false; }
    }

    static void Front(string note)
    {
        try { var h = Noted(note); if (IsIconic(h)) ShowWindow(h, 9); SetForegroundWindow(h); } catch { }
    }

    // 借 Edge 开一个没有地址栏的窗口，资料单独放，不碰你平时用的那个。右键手势也关掉：在这里右键拖动是凑近看。
    // 这个窗口只开本机这一页，所以 Edge 自带的那些组件（四百多 MB）不让它下，也不让它拿 Windows 里的微软账号自己登录
    // AutofillServerCommunication 关掉的是：窗口里一出现打字的框，Edge 就拿框的样子去问微软能不能自动填
    // --test-type 是让它别写任务栏的右键菜单。不带的话，资料夹头一次用时，你平时那个 Edge 右键里的"新建窗口"会被改成开我们这个资料夹
    static void OpenWindow()
    {
        Sweep(); Environment.SetEnvironmentVariable("__COMPAT_LAYER", null);              // 双击打开时，Windows 会给我们贴个"兼容"标记。传给 Edge 的话，它会自己重开一遍
        string exe = null;
        foreach (var name in new[] { "msedge.exe", "chrome.exe" })
            foreach (var hive in new[] { Microsoft.Win32.Registry.LocalMachine, Microsoft.Win32.Registry.CurrentUser })
                using (var k = hive.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\" + name))
                    if (exe == null && k != null && File.Exists(k.GetValue("") as string)) exe = (string)k.GetValue("");
        if (exe == null) throw new Exception(Say("这台电脑上没找到 Edge 或 Chrome。装一个再打开。", "Couldn’t find Edge or Chrome on this computer. Install one, then open this again."));
        var desk = Screen.PrimaryScreen.WorkingArea; bool tight = desk.Width < 1600 || desk.Height < 940;      // 屏幕小的（比如 1080p 放大到 150%）摆不下 1600×940：占满桌面，不然底下那条提示会掉到屏幕外面
        Process.Start(new ProcessStartInfo(exe,
            "--app=\"http://127.0.0.1:" + port + "/?demo=live#" + ticket + "\" --user-data-dir=\"" + Path.Combine(home, "window") + "\"" +
            " --window-size=" + Math.Min(1600, desk.Width) + "," + Math.Min(940, desk.Height) + (tight ? " --window-position=" + desk.X + "," + desk.Y : "") + " --test-type --no-first-run --no-default-browser-check --hide-crash-restore-bubble" +
            " --disable-component-update --disable-background-networking --disable-sync --allow-browser-signin=false" +
            " --disable-features=msEdgeMouseGestureSupported,msEdgeMouseGestureDefaultEnabled,msImplicitSignin,AutofillServerCommunication") { UseShellExecute = false });
    }

    // ---- 收和送 ----

    static void Serve(HttpListenerContext c)
    {
        var q = c.Request; var res = c.Response;
        try
        {
            string path = q.Url.AbsolutePath, from = q.Headers["Origin"];
            res.Headers["Cache-Control"] = "no-store"; res.Headers["X-Content-Type-Options"] = "nosniff"; res.Headers["Referrer-Policy"] = "no-referrer";
            string me = "127.0.0.1:" + port;
            if (q.UserHostName != me || (from != null && from != "http://" + me)) { res.StatusCode = 403; return; }        // 别的网页连过来的，一律不理
            string site = q.HttpMethod == "GET" || q.HttpMethod == "HEAD" ? q.Headers["Sec-Fetch-Site"] : null;      // 别的网页拿"取图、取脚本"来试的，不带 Origin，浏览器会在这里写明是别处来的
            if (site != null && site != "same-origin" && site != "none") { res.StatusCode = 403; return; }
            if (q.HttpMethod == "GET" && (path == "/" || path == "/index.html")) { Index(res); return; }
            // 页面自己的东西：src 是我们的代码，lib 是三维库和字体，hero 是主角的模型。每一段都得是字母、数字或 @ 开头，写不出"上一层"来
            if (q.HttpMethod == "GET" && Regex.IsMatch(path, @"^/((src|lib(/[a-zA-Z0-9@][a-zA-Z0-9@._-]*)+)/[a-zA-Z0-9][a-zA-Z0-9._-]*\.(js|css|woff2)|hero/[a-zA-Z0-9][a-zA-Z0-9._-]*\.vrm)$"))
            {
                string file = Path.Combine(root, "sketch", path.Substring(1).Replace('/', '\\'));
                if (!File.Exists(file)) { res.StatusCode = 404; return; }
                var body = File.ReadAllBytes(file);
                if (path.StartsWith("/lib/")) res.Headers["Cache-Control"] = "max-age=31536000, immutable";      // 文件夹名里带着版本号，内容不会变：让窗口记住，下次开门快一点。读到了才写这句，没读到的不能让它记住
                Send(res, path.EndsWith("css") ? "text/css" : path.EndsWith("js") ? "text/javascript" : path.EndsWith("vrm") ? "application/octet-stream" : "font/woff2", body);
                return;
            }
            if (path == "/favicon.ico") { res.StatusCode = 404; return; }
            if (path == "/enter" && q.HttpMethod == "POST") { Enter(q, res); return; }
            // 下面这些都要钥匙，各认各的：小模组的两样只认 key，窗口的那些只认 pass
            bool mod = path == "/rows" || path == "/mail";
            if (mod ? q.Headers["X-Key"] != key : !Known(q)) { res.StatusCode = 403; return; }
            string id = q.QueryString["s"] ?? "";
            if (path == "/rows" && q.HttpMethod == "POST") Rows(q, res, id);
            else if (path == "/mail" && q.HttpMethod == "POST") Collect(res, id);
            else if (path == "/tell" && q.HttpMethod == "POST") Post(q, res, id);
            else if (path == "/feed") Feed(res);
            else if (path == "/again") { foreach (var r in rooms) if (id == "" || r.Key == id) r.Value.Again = true; }
            else if (path == "/keep" && q.HttpMethod == "POST") { if (q.ContentLength64 < 2 || q.ContentLength64 > LetterMax) res.StatusCode = 400; else kept = Body(q); }
            else if (path == "/keep") { Send(res, "application/json", Utf8.GetBytes("{\"fell\":" + (fell ? "true" : "false") + ",\"kept\":" + kept + "}")); fell = false; }
            else if (path == "/bye" && q.HttpMethod == "POST") left = true;
            else if (path == "/pic") Pic(res, Wanted(q));
            else if (path == "/media") Media(q, res, Wanted(q));
            else if (path == "/read") Words(res, Wanted(q));
            else if (path == "/show" && q.HttpMethod == "POST") Show(res, Wanted(q));
            else if (path == "/open" && q.HttpMethod == "POST") Open(res, q.QueryString["u"]);
            else if (path == "/sessions") Send(res, "application/json", Utf8.GetBytes(Shelf()));
            else if (path == "/visit" && q.HttpMethod == "POST") Visit(res, id);
            else if (path == "/mod") { if (q.HttpMethod == "POST") { if (q.QueryString["do"] == "put") PutMod(); else ShowMod(); } ModState(res); }
            else res.StatusCode = 404;
        }
        catch (HttpListenerException) { }                       // 那头断开了
        catch (InvalidOperationException) { }
        catch { try { res.StatusCode = 500; } catch { } }       // 文件读不了、放不进去也走这里，页面要知道没成
        finally { try { res.Close(); } catch { } }
    }

    static void Send(HttpListenerResponse res, string type, byte[] b)
    {
        res.ContentType = type.StartsWith("text/") || type.EndsWith("json") ? type + "; charset=utf-8" : type;
        res.ContentLength64 = b.Length; res.OutputStream.Write(b, 0, b.Length);
    }

    // 页面本身。真的聊天内容会进到这个页面里，所以管严一点：只跑旁边这几个文件夹里的代码，数据只能送回本机，不能发到别处
    static void Index(HttpListenerResponse res)
    {
        string once = Random(16), html = File.ReadAllText(Path.Combine(root, "sketch", "index.html"), Utf8);
        html = Regex.Replace(Regex.Replace(html, "<title>.*?</title>", "<title>" + Title + "</title>"), "<script(?=[ >])", "<script nonce=\"" + once + "\"");
        res.Headers["Content-Security-Policy"] = "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
            + "; script-src 'nonce-" + once + "' 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; media-src 'self'"
            + "; connect-src 'self' data: blob:";
        Send(res, "text/html", Utf8.GetBytes(html));
    }

    static string Body(HttpListenerRequest q) { using (var r = new StreamReader(q.InputStream, Utf8)) return r.ReadToEnd(); }

    // ---- 进门：拿票换 pass。pass 放在 cookie 里，网页的代码读不到，别的网站也带不出去 ----

    static bool Known(HttpListenerRequest q) { var c = q.Cookies["pass"]; return c != null && c.Value == pass; }

    static void Enter(HttpListenerRequest q, HttpListenerResponse res)
    {
        if (q.ContentLength64 < 1 || q.ContentLength64 > 100) { res.StatusCode = 400; return; }
        string given = Body(q);
        lock (pages)
        {
            if (given != ticket || DateTime.UtcNow > spent) { res.StatusCode = 403; return; }
            if (quiet) ticket = Random(24); else if (spent == DateTime.MaxValue) spent = DateTime.UtcNow.AddSeconds(TicketSec);
        }
        if (quiet) Console.WriteLine(ticket);
        res.AppendHeader("Set-Cookie", "pass=" + pass + "; Path=/; HttpOnly; SameSite=Strict"); res.StatusCode = 204;
    }

    // ---- 信：窗口 → 小程序 → 小模组。只在手上过一下，不留着：没人来取就撤回，免得过一阵子突然冒出来 ----

    static void Post(HttpListenerRequest q, HttpListenerResponse res, string id)
    {
        Room room; if (!rooms.TryGetValue(id, out room)) { res.StatusCode = 404; return; }
        if (q.ContentLength64 < 1 || q.ContentLength64 > LetterMax) { res.StatusCode = 400; return; }
        var one = new Letter { Text = Body(q) }; if (one.Text.IndexOf('\n') >= 0) { res.StatusCode = 400; return; }      // 一行一封
        lock (room.Mail)
        {
            room.Mail.Add(one); Monitor.PulseAll(room.Mail);
            for (var end = DateTime.UtcNow.AddSeconds(TellSec); !one.Took && !one.Lost && !(room.Shut && !one.Out);)
            {
                var left = end - DateTime.UtcNow; if (left <= TimeSpan.Zero && !one.Out) break;            // 到点了，可它正被取走：等那一下交完，不然会把送到的说成没送到
                Monitor.Wait(room.Mail, one.Out ? TimeSpan.FromSeconds(1) : left);
            }
            room.Mail.Remove(one);
        }
        Send(res, "application/json", Utf8.GetBytes("{\"took\":" + (one.Took ? "true" : "false") + "}"));
    }

    static void Collect(HttpListenerResponse res, string id)
    {
        Room room; if (!rooms.TryGetValue(id, out room)) { res.StatusCode = 409; return; }      // 还没来报过到。404 是给旧程序留的：它不会送信
        Letter[] got;
        lock (room.Mail)
        {
            int trip = ++room.Trip; Monitor.PulseAll(room.Mail);                           // 又来了一趟：前面那趟多半已经断了，让它空手回去
            for (var end = DateTime.UtcNow.AddSeconds(HoldSec); room.Mail.Count == 0 && room.Trip == trip && !room.Shut;)
            {
                var left = end - DateTime.UtcNow; if (left <= TimeSpan.Zero) break;
                Monitor.Wait(room.Mail, left);
            }
            got = room.Trip == trip ? room.Mail.ToArray() : new Letter[0];
            if (got.Length > 0) room.Mail.Clear(); foreach (var one in got) one.Out = true;
        }
        bool ok = false;
        try { Send(res, "text/plain", Utf8.GetBytes("{\"k\":\"" + reply + "\"}\n" + string.Concat(got.Select(one => one.Text + "\n")))); ok = true; }
        finally { lock (room.Mail) { foreach (var one in got) { one.Took = ok; one.Lost = !ok; } Monitor.PulseAll(room.Mail); } }
    }

    static void Rows(HttpListenerRequest q, HttpListenerResponse res, string id)
    {
        if (!Regex.IsMatch(id, "^[A-Za-z0-9_-]{1,64}$") || q.ContentLength64 > BodyMax) { res.StatusCode = 400; return; }
        string body = Body(q);
        if (q.QueryString["bye"] != null) { Leave(id, "end"); return; }
        Room room;
        if (!rooms.TryGetValue(id, out room)) { room = rooms.GetOrAdd(id, new Room()); Tell("\t{\"on\":\"" + id + "\"}\n"); }
        room.Seen = DateTime.UtcNow;
        bool open; lock (pages) open = pages.Count > 0;
        if (open && body.Length > 0)
        {
            var sb = new StringBuilder(body.Length + 4096);
            foreach (var line in body.Split('\n')) if (line.Length > 1) sb.Append(id).Append('\t').Append(line).Append('\n');
            Tell(sb.ToString());
        }
        bool again = open && room.Again; if (again) room.Again = false;
        // k 是只写在小文件里的那把回话钥匙：模组靠它认出对面真是这个世界，不是别的程序占了端口
        Send(res, "application/json", Utf8.GetBytes("{\"k\":\"" + reply + "\",\"open\":" + (open ? "true" : "false") + ",\"again\":" + (again ? "true" : "false") + "}"));
    }

    static void Feed(HttpListenerResponse res)
    {
        var p = new Page(); left = false;
        lock (pages) { foreach (var r in rooms) { p.Add("\t{\"on\":\"" + r.Key + "\"}\n"); r.Value.Again = true; } pages.Add(p); }
        try { p.Run(res); } finally { lock (pages) pages.Remove(p); }
    }

    static readonly Dictionary<string, string> Pics = new Dictionary<string, string> { { ".png", "image/png" }, { ".jpg", "image/jpeg" }, { ".jpeg", "image/jpeg" }, { ".gif", "image/gif" }, { ".webp", "image/webp" }, { ".bmp", "image/bmp" } };

    // 网址里的路径按 UTF-8 解。QueryString 会按系统的老编码解，中文就成了乱码
    static string Wanted(HttpListenerRequest q) { return Uri.UnescapeDataString(Regex.Match(q.RawUrl, "[?&]p=([^&]*)").Groups[1].Value); }

    // 只认本机盘符开头的完整路径，文件得真的在
    static string Real(string path)
    {
        if (!Regex.IsMatch(path, "^[A-Za-z]:[\\\\/][^\"<>|?*\\x00-\\x1f]+$")) return null;
        path = Path.GetFullPath(path);
        return File.Exists(path) ? path : Tucked(path);
    }

    static void Pic(HttpListenerResponse res, string path)
    {
        string type; try { type = Real(path); } catch (Exception) { type = null; }      // 转过码的中文一个字占九个，容易超过 Windows 的长度上限：超了也当没找到
        path = type ?? (path.Contains("%") ? Real(Uri.UnescapeDataString(path)) : null);      // 文档里的空格、中文常写成 %20、%E4 这样：照原样找不到，还原了再找一次
        if (path == null || !Pics.TryGetValue(Path.GetExtension(path).ToLowerInvariant(), out type) || new FileInfo(path).Length > PicMax) { res.StatusCode = 404; return; }
        Send(res, type, File.ReadAllBytes(path));
    }

    // 视频、音频。认哪些后缀，照客户端的来。不整个读进来：页面要哪一段给哪一段，拖到哪儿就从哪儿接着放。
    // 一趟最多给 ClipMax 这么多，剩下的它自己再来要：浏览器和一个网址同时只连六条线，几个视频要是各占着一条不放，你说的话就送不出去了
    static readonly Dictionary<string, string> Clips = new Dictionary<string, string> { { ".mp4", "video/mp4" }, { ".m4v", "video/mp4" }, { ".mov", "video/mp4" }, { ".webm", "video/webm" }, { ".ogv", "video/ogg" }, { ".mp3", "audio/mpeg" }, { ".m4a", "audio/mp4" }, { ".aac", "audio/aac" }, { ".wav", "audio/wav" }, { ".flac", "audio/flac" }, { ".opus", "audio/ogg" }, { ".ogg", "audio/ogg" }, { ".oga", "audio/ogg" } };

    static void Media(HttpListenerRequest q, HttpListenerResponse res, string path)
    {
        string type; path = Real(path);
        if (path == null || !Clips.TryGetValue(Path.GetExtension(path).ToLowerInvariant(), out type)) { res.StatusCode = 404; return; }
        using (var f = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
        {
            long all = f.Length, from = 0, to = all - 1; var want = Regex.Match(q.Headers["Range"] ?? "", @"^bytes=(\d{1,18})-(\d{0,18})$|^bytes=-(\d{1,18})$");
            res.Headers["Accept-Ranges"] = "bytes"; res.ContentType = type;
            if (want.Success)
            {
                if (want.Groups[3].Success) from = Math.Max(0, all - long.Parse(want.Groups[3].Value));
                else { from = long.Parse(want.Groups[1].Value); if (want.Groups[2].Value != "") to = Math.Min(to, long.Parse(want.Groups[2].Value)); }
                if (from > to) { res.StatusCode = 416; res.Headers["Content-Range"] = "bytes */" + all; return; }
                to = Math.Min(to, from + ClipMax - 1); res.StatusCode = 206; res.Headers["Content-Range"] = "bytes " + from + "-" + to + "/" + all;
            }
            long left = to - from + 1; res.ContentLength64 = left; f.Position = from; var b = new byte[128 * 1024]; int k;
            try { while (left > 0 && (k = f.Read(b, 0, (int)Math.Min(b.Length, left))) > 0) { res.OutputStream.Write(b, 0, k); left -= k; } }
            finally { if (left > 0) res.Abort(); }                     // 她正重新导出这个文件，读着读着变短了；盘拔了：说好的没给够，当场断开，不然这条线一直占着
        }
    }

    // 输出内容里的文字，照原样递过去，是什么编码由页面认。先对名字，再开文件：点开头的（里头多半是钥匙）、我们自己那个小文件，都不给。
    // 404 留给旧的小程序（它没有这一条），这边没有这个文件是 410，不肯给、不是字的是 415。她正写着的也读得到；太长的只给开头，X-Size 是一共多大
    static readonly Regex Texts = new Regex(@"^[^.].*\.(md|mdx|markdown|txt|log|csv|tsv|rst|tex|json|jsonl|xml|ya?ml|toml|ini|html?|css|scss|tsx?|jsx|vue|svelte|c|h|cc|cpp|hpp|cs|java|kt|go|rs|rb|php|swift|lua|sql)$", RegexOptions.IgnoreCase);
    static void Words(HttpListenerResponse res, string path)
    {
        string full = Real(path);
        if (full == null) { res.StatusCode = Regex.IsMatch(path ?? "", "^[A-Za-z]:[\\\\/]") ? 410 : 415; return; }      // 网络共享、WSL 里的一概不碰：算不肯给，不算没有
        path = full;
        if (!Texts.IsMatch(Path.GetFileName(path)) || path.StartsWith(Path.GetFullPath(home) + "\\", StringComparison.OrdinalIgnoreCase)) { res.StatusCode = 415; return; }
        byte[] b; int n = 0, k;
        using (var f = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
        {
            res.Headers["X-Size"] = f.Length.ToString(); b = new byte[Math.Min(f.Length, TextMax)];
            while (n < b.Length && (k = f.Read(b, n, b.Length - n)) > 0) n += k;
        }
        Array.Resize(ref b, n);
        bool wide = n > 1 && (b[0] == 0xFF && b[1] == 0xFE || b[0] == 0xFE && b[1] == 0xFF);      // UTF-16 的字里本来就带 0
        if (!wide && Array.IndexOf(b, (byte)0) >= 0) res.StatusCode = 415; else Send(res, "application/octet-stream", b);
    }

    static void Show(HttpListenerResponse res, string path)
    {
        path = Real(path);
        if (path == null) res.StatusCode = 404; else Pick(path);
    }

    // 写全路径：只写名字的话，旁边要是有个同名的程序，跑的就是那个
    static void Pick(string path) { Process.Start(new ProcessStartInfo(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "explorer.exe"), "/select,\"" + path + "\"") { UseShellExecute = false }); }

    // 聊天里的网址：交给你平时用的浏览器。那边有你的登录和防护，这个窗口不逛外面的网站。只认网址，别的一概不开。
    // 页面给的已经是规整过的，照原样交过去：在这边拆开再拼，路径里的 %2F 会变成 /，就成了另一个地址
    static void Open(HttpListenerResponse res, string url)
    {
        Uri at;
        if (url == null || !Regex.IsMatch(url, @"\Ahttps?://[\x21\x23-\x7e]{1,4000}\z") || !Uri.TryCreate(url, UriKind.Absolute, out at)) res.StatusCode = 404;
        else using (Process.Start(new ProcessStartInfo(url) { UseShellExecute = true })) { }
    }

    // ---- 客户端存的会话单子。没在跑的会话没有小模组，名字只有这里有。只看不写；每份只取下面这几样，别的不往外带。读不懂就当没有 ----

    sealed class Card { public long Stamp, Last; public Dictionary<string, object> Said; }      // Said 是空的：读不懂的，不列
    static readonly Dictionary<string, Card> cards = new Dictionary<string, Card>();

    static string Shelf()
    {
        var js = new System.Web.Script.Serialization.JavaScriptSerializer { MaxJsonLength = int.MaxValue, RecursionLimit = 1000 };
        string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), data = Path.Combine(local, "Claude-Data");
        var homes = Directory.Exists(data) ? Directory.GetDirectories(data).ToList() : new List<string>();
        homes.Add(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "Claude"));      // 早先的版本放在这里
        var best = new List<Dictionary<string, object>>(); long top = 0;
        lock (cards)
            foreach (var dir in homes.Select(h => Path.Combine(h, "claude-code-sessions")).Where(Directory.Exists).SelectMany(Directory.GetDirectories).SelectMany(Directory.GetDirectories))
            {
                var files = new DirectoryInfo(dir).GetFiles("local_*.json"); if (files.Length == 0) continue;
                foreach (var f in files)
                {
                    Card c; long stamp = f.LastWriteTimeUtc.Ticks ^ f.Length; if (cards.TryGetValue(f.FullName, out c) && c.Stamp == stamp) continue;
                    try { var d = js.DeserializeObject(Whole(f.FullName)) as Dictionary<string, object>; cards[f.FullName] = new Card { Stamp = stamp, Said = Sift(d), Last = When(d) }; }
                    catch (IOException) { }                      // 正好在换新的：先用上回读到的
                    catch (Exception) { cards[f.FullName] = new Card { Stamp = stamp }; }
                }
                // 登录过几个账号，就有几个文件夹：只要最近动过的那个
                long at = files.Max(f => f.LastWriteTimeUtc.Ticks); if (at < top) continue; top = at;
                best = files.Where(f => cards.ContainsKey(f.FullName) && cards[f.FullName].Said != null).Select(f => cards[f.FullName]).OrderByDescending(c => c.Last).Select(c => c.Said).ToList();
            }
        return js.Serialize(best);
    }

    // 开着的时候让客户端照样能换掉这份文件，不挡它
    static string Whole(string file) { using (var r = new StreamReader(new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete), Utf8)) return r.ReadToEnd(); }

    static Dictionary<string, object> Sift(Dictionary<string, object> d)
    {
        object v; Func<Dictionary<string, object>, string, object> get = (o, k) => o != null && o.TryGetValue(k, out v) ? v : null;
        var from = get(d, "spawnedFrom") as Dictionary<string, object>;
        if (!(get(d, "sessionId") is string)) return null; bool apart = true.Equals(get(d, "lineageDetached"));      // apart：你在客户端里把它移到了顶层
        // 挂在谁下面，照客户端侧边栏的规矩：她自己开出来的，听开出它的；别的先听你手动挂的，再看从谁分出来的、从谁那儿点开的
        object born = apart ? null : get(from, "sessionId"), up = (true.Equals(get(from, "sideSession")) ? born : null) ?? get(d, "displayParentSessionId") ?? (apart ? null : get(d, "forkedFromSessionId")) ?? born;
        var r = new Dictionary<string, object> { { "app", get(d, "sessionId") }, { "id", get(d, "cliSessionId") }, { "from", up } };
        // 归档了的、侧聊：牌子上不摆，只给编号，免得还在跑的冒出来。开在 SSH、WSL 里的也不摆：小模组在那一头，找不到这个窗口，永远连不上
        if (true.Equals(get(d, "isArchived")) || get(d, "sshConfig") != null || get(d, "wslConfig") != null || get(from, "btw") != null && !apart) r["hide"] = true; else { r["title"] = get(d, "title"); r["root"] = get(d, "cwd"); }
        return r;
    }

    // 排先后用的时刻，和客户端侧边栏一样：最近一轮开始或做完的时候。最近一条消息的时刻（lastActivityAt）一直在变，两个会话同时跑会来回换位置
    static long When(Dictionary<string, object> d) { object v; foreach (var k in new[] { "lastTurnEdgeAt", "lastActivityAt", "createdAt" }) if (d != null && d.TryGetValue(k, out v) && v != null) return Convert.ToInt64(v); return 0; }

    // 请客户端把那个会话翻到前面。用的是客户端自己认的网址，和它"复制链接"给的一样。只认会话编号的样子，别的一概不开
    static void Visit(HttpListenerResponse res, string id)
    {
        if (!Regex.IsMatch(id, @"\Alocal_[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\z")) { res.StatusCode = 404; return; }
        using (Process.Start(new ProcessStartInfo("claude://claude.ai/epitaxy/" + id) { UseShellExecute = true })) { }
    }

    // ---- 小模组。客户端每次新开会话，都会把它设置夹的 skills 里那些带 plugin.json 的文件夹载进去：放进去就是装，删掉就是卸 ----

    static string Setup()
    {
        string dir = (Environment.GetEnvironmentVariable("CLAUDE_CONFIG_DIR") ?? "").Trim(' ', '"');              // 有人把设置夹搬了家，就照搬过的那个
        return dir == "" ? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".claude") : dir;
    }

    // 这个文件夹里是第几版的小模组。没有、读不了、不是我们的，都是 null
    static Version ModIn(string dir)
    {
        try
        {
            string s = File.ReadAllText(Path.Combine(dir, ".claude-plugin", "plugin.json"), Utf8);
            return Regex.IsMatch(s, "\"name\"\\s*:\\s*\"" + Mod + "\"") ? new Version(Regex.Match(s, "\"version\"\\s*:\\s*\"(\\d+\\.\\d+\\.\\d+)").Groups[1].Value) : null;
        }
        catch { return null; }
    }

    // none 没装；old 装的是旧的；ok 装好了；other 那儿有个同名的文件夹，不是我们的；gone 我们自己这份不见了（没解压全）
    static string ModNow(out string at, out Version ours)
    {
        at = Path.Combine(Setup(), "skills", Mod); ours = ModIn(Path.Combine(root, Mod));
        var have = ModIn(at);
        if (have == null && Directory.Exists(at) && Directory.EnumerateFileSystemEntries(at).Any()) return "other";
        return have != null && (ours == null || have >= ours) ? "ok" : ours == null ? "gone" : have == null ? "none" : "old";
    }

    static void ModState(HttpListenerResponse res)
    {
        string at; Version ours; string now = ModNow(out at, out ours);
        Send(res, "application/json", Utf8.GetBytes("{\"state\":\"" + now + "\",\"at\":\"" + at.Replace("\\", "\\\\") + "\",\"claude\":" + (Directory.Exists(Setup()) ? "true" : "false") + "}"));
    }

    // 玩家点了"装上"才走到这里。只动这一个文件夹，那儿要是别人的东西，不碰。
    // 新的先在 skills 外面放齐，旧的整个挪出来，再换进去：不在 skills 里留半份（带着 plugin.json 的文件夹，客户端都会当真）。
    // 挪不动的，是有会话正开着、盯着里面，或者 skills 指到别的盘上去了：退回原样，改成一个个盖过去
    static void PutMod()
    {
        string at; Version ours; string now = ModNow(out at, out ours);
        if (now != "none" && now != "old") return;
        string from = Path.Combine(root, Mod), fresh = Path.Combine(Setup(), Mod + ".new"), was = Path.Combine(Setup(), Mod + ".old");
        var dirs = new[] { "hooks", "types" };
        var files = dirs.SelectMany(d => Within(from, d)).Concat(new[] { "README.md", "README.zh-CN.md", ".claude-plugin\\plugin.json" }).ToArray();      // plugin.json 排最后：第几版看它，别的都齐了它才换
        Drop(fresh); Drop(was); Directory.CreateDirectory(Path.GetDirectoryName(at)); Lay(from, fresh, files);
        for (int n = 0; n < 10; n++)
            try { if (Directory.Exists(at)) { if (Directory.Exists(was)) Directory.Delete(at); else Directory.Move(at, was); } Directory.Move(fresh, at); Drop(was); return; }
            catch (Exception) { Thread.Sleep(100); }                                       // 正好有人在看里面，等一下
        if (!Directory.Exists(at) && Directory.Exists(was)) try { Directory.Move(was, at); } catch (Exception) { }
        Drop(fresh); Lay(from, at, files);
        foreach (var f in dirs.SelectMany(d => Within(at, d)).Except(files)) File.Delete(Path.Combine(at, f));      // 旧版才有的
    }
    static IEnumerable<string> Within(string at, string dir) { return Directory.GetFiles(Path.Combine(at, dir)).Select(f => dir + "\\" + Path.GetFileName(f)).ToArray(); }
    static void Lay(string from, string to, string[] files)
    {
        foreach (var file in files)
        {
            string one = Path.Combine(to, file); Directory.CreateDirectory(Path.GetDirectoryName(one));
            if (File.Exists(one)) File.SetAttributes(one, FileAttributes.Normal);
            File.WriteAllBytes(one, File.ReadAllBytes(Path.Combine(from, file)));          // 只搬内容：整个文件复制的话，"从网上下载来的"那个记号也会跟过去
        }
    }
    static void Drop(string dir)
    {
        try
        {
            if (!Directory.Exists(dir)) return;
            if ((File.GetAttributes(dir) & FileAttributes.ReparsePoint) != 0) { Directory.Delete(dir); return; }      // 是个指到别处的链接：只拆链接，不碰那头的东西
            foreach (var f in Directory.GetFiles(dir, "*", SearchOption.AllDirectories)) File.SetAttributes(f, FileAttributes.Normal);
            Directory.Delete(dir, true);
        }
        catch (Exception) { }
    }

    static void ShowMod() { string at; Version ours; ModNow(out at, out ours); if (Directory.Exists(at)) Pick(at); }

    // 客户端是商店版的程序，它往"本地应用数据"里写的文件，Windows 会悄悄挪到它自己的一间小屋里。照原路径找不到，就去那里找
    static string Tucked(string path)
    {
        string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData) + "\\";
        if (!path.StartsWith(local, StringComparison.OrdinalIgnoreCase)) return null;
        string rest = path.Substring(local.Length), packs = Path.Combine(local, "Packages");
        if (!Directory.Exists(packs)) return null;
        return Directory.GetDirectories(packs, "*laude*").Select(d => Path.Combine(d, "LocalCache", "Local", rest)).FirstOrDefault(File.Exists);
    }
}
