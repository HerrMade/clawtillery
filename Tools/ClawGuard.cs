using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

namespace Clawtillery
{
    sealed class GuardException : Exception
    {
        internal GuardException(string message) : base(message) { }
    }

    sealed class StopException : Exception
    {
    }

    static class ClawGuard
    {
        internal const string GenericFailure = "Das Internetspiel konnte nicht sicher gestartet werden.";

        static int Main(string[] args)
        {
            try
            {
                Native.IsolateStandardHandles();
                if (args.Length == 2 && args[0] == ShieldGuard.Switch) return ShieldGuard.Dispatch(args[1]);
                if (args.Length != 1) throw new GuardException("Ung\u00fcltiger Aufruf.");
                if (args[0] == "--recover") return Recover();
                if (args[0] == "--check")
                {
                    // Local read-only preflight. Never start, recover or reconfigure a tunnel here.
                    if (ShieldGuard.Pending)
                        throw new GuardException("Schutz wird noch verwaltet. Bitte vorherigen Raum schliessen und Shields Up pruefen.");
                    TunnelHost.CheckAvailable();
                    if (!Native.Independent())
                        throw new GuardException("Schutzhelfer nicht unabh\u00e4ngig. Spiel direkt im Windows-Explorer starten.");
                    Output.Line("OK");
                    return 0;
                }
                int port;
                if (!Ports.TryParse(args[0], out port)) throw new GuardException("Ung\u00fcltiger Port.");
                return new TunnelHost(port).Run();
            }
            catch (GuardException error) { return Output.Fail(error.Message); }
            catch { return Output.Fail(GenericFailure); }
        }

        static int Recover()
        {
            for (int i = 0; i < 12; ++i)
            {
                if (i > 0) Thread.Sleep(i <= 3 ? 1500 : 4000);
                if (ShieldGuard.RecoverPending()) return 0;
            }
            return Output.Fail("Shields Up konnte nicht wiederhergestellt werden. Bitte Tailscale pr\u00fcfen.");
        }
    }

    static class Output
    {
        internal static void Line(string text)
        {
            byte[] bytes = new UTF8Encoding(false).GetBytes(text + "\n");
            Stream stream = Console.OpenStandardOutput();
            stream.Write(bytes, 0, bytes.Length);
            stream.Flush();
        }

        internal static int Fail(string reason)
        {
            try { Line("FAIL " + reason); }
            catch { }
            return 1;
        }
    }

    static class Ports
    {
        internal static bool TryParse(string text, out int port)
        {
            return Int32.TryParse(text, NumberStyles.None, CultureInfo.InvariantCulture, out port) &&
                port > 0 && port <= 65535;
        }
    }

    sealed class TunnelHost
    {
        const int PublicPort = 8443;
        readonly int port;
        readonly string target;
        readonly ManualResetEvent stop = new ManualResetEvent(false);
        Process parent;
        Process tunnel;
        ShieldGuard guard;

        internal TunnelHost(int localPort)
        {
            port = localPort;
            target = "http://127.0.0.1:" + localPort.ToString(CultureInfo.InvariantCulture);
        }

        internal int Run()
        {
            if (!Console.IsInputRedirected || !Console.IsOutputRedirected)
                throw new GuardException("Ung\u00fcltiger Aufruf.");
            string failure = null;
            try
            {
                parent = Native.OpenParent();
                WatchInput();
                CheckParent();
                string name = Prepare();
                Open(name);
                Output.Line("READY " + name);
                while (!stop.WaitOne(250)) CheckRunning();
            }
            catch (StopException) { }
            catch (GuardException error) { failure = error.Message; }
            catch { failure = ClawGuard.GenericFailure; }
            if (!Close()) failure = "Tailscale-Schutz wurde nicht best\u00e4tigt. Bitte Shields Up pr\u00fcfen.";
            return failure == null ? 0 : Output.Fail(failure);
        }

        void WatchInput()
        {
            var thread = new Thread(delegate()
            {
                try
                {
                    Stream input = Console.OpenStandardInput();
                    var buffer = new byte[256];
                    while (input.Read(buffer, 0, buffer.Length) > 0) { }
                }
                catch { }
                finally { stop.Set(); }
            });
            thread.IsBackground = true;
            thread.Start();
        }

        void CheckParent()
        {
            string folder = Path.GetDirectoryName(Native.CurrentImage());
            string image = Native.Image(parent);
            bool expected = Native.SamePath(image, Path.Combine(folder, "node", "node.exe")) ||
                Native.SamePath(image, Path.Combine(folder, "node.exe"));
            if (!expected || !Native.IsSigned(image))
                throw new GuardException("Aufruf nur durch den Clawtillery-Spielserver erlaubt.");
        }

        void CheckOwner()
        {
            if (stop.WaitOne(0) || parent.HasExited) throw new StopException();
            if (!Native.OwnsLoopback(port, parent.Id))
                throw new GuardException("Der lokale Spielserver ist nicht erreichbar.");
        }

        void CheckRunning()
        {
            CheckOwner();
            if (guard == null || !guard.Alive)
                throw new GuardException("Der Tailscale-Schutzhelfer wurde beendet.");
            if (tunnel == null || tunnel.HasExited)
                throw new GuardException("Tailscale Funnel wurde beendet.");
        }

        string Prepare()
        {
            CheckOwner();
            return CheckAvailable(CheckOwner);
        }

        internal static string CheckAvailable(Action checkOwner = null)
        {
            if (!Tailscale.Installed) throw new GuardException("Tailscale fehlt. Bitte auf dem Host installieren und anmelden.");
            var status = Tailscale.Parse(Tailscale.Read("status --json --peers=false"));
            string name = Tailscale.FunnelName(status, PublicPort);
            if (checkOwner != null) checkOwner();
            if (!Tailscale.IsFree()) throw new GuardException(Tailscale.SharedMessage);
            if (checkOwner != null) checkOwner();
            return name;
        }

        void Open(string name)
        {
            guard = new ShieldGuard();
            guard.Arm(CheckOwner);
            CheckOwner();
            Native.BindChildren();
            tunnel = Tailscale.StartFunnel(PublicPort, target);
            if (!Native.IsBound(tunnel))
            {
                CheckRunning();
                throw new GuardException("Funnel konnte nicht sicher an das Spiel gebunden werden.");
            }
            string endpoint = name + ":" + PublicPort.ToString(CultureInfo.InvariantCulture);
            var clock = Stopwatch.StartNew();
            while (!Tailscale.Matches(Tailscale.Config(), endpoint, target))
            {
                CheckRunning();
                if (clock.ElapsedMilliseconds > 25000)
                    throw new GuardException("Tailscale Funnel wurde nicht rechtzeitig bereit.");
                stop.WaitOne(300);
            }
            if (!ShieldGuard.Shields(false))
                throw new GuardException("Tailscale-Schutz konnte nicht sicher umgeschaltet werden.");
            CheckRunning();
        }

        bool Close()
        {
            if (tunnel != null)
            {
                try { if (!tunnel.HasExited) tunnel.Kill(); }
                catch { }
                try { tunnel.WaitForExit(5000); }
                catch { }
                tunnel.Dispose();
                tunnel = null;
            }
            bool safe = guard == null || guard.Release();
            if (parent != null)
            {
                parent.Dispose();
                parent = null;
            }
            return safe;
        }
    }

    sealed class ShieldGuard
    {
        internal const string Switch = "--watch-internet";
        const string LockName = @"Global\Clawtillery.Internet.v1";
        static readonly string Marker = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "Clawtillery", "shields-pending-v1");
        readonly string token = Guid.NewGuid().ToString("N");
        Process helper;

        internal bool Alive { get { return helper != null && !helper.HasExited; } }

        internal static bool Pending { get { return File.Exists(Marker); } }

        static bool Take(Mutex lease, int wait = 0)
        {
            try { return lease.WaitOne(wait); }
            catch (AbandonedMutexException) { return true; }
        }

        internal static bool Shields(bool value)
        {
            object current;
            var prefs = Tailscale.Parse(Tailscale.Read("debug prefs"));
            return prefs != null && prefs.TryGetValue("ShieldsUp", out current) &&
                current is bool && (bool)current == value;
        }

        static bool Protect()
        {
            try
            {
                Tailscale.Read("set --shields-up=true");
                if (!Shields(true)) return false;
                File.Delete(Marker);
                return true;
            }
            catch { return false; }
        }

        internal static bool RecoverPending()
        {
            if (!File.Exists(Marker)) return true;
            try
            {
                using (var lease = new Mutex(false, LockName))
                {
                    if (!Take(lease)) return true;
                    try { return !File.Exists(Marker) || Protect(); }
                    finally { lease.ReleaseMutex(); }
                }
            }
            catch { return false; }
        }

        internal static int Dispatch(string ownerText)
        {
            try
            {
                int id;
                if (!Int32.TryParse(ownerText, NumberStyles.None, CultureInfo.InvariantCulture, out id) ||
                    !Console.IsInputRedirected || !Console.IsOutputRedirected) return 1;
                using (var owner = Native.OpenParent())
                using (var lease = new Mutex(false, LockName))
                {
                    if (owner.Id != id || !Native.SamePath(Native.Image(owner), Native.CurrentImage())) return 1;
                    string nonce = Console.ReadLine();
                    Guid parsed;
                    if (!Guid.TryParseExact(nonce, "N", out parsed) || owner.HasExited) return 1;
                    if (!Native.Independent()) { Output.Line("bound"); return 1; }
                    if (!Take(lease, 2500)) { Output.Line("busy"); return 1; }
                    try { return Watch(owner, nonce) ? 0 : 1; }
                    finally { lease.ReleaseMutex(); }
                }
            }
            catch { return 1; }
        }

        static bool Watch(Process owner, string nonce)
        {
            if (File.Exists(Marker) && !Protect()) { Output.Line("pending"); return false; }
            if (!Tailscale.IsFree()) { Output.Line("shared"); return false; }
            Directory.CreateDirectory(Path.GetDirectoryName(Marker));
            using (var file = new FileStream(Marker, FileMode.CreateNew, FileAccess.Write, FileShare.Read))
            {
                byte[] bytes = Encoding.ASCII.GetBytes(nonce);
                file.Write(bytes, 0, bytes.Length);
                file.Flush(true);
            }
            bool restored = false;
            try { Hold(owner, nonce); }
            finally
            {
                restored = Restore();
                if (!restored) WarnIfUnprotected();
            }
            return restored;
        }

        [DllImport("user32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
        static extern int MessageBoxW(IntPtr window, string text, string title, uint flags);

        static void WarnIfUnprotected()
        {
            // The game can be gone already. Report a failed recovery independently,
            // after releasing the lease so the next game can still repair the state.
            var alert = new Thread(delegate()
            {
                try
                {
                    if (Pending && Environment.UserInteractive)
                        MessageBoxW(IntPtr.Zero,
                            "Clawtillery konnte Shields Up nicht best\u00e4tigen. Bitte in Tailscale Shields Up aktivieren und den Funnel-Status pr\u00fcfen.",
                            "Clawtillery - Tailscale", 0x30);
                }
                catch { }
            });
            alert.IsBackground = false;
            alert.Start();
        }

        // UI-only signal scoped to this room and Windows session. Never use this
        // signal to authorize a guest, skip recovery, or change Tailscale state.
        internal static EventWaitHandle MarkHosting(string nonce)
        {
            return new EventWaitHandle(true, EventResetMode.ManualReset,
                @"Local\Clawtillery.Internet.Hosting.v1." + nonce);
        }

        static void Hold(Process owner, string nonce)
        {
            if (owner.HasExited) return;
            Tailscale.Read("set --shields-up=false");
            if (!Shields(false)) return;
            using (var hosting = MarkHosting(nonce))
            {
                Output.Line("ready");
                var done = Task.Run(() => Console.ReadLine());
                while (!done.IsCompleted && !owner.WaitForExit(200)) { }
            }
        }

        static bool Restore()
        {
            for (int i = 0; i < 36; ++i)
            {
                if (Protect()) return true;
                Thread.Sleep(i < 6 ? 400 : 4000);
            }
            return false;
        }

        internal void Arm(Action check)
        {
            using (var self = Process.GetCurrentProcess())
            {
                string image = Native.Image(self);
                helper = Process.Start(new ProcessStartInfo(image,
                    Switch + " " + self.Id.ToString(CultureInfo.InvariantCulture)) {
                    UseShellExecute = false, CreateNoWindow = true, RedirectStandardInput = true,
                    RedirectStandardOutput = true, RedirectStandardError = true,
                    WorkingDirectory = Path.GetDirectoryName(image)
                });
            }
            helper.BeginErrorReadLine();
            byte[] line = Encoding.ASCII.GetBytes(token + "\n");
            Stream input = helper.StandardInput.BaseStream;
            input.Write(line, 0, line.Length);
            input.Flush();
            var response = helper.StandardOutput.ReadLineAsync();
            var clock = Stopwatch.StartNew();
            while (!response.Wait(200))
            {
                check();
                if (clock.ElapsedMilliseconds > 25000)
                    throw new GuardException("Schutzpr\u00fcfung hat zu lange gedauert.");
            }
            string reply = response.Result;
            if (reply == "busy") throw new GuardException("Es l\u00e4uft bereits ein Internetspiel.");
            if (reply == "shared") throw new GuardException(Tailscale.SharedMessage);
            if (reply == "pending")
                throw new GuardException("Shields Up konnte nicht wiederhergestellt werden. Bitte Tailscale pr\u00fcfen.");
            if (reply == "bound")
                throw new GuardException("Der Tailscale-Schutzhelfer kann hier nicht unabh\u00e4ngig laufen.");
            if (reply != "ready" || !Alive)
                throw new GuardException("Tailscale-Schutz konnte nicht sicher umgeschaltet werden.");
        }

        bool OwnsMarker()
        {
            return File.Exists(Marker) && File.ReadAllText(Marker) == token;
        }

        internal bool Release()
        {
            if (helper == null) return true;
            try
            {
                try { helper.StandardInput.Close(); }
                catch { }
                if (!helper.WaitForExit(8000)) return false;
                for (int i = 0; i < 3; ++i)
                {
                    if (!OwnsMarker()) return true;
                    if (RecoverPending() && !OwnsMarker()) return true;
                    Thread.Sleep(500);
                }
                return false;
            }
            catch { return false; }
            finally
            {
                helper.Dispose();
                helper = null;
            }
        }
    }

    static class Tailscale
    {
        internal const string SharedMessage =
            "Eine bestehende Tailscale-Freigabe ist aktiv. Sie bleibt unver\u00e4ndert.";
        const string PortCapability = "https://tailscale.com/cap/funnel-ports?";
        static readonly string Exe = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Tailscale", "tailscale.exe");
        static readonly Regex DnsName = new Regex(
            @"\A(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.){2,}ts\.net\z", RegexOptions.CultureInvariant);

        internal static bool Installed { get { return File.Exists(Exe); } }

        static ProcessStartInfo Command(string args)
        {
            return new ProcessStartInfo(Exe, args) {
                UseShellExecute = false, CreateNoWindow = true,
                RedirectStandardError = true, RedirectStandardOutput = true, RedirectStandardInput = true,
                StandardOutputEncoding = Encoding.UTF8,
                WorkingDirectory = Path.GetDirectoryName(Exe)
            };
        }

        internal static string Read(string args)
        {
            using (var process = Process.Start(Command(args)))
            {
                process.BeginErrorReadLine();
                var output = process.StandardOutput.ReadToEndAsync();
                if (!process.WaitForExit(5500))
                {
                    try { process.Kill(); }
                    catch { }
                    throw new GuardException("Tailscale antwortet nicht.");
                }
                if (process.ExitCode != 0)
                    throw new GuardException("Tailscale in der Taskleiste verbinden und erneut versuchen.");
                if (!output.Wait(2000)) throw new GuardException("Tailscale antwortet nicht.");
                return output.Result;
            }
        }

        internal static Process StartFunnel(int publicPort, string target)
        {
            var process = Process.Start(Command("funnel --https=" +
                publicPort.ToString(CultureInfo.InvariantCulture) + " " + target));
            process.BeginOutputReadLine();
            process.BeginErrorReadLine();
            return process;
        }

        internal static Dictionary<string, object> Parse(string raw)
        {
            if (String.IsNullOrWhiteSpace(raw)) throw new GuardException("Tailscale antwortet nicht.");
            return new JavaScriptSerializer { MaxJsonLength = 16777216 }.Deserialize<Dictionary<string, object>>(raw);
        }

        internal static Dictionary<string, object> Config()
        {
            return Parse(Read("funnel status --json"));
        }

        internal static bool IsFree()
        {
            var current = Config();
            return current == null || current.Count == 0;
        }

        static Dictionary<string, object> Field(Dictionary<string, object> source, string key)
        {
            object value;
            return source != null && source.TryGetValue(key, out value) ? value as Dictionary<string, object> : null;
        }

        internal static bool Matches(Dictionary<string, object> config, string host, string target)
        {
            var front = Field(config, "Foreground");
            if (front == null) return false;
            foreach (var item in front.Values)
            {
                var game = item as Dictionary<string, object>;
                var allow = Field(game, "AllowFunnel");
                var route = Field(Field(Field(Field(game, "Web"), host), "Handlers"), "/");
                object enabled, proxy;
                if (allow != null && allow.TryGetValue(host, out enabled) && true.Equals(enabled) &&
                    route != null && route.TryGetValue("Proxy", out proxy) &&
                    String.Equals(proxy as string, target, StringComparison.Ordinal)) return true;
            }
            return false;
        }

        internal static string FunnelName(Dictionary<string, object> status, int publicPort)
        {
            object state;
            if (status == null || !status.TryGetValue("BackendState", out state) || !"Running".Equals(state))
                throw new GuardException("Tailscale ist getrennt. In der Taskleiste verbinden und erneut pr\u00fcfen.");
            var self = Field(status, "Self");
            object value;
            if (self == null || !self.TryGetValue("Online", out value) || !true.Equals(value))
                throw new GuardException("Tailscale ist offline. Bitte Verbindung und Anmeldung pr\u00fcfen.");
            string name = self != null && self.TryGetValue("DNSName", out value) ? value as string : null;
            if (name != null && name.EndsWith(".", StringComparison.Ordinal)) name = name.Substring(0, name.Length - 1);
            if (name == null || name.Length > 253 || !DnsName.IsMatch(name))
                throw new GuardException("Tailscale hat keinen g\u00fcltigen DNS-Namen. Bitte MagicDNS pr\u00fcfen.");
            var capabilities = Capabilities(self);
            if (!capabilities.Contains("https"))
                throw new GuardException("HTTPS ist in Tailscale nicht aktiviert.");
            if (!capabilities.Contains("funnel"))
                throw new GuardException("Funnel ist f\u00fcr dieses Ger\u00e4t nicht freigegeben.");
            foreach (string capability in capabilities)
                if (AllowsPort(capability, publicPort)) return name;
            throw new GuardException("Der Funnel-Port ist f\u00fcr dieses Ger\u00e4t nicht freigegeben.");
        }

        static List<string> Capabilities(Dictionary<string, object> self)
        {
            var result = new List<string>();
            var map = Field(self, "CapMap");
            if (map != null) result.AddRange(map.Keys);
            object raw;
            if (self.TryGetValue("Capabilities", out raw))
            {
                var list = raw as IEnumerable;
                if (list != null)
                {
                    foreach (object item in list)
                    {
                        var text = item as string;
                        if (text != null) result.Add(text);
                    }
                }
            }
            return result;
        }

        static bool AllowsPort(string capability, int wanted)
        {
            if (!capability.StartsWith(PortCapability, StringComparison.Ordinal)) return false;
            foreach (string part in capability.Substring(PortCapability.Length).Split('&'))
            {
                if (!part.StartsWith("ports=", StringComparison.Ordinal)) continue;
                foreach (string item in Uri.UnescapeDataString(part.Substring(6)).Split(','))
                {
                    string[] ends = item.Split('-');
                    int first, last;
                    if (ends.Length > 2 || !Ports.TryParse(ends[0], out first)) continue;
                    last = first;
                    if (ends.Length == 2 && !Ports.TryParse(ends[1], out last)) continue;
                    if (first <= wanted && wanted <= last) return true;
                }
            }
            return false;
        }
    }

    static class Native
    {
        const uint KillOnJobClose = 0x2000;
        const int ExtendedLimitClass = 9;
        static IntPtr job = IntPtr.Zero;

        [StructLayout(LayoutKind.Sequential)]
        struct BasicInfo
        {
            public IntPtr exitStatus, environment, affinity, priority, id, parent;
        }

        [StructLayout(LayoutKind.Sequential)]
        struct JobLimits
        {
            public long processTime, jobTime;
            public uint flags;
            public UIntPtr minimumWorkingSet, maximumWorkingSet;
            public uint processLimit;
            public UIntPtr affinity;
            public uint priority, scheduling;
        }

        [StructLayout(LayoutKind.Sequential)]
        struct ExtendedLimits
        {
            public JobLimits basic;
            public ulong io1, io2, io3, io4, io5, io6;
            public UIntPtr processMemory, jobMemory, peakProcessMemory, peakJobMemory;
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        struct TrustFile
        {
            public int size;
            [MarshalAs(UnmanagedType.LPWStr)]
            public string path;
            public IntPtr file, subject;
        }

        [StructLayout(LayoutKind.Sequential)]
        struct TrustData
        {
            public int size;
            public IntPtr policy, sip;
            public int ui, revocation, choice;
            public IntPtr file;
            public int action;
            public IntPtr state, url;
            public int flags, context;
            public IntPtr signature;
        }

        [DllImport("kernel32.dll")]
        static extern IntPtr GetCurrentProcess();
        [DllImport("kernel32.dll")]
        static extern IntPtr GetStdHandle(int id);
        [DllImport("kernel32.dll")]
        static extern bool SetHandleInformation(IntPtr handle, uint mask, uint flags);
        [DllImport("kernel32.dll")]
        static extern bool CloseHandle(IntPtr handle);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
        static extern IntPtr CreateJobObject(IntPtr attributes, string name);
        [DllImport("kernel32.dll")]
        static extern bool SetInformationJobObject(IntPtr handle, int type, ref ExtendedLimits value, int size);
        [DllImport("kernel32.dll")]
        static extern bool QueryInformationJobObject(IntPtr handle, int type, ref ExtendedLimits value, int size, IntPtr used);
        [DllImport("kernel32.dll")]
        static extern bool AssignProcessToJobObject(IntPtr handle, IntPtr process);
        [DllImport("kernel32.dll")]
        static extern bool IsProcessInJob(IntPtr process, IntPtr handle, out bool inside);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
        static extern bool QueryFullProcessImageName(IntPtr process, int flags, StringBuilder name, ref int size);
        [DllImport("ntdll.dll")]
        static extern int NtQueryInformationProcess(IntPtr process, int type, ref BasicInfo value, int size, out int used);
        [DllImport("iphlpapi.dll")]
        static extern uint GetExtendedTcpTable(IntPtr table, ref int size, bool order, int family, int type, int reserved);
        [DllImport("wintrust.dll", ExactSpelling = true)]
        static extern int WinVerifyTrust(IntPtr window, ref Guid action, ref TrustData data);

        internal static void IsolateStandardHandles()
        {
            foreach (int id in new int[] { -10, -11, -12 })
            {
                IntPtr handle = GetStdHandle(id);
                if (handle != IntPtr.Zero && handle != new IntPtr(-1)) SetHandleInformation(handle, 1, 0);
            }
        }

        internal static bool SamePath(string left, string right)
        {
            return String.Equals(left, right, StringComparison.OrdinalIgnoreCase);
        }

        internal static string Image(Process process)
        {
            var name = new StringBuilder(32768);
            int size = name.Capacity;
            if (!QueryFullProcessImageName(process.Handle, 0, name, ref size) || size == 0)
                throw new GuardException("Der aufrufende Prozess konnte nicht gepr\u00fcft werden.");
            return name.ToString();
        }

        internal static string CurrentImage()
        {
            using (var self = Process.GetCurrentProcess()) return Image(self);
        }

        internal static Process OpenParent()
        {
            using (var self = Process.GetCurrentProcess())
            {
                var info = new BasicInfo();
                int used;
                if (NtQueryInformationProcess(self.Handle, 0, ref info, Marshal.SizeOf(typeof(BasicInfo)), out used) != 0)
                    throw new GuardException("Der aufrufende Prozess konnte nicht gepr\u00fcft werden.");
                var parent = Process.GetProcessById(info.parent.ToInt32());
                bool valid = false;
                try
                {
                    valid = parent.Handle != IntPtr.Zero && !parent.HasExited && parent.StartTime <= self.StartTime;
                    if (!valid) throw new GuardException("Der aufrufende Prozess konnte nicht gepr\u00fcft werden.");
                    return parent;
                }
                finally { if (!valid) parent.Dispose(); }
            }
        }

        internal static bool OwnsLoopback(int port, int owner)
        {
            int size = 0;
            GetExtendedTcpTable(IntPtr.Zero, ref size, false, 2, 3, 0);
            for (int attempt = 0; attempt < 5; ++attempt)
            {
                size += 1024;
                IntPtr table = Marshal.AllocHGlobal(size);
                try
                {
                    uint error = GetExtendedTcpTable(table, ref size, false, 2, 3, 0);
                    if (error == 122) continue;
                    if (error != 0) return false;
                    int count = Marshal.ReadInt32(table);
                    bool found = false;
                    for (int i = 0; i < count; ++i)
                    {
                        int row = 4 + i * 24;
                        if (Marshal.ReadInt32(table, row + 4) != 0x0100007F) continue;
                        int raw = Marshal.ReadInt32(table, row + 8);
                        int local = ((raw & 0xFF) << 8) | ((raw >> 8) & 0xFF);
                        if (local != port) continue;
                        if (Marshal.ReadInt32(table, row + 20) != owner) return false;
                        found = true;
                    }
                    return found;
                }
                finally { Marshal.FreeHGlobal(table); }
            }
            return false;
        }

        internal static bool IsSigned(string path)
        {
            var file = new TrustFile();
            file.size = Marshal.SizeOf(typeof(TrustFile));
            file.path = path;
            IntPtr memory = Marshal.AllocHGlobal(file.size);
            try
            {
                Marshal.StructureToPtr(file, memory, false);
                try
                {
                    var data = new TrustData();
                    data.size = Marshal.SizeOf(typeof(TrustData));
                    data.ui = 2;
                    data.choice = 1;
                    data.file = memory;
                    data.flags = 0x10;
                    var action = new Guid("00AAC56B-CD44-11D0-8CC2-00C04FC295EE");
                    return WinVerifyTrust(new IntPtr(-1), ref action, ref data) == 0;
                }
                finally { Marshal.DestroyStructure(memory, typeof(TrustFile)); }
            }
            finally { Marshal.FreeHGlobal(memory); }
        }

        internal static bool Independent()
        {
            bool inside;
            if (!IsProcessInJob(GetCurrentProcess(), IntPtr.Zero, out inside)) return false;
            if (!inside) return true;
            var limits = new ExtendedLimits();
            if (!QueryInformationJobObject(IntPtr.Zero, ExtendedLimitClass, ref limits,
                Marshal.SizeOf(typeof(ExtendedLimits)), IntPtr.Zero)) return false;
            return (limits.basic.flags & KillOnJobClose) == 0;
        }

        internal static void BindChildren()
        {
            if (job != IntPtr.Zero) return;
            IntPtr handle = CreateJobObject(IntPtr.Zero, null);
            var limits = new ExtendedLimits();
            limits.basic.flags = KillOnJobClose;
            if (handle == IntPtr.Zero ||
                !SetInformationJobObject(handle, ExtendedLimitClass, ref limits, Marshal.SizeOf(typeof(ExtendedLimits))) ||
                !AssignProcessToJobObject(handle, GetCurrentProcess()))
            {
                if (handle != IntPtr.Zero) CloseHandle(handle);
                throw new GuardException("Funnel konnte nicht sicher an das Spiel gebunden werden.");
            }
            job = handle;
        }

        internal static bool IsBound(Process process)
        {
            bool inside;
            return job != IntPtr.Zero && IsProcessInJob(process.Handle, job, out inside) && inside;
        }
    }
}
