// ASCII only. The framework compiler may read a file without BOM in the local code page.
using System;
using System.Collections;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

namespace Clawtillery
{
    // Language of the texts for the player, German by default. Set once at the start, never affects behavior.
    internal static class UiText
    {
        internal static bool English;

        internal static string Of(string german, string english) { return English ? english : german; }
    }

    // Checks a ZIP against its signed file list and unpacks it next to the game. Signature, final validation
    // and the swap itself belong to Release.cjs of the installed version, reached through CheckUpdate.cjs.
    // All calls block. Expected failures are InvalidOperationException with a text for the player without paths,
    // a cancelled Prepare throws OperationCanceledException.
    internal static class UpdatePack
    {
        const int Block = 256 * 1024;
        const int MaxFiles = 2048;
        const int MaxManifest = 320 * 1024;
        const int MaxDirectory = 4 * 1024 * 1024;
        const int MaxPathLength = 247;
        const int HelperPatience = 90000;
        const long MaxZip = 2L * 1024 * 1024 * 1024 + 64 * 1024 * 1024;
        const string Top = "Clawtillery/";
        const string ManifestName = "Clawtillery.release";

        static string NoPackage
        {
            get
            {
                return UiText.Of("Das ist kein vollständiges Clawtillery-Paket. Bitte Clawtillery-Win64.zip erneut laden.",
                    "This is not a complete Clawtillery package. Please download Clawtillery-Win64.zip again.");
            }
        }
        static string Foreign
        {
            get
            {
                return UiText.Of("Der Inhalt der ZIP passt nicht zur signierten Dateiliste. Bitte Clawtillery-Win64.zip erneut laden.",
                    "The contents of the ZIP do not match the signed file list. Please download Clawtillery-Win64.zip again.");
            }
        }
        static string Damaged
        {
            get
            {
                return UiText.Of("Eine Datei in der ZIP ist beschädigt. Bitte Clawtillery-Win64.zip erneut laden.",
                    "A file in the ZIP is damaged. Please download Clawtillery-Win64.zip again.");
            }
        }
        static string Incomplete
        {
            get
            {
                return UiText.Of("Im Spielordner fehlen Dateien für das Update. Bitte einmalig die vollständige ZIP in einen neuen Ordner entpacken.",
                    "The game folder is missing files needed for the update. Please extract the complete ZIP into a new folder once.");
            }
        }
        static string Silent
        {
            get
            {
                return UiText.Of("Die Updateprüfung im Spielordner hat nicht geantwortet. Bitte erneut versuchen.",
                    "The update check in the game folder did not respond. Please try again.");
            }
        }

        static readonly Regex Id = new Regex(@"\A20[0-9]{6}-[0-9]{6}\z", RegexOptions.CultureInvariant);
        // Every part ends in a visible character other than a dot. Rules out "..", drives and streams.
        static readonly Regex SafeName = new Regex(
            @"\A(?:[A-Za-z0-9._ +()-]*[A-Za-z0-9_+()-]/)*[A-Za-z0-9._ +()-]*[A-Za-z0-9_+()-]\z", RegexOptions.CultureInvariant);
        static readonly string[] Programs = {
            "ClawtilleryUE.exe", @"ClawtilleryUE\Binaries\Win64\ClawtilleryUE-Win64-Shipping.exe",
            @"ClawtilleryUE\runtime\node\node.exe", @"ClawtilleryUE\runtime\ClawGuard.exe"
        };
        static readonly string[] Leftovers = {
            "CLAW_FINISH", "CLAW_UPDATE_NOTE", "CLAW_RESTART_LOW", "CLAW_RESTART_NATIVE", "OPENSSL_CONF", "OPENSSL_MODULES"
        };

        internal static string Local(string root)
        {
            return Guarded(() => Release(Ask(root, Request("t", "local"), null, CancellationToken.None)));
        }

        internal static PreparedUpdate Prepare(string root, string zip, string expected,
            Action<string, int> progress, CancellationToken cancel)
        {
            return Guarded(() => Build(root, zip, expected, new Meter(progress), cancel));
        }

        static PreparedUpdate Build(string root, string zip, string expected, Meter meter, CancellationToken cancel)
        {
            if (expected != null && !Id.IsMatch(expected))
                throw new Problem(UiText.Of("Die angebotene Version hat keine gültige Kennung.", "The offered version does not have a valid ID."));
            meter.Show(UiText.Of("Paket und Signatur werden geprüft …", "Verifying package and signature…"), 0);
            Stage stage = null;
            try
            {
                string version;
                // Without write sharing nobody can exchange the content between check and unpacking.
                using (var file = new FileStream(zip, FileMode.Open, FileAccess.Read, FileShare.Read))
                {
                    Inspect(file);
                    using (var archive = new ZipArchive(file, ZipArchiveMode.Read, true))
                    {
                        Dictionary<string, ZipArchiveEntry> entries = Index(archive);
                        byte[] manifest = ReadManifest(entries);
                        Dictionary<string, object> offer = Ask(root,
                            Request("t", "offer", "manifest", Convert.ToBase64String(manifest)), null, cancel);
                        version = Release(offer);
                        if (expected != null && version != expected)
                            throw new Problem(UiText.Of("Das Paket enthält Version " + version + " statt " + expected + ".",
                                "The package contains version " + version + " instead of " + expected + "."));
                        List<Item> items = Items(offer["files"]);
                        int longest = Match(entries, items);
                        stage = new Stage((string)offer["parent"], longest);
                        Extract(entries, items, manifest, stage, meter, cancel);
                    }
                }
                // Reads everything back from disk with the verifier of the installed version.
                Ask(root, Request("t", "check", "stage", stage.Leaf, "release", version), delegate(int percent)
                {
                    meter.Show(UiText.Of("Alle Dateien werden vor der Installation geprüft …", "Verifying all files before installation…"), 70 + 29 * percent / 100);
                }, cancel);
                cancel.ThrowIfCancellationRequested();
                meter.Show(UiText.Of("Update ist bereit.", "Update is ready."), 100);
                return new PreparedUpdate(root, version, stage);
            }
            catch
            {
                if (stage != null) stage.Remove();
                throw;
            }
        }

        // Refuses while a program of this folder is open, then starts the swap. It waits for this process to end.
        internal static void Start(string root, string leaf, string version)
        {
            foreach (string name in Programs)
            {
                for (int retry = 0; InUse(Path.Combine(root, name)); retry++)
                {
                    if (retry >= 15)
                        throw new Problem(UiText.Of("Clawtillery läuft noch. Bitte alle Spielfenster schließen und die Installation erneut starten.",
                            "Clawtillery is still running. Please close all game windows and start the installation again."), true);
                    Thread.Sleep(200);
                }
            }
            Ask(root, Request("t", "install", "stage", leaf, "release", version), null, CancellationToken.None);
        }

        // Windows refuses to open a running program for writing. Nothing is written here.
        static bool InUse(string file)
        {
            try
            {
                using (new FileStream(file, FileMode.Open, FileAccess.ReadWrite, FileShare.ReadWrite | FileShare.Delete)) return false;
            }
            catch (IOException error) { return (error.HResult & 0xFFFF) == 32; }
            catch (UnauthorizedAccessException) { return false; } // protected, the rename decides
        }

        internal static T Guarded<T>(Func<T> work)
        {
            try { return work(); }
            catch (Problem) { throw; }
            catch (OperationCanceledException) { throw; }
            catch (Exception error) { throw new Problem(Describe(error)); }
        }

        static string Describe(Exception error)
        {
            if (error is InvalidDataException) return NoPackage;
            var native = error as Win32Exception;
            int code = native != null ? native.NativeErrorCode : error.HResult & 0xFFFF;
            if (native != null || error is IOException || error is UnauthorizedAccessException)
            {
                switch (code)
                {
                    case 2: case 3:
                        return UiText.Of("Eine benötigte Datei wurde nicht gefunden. Bitte das Update erneut vorbereiten.",
                            "A required file was not found. Please prepare the update again.");
                    case 5: case 19:
                        return UiText.Of("Windows verweigert den Zugriff. Bitte Ordnerrechte und Virenschutz prüfen.",
                            "Windows denied access. Please check folder permissions and antivirus software.");
                    case 32: case 33:
                        return UiText.Of("Ein anderes Programm sperrt eine benötigte Datei. Bitte erneut versuchen.",
                            "Another program is locking a required file. Please try again.");
                    case 39: case 112:
                        return UiText.Of("Das Laufwerk ist voll.", "The drive is full.");
                    case 23: case 1117:
                        return UiText.Of("Das Laufwerk meldet einen Lese- oder Schreibfehler.", "The drive reported a read or write error.");
                }
            }
            return UiText.Of("Eine Datei ist unvollständig oder nicht lesbar. Bitte erneut versuchen.",
                "A file is incomplete or cannot be read. Please try again.");
        }

        // ---- ZIP ----

        // ZipArchive reads the whole directory at once and hides links and encryption. So look at the raw
        // directory first. The package script writes neither comments nor ZIP64, both are refused.
        static void Inspect(FileStream zip)
        {
            const int Tail = 22;
            if (zip.Length < Tail || zip.Length > MaxZip) throw new Problem(NoPackage);
            byte[] end = ReadAt(zip, zip.Length - Tail, Tail);
            int count = U16(end, 10);
            long size = U32(end, 12), offset = U32(end, 16);
            if (U32(end, 0) != 0x06054b50 || U32(end, 4) != 0 || U16(end, 8) != count || U16(end, 20) != 0 ||
                count < 1 || count > MaxFiles + 1 || size > MaxDirectory || offset + size != zip.Length - Tail)
                throw new Problem(NoPackage);
            byte[] list = ReadAt(zip, offset, (int)size);
            long packed = 0;
            int at = 0;
            for (int i = 0; i < count; ++i)
            {
                if (at + 46 > list.Length || U32(list, at) != 0x02014b50) throw new Problem(NoPackage);
                int flags = U16(list, at + 8), method = U16(list, at + 10);
                uint attributes = U32(list, at + 38), kind = (attributes >> 16) & 0xF000;
                // Encrypted, unknown compression, Unix link or device, Windows directory or reparse point.
                if ((flags & 0x2041) != 0 || (method != 0 && method != 8) || (kind != 0 && kind != 0x8000) || (attributes & 0x410) != 0)
                    throw new Problem(Foreign);
                packed += U32(list, at + 20) + 30L;
                at += 46 + U16(list, at + 28) + U16(list, at + 30) + U16(list, at + 32);
            }
            // More packed data than the file holds means that entries share their content.
            if (at != list.Length || packed > offset) throw new Problem(NoPackage);
            zip.Position = 0;
        }

        // Windows PowerShell writes backslashes, newer versions write slashes.
        static Dictionary<string, ZipArchiveEntry> Index(ZipArchive archive)
        {
            var result = new Dictionary<string, ZipArchiveEntry>(StringComparer.OrdinalIgnoreCase);
            foreach (ZipArchiveEntry entry in archive.Entries)
            {
                string name = entry.FullName.Replace('\\', '/');
                if (!name.StartsWith(Top, StringComparison.Ordinal) || name.EndsWith("/", StringComparison.Ordinal))
                    throw new Problem(Foreign);
                name = name.Substring(Top.Length);
                if (result.ContainsKey(name)) throw new Problem(Foreign);
                result.Add(name, entry);
            }
            return result;
        }

        static ZipArchiveEntry Find(Dictionary<string, ZipArchiveEntry> entries, string name)
        {
            ZipArchiveEntry entry;
            if (!entries.TryGetValue(name, out entry) ||
                !String.Equals(entry.FullName.Replace('\\', '/'), Top + name, StringComparison.Ordinal))
                throw new Problem(Foreign);
            return entry;
        }

        static byte[] ReadManifest(Dictionary<string, ZipArchiveEntry> entries)
        {
            ZipArchiveEntry entry = Find(entries, ManifestName);
            if (entry.Length < 1 || entry.Length > MaxManifest) throw new Problem(NoPackage);
            var data = new byte[(int)entry.Length];
            using (Stream source = entry.Open())
                if (Fill(source, data, data.Length) != data.Length || source.ReadByte() != -1) throw new Problem(NoPackage);
            return data;
        }

        static List<Item> Items(object raw)
        {
            var result = new List<Item>();
            foreach (object line in (IEnumerable)raw)
            {
                var row = (IList)line;
                var digests = new List<string>();
                foreach (object digest in (IEnumerable)row[2]) digests.Add((string)digest);
                var item = new Item((string)row[0], Convert.ToInt64(row[1], CultureInfo.InvariantCulture), digests.ToArray());
                if (!SafeName.IsMatch(item.Name) || item.Size < 0 || item.Digests.Length != (item.Size + Block - 1) / Block)
                    throw new Problem(Silent);
                result.Add(item);
            }
            return result;
        }

        // Exactly the signed files plus the list itself, with the same spelling and size. Returns the longest name.
        static int Match(Dictionary<string, ZipArchiveEntry> entries, List<Item> items)
        {
            if (entries.Count != items.Count + 1) throw new Problem(Foreign);
            int longest = ManifestName.Length;
            foreach (Item item in items)
            {
                ZipArchiveEntry entry = Find(entries, item.Name);
                // .NET Framework Fastest can expand the cooked UE container and PCM tracks by 4-6%.
                // Bound padding separately. The signed expanded length and every block digest stay exact.
                if (entry.Length != item.Size || entry.CompressedLength > item.Size + item.Size / 8 + 4096)
                    throw new Problem(Foreign);
                longest = Math.Max(longest, item.Name.Length);
            }
            return longest;
        }

        // Every block is compared with its signed digest before it is written.
        static void Extract(Dictionary<string, ZipArchiveEntry> entries, List<Item> items, byte[] manifest,
            Stage stage, Meter meter, CancellationToken cancel)
        {
            long total = 0, done = 0;
            foreach (Item item in items) total += item.Size;
            var buffer = new byte[Block];
            using (var sha = new SHA256CryptoServiceProvider())
            {
                foreach (Item item in items)
                {
                    cancel.ThrowIfCancellationRequested();
                    using (Stream source = Find(entries, item.Name).Open())
                    using (FileStream target = stage.Create(item.Name))
                    {
                        long left = item.Size;
                        foreach (string digest in item.Digests)
                        {
                            cancel.ThrowIfCancellationRequested();
                            int count = (int)Math.Min(left, (long)Block);
                            if (Fill(source, buffer, count) != count || Digest(sha, buffer, count) != digest)
                                throw new Problem(Damaged);
                            target.Write(buffer, 0, count);
                            left -= count;
                            done += count;
                            meter.Show(UiText.Of("Dateien werden entpackt und geprüft …", "Extracting and verifying files…"), 2 + (int)(68 * done / total));
                        }
                        // One byte too many is enough to stop a stream that unpacks to more than it declared.
                        if (source.ReadByte() != -1) throw new Problem(Damaged);
                    }
                }
            }
            using (FileStream target = stage.Create(ManifestName)) target.Write(manifest, 0, manifest.Length);
        }

        static string Digest(SHA256 sha, byte[] data, int count)
        {
            return Convert.ToBase64String(sha.ComputeHash(data, 0, count)).TrimEnd('=').Replace('+', '-').Replace('/', '_');
        }

        static int Fill(Stream source, byte[] data, int count)
        {
            int done = 0;
            while (done < count)
            {
                int read = source.Read(data, done, count - done);
                if (read <= 0) break;
                done += read;
            }
            return done;
        }

        static byte[] ReadAt(FileStream source, long at, int count)
        {
            var data = new byte[count];
            source.Position = at;
            if (Fill(source, data, count) != count) throw new Problem(NoPackage);
            return data;
        }

        static int U16(byte[] data, int at) { return data[at] | (data[at + 1] << 8); }

        static uint U32(byte[] data, int at) { return (uint)U16(data, at) | ((uint)U16(data, at + 2) << 16); }

        // ---- Verifier of the installed version ----

        static Dictionary<string, object> Request(params string[] pairs)
        {
            var result = new Dictionary<string, object>();
            for (int i = 0; i < pairs.Length; i += 2) result.Add(pairs[i], pairs[i + 1]);
            return result;
        }

        static string Release(Dictionary<string, object> reply)
        {
            object value;
            string text = reply.TryGetValue("release", out value) ? value as string : null;
            if (text == null || !Id.IsMatch(text)) throw new Problem(Silent);
            return text;
        }

        static JavaScriptSerializer Json()
        {
            return new JavaScriptSerializer { MaxJsonLength = 8 * 1024 * 1024 };
        }

        // The own environment instead of ProcessStartInfo.EnvironmentVariables, which fails when Windows
        // holds the same name in two spellings. The restarted game should not see these values either.
        static void CleanEnvironment()
        {
            foreach (string name in new ArrayList(Environment.GetEnvironmentVariables().Keys))
            {
                if (name.StartsWith("NODE_", StringComparison.OrdinalIgnoreCase) ||
                    Array.IndexOf(Leftovers, name.ToUpperInvariant()) >= 0) Environment.SetEnvironmentVariable(name, null);
            }
        }

        static Dictionary<string, object> Ask(string root, Dictionary<string, object> request,
            Action<int> progress, CancellationToken cancel)
        {
            cancel.ThrowIfCancellationRequested();
            if (String.IsNullOrEmpty(root) || !Path.IsPathRooted(root)) throw new Problem(Incomplete, true);
            string runtime = Path.Combine(root, "ClawtilleryUE", "runtime");
            string node = Path.Combine(runtime, "node", "node.exe"), script = Path.Combine(runtime, "CheckUpdate.cjs");
            if (!File.Exists(node) || !File.Exists(script) || !File.Exists(Path.Combine(runtime, "Release.cjs")))
                throw new Problem(Incomplete, true);
            CleanEnvironment();
            Process process;
            try
            {
                process = Process.Start(new ProcessStartInfo(node, "--no-addons \"" + script + "\"" + (UiText.English ? " --ui-en" : "")) {
                    UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = Environment.SystemDirectory,
                    RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true,
                    StandardOutputEncoding = Encoding.UTF8
                });
            }
            catch (Win32Exception)
            {
                throw new Problem(UiText.Of("Die Updateprüfung im Spielordner lässt sich nicht starten. Bitte den Virenschutz prüfen.",
                    "The update check in the game folder could not be started. Please check your antivirus software."), true);
            }
            using (process)
            {
                try
                {
                    process.BeginErrorReadLine();
                    byte[] line = new UTF8Encoding(false).GetBytes(Json().Serialize(request) + "\n");
                    Stream input = process.StandardInput.BaseStream;
                    input.Write(line, 0, line.Length);
                    input.Flush();
                    return Answer(process.StandardOutput, progress, cancel);
                }
                catch (IOException) { throw new Problem(Silent); }
                finally
                {
                    // The helper ends on its own when its input closes, also after a cancellation. It is never killed.
                    // Waiting releases its files before a cleanup or the swap.
                    try { process.StandardInput.Close(); }
                    catch (IOException) { }
                    process.WaitForExit(10000);
                }
            }
        }

        static Dictionary<string, object> Answer(StreamReader output, Action<int> progress, CancellationToken cancel)
        {
            while (true)
            {
                string line = NextLine(output, cancel);
                var reply = line == null ? null : Json().DeserializeObject(line) as Dictionary<string, object>;
                object value;
                if (reply == null) throw new Problem(Silent);
                if (reply.TryGetValue("error", out value)) throw new Problem(value as string ?? Silent, true);
                if (reply.TryGetValue("ok", out value))
                {
                    var result = value as Dictionary<string, object>;
                    if (result == null) throw new Problem(Silent);
                    return result;
                }
                if (!reply.TryGetValue("progress", out value)) throw new Problem(Silent);
                if (progress != null) progress(Convert.ToInt32(value, CultureInfo.InvariantCulture));
            }
        }

        static string NextLine(StreamReader output, CancellationToken cancel)
        {
            var quiet = Stopwatch.StartNew();
            Task<string> next = output.ReadLineAsync();
            try
            {
                while (!next.Wait(200))
                {
                    cancel.ThrowIfCancellationRequested();
                    if (quiet.ElapsedMilliseconds > HelperPatience)
                        throw new Problem(UiText.Of("Das Laufwerk antwortet seit 90 Sekunden nicht. Bitte erneut versuchen.",
                            "The drive has not responded for 90 seconds. Please try again."));
                }
                return next.Result;
            }
            catch (AggregateException) { throw new Problem(Silent); }
        }

        // ---- Small parts ----

        internal sealed class Problem : InvalidOperationException
        {
            // Certain that nothing was started, so the same step may be repeated.
            internal readonly bool Retry;

            internal Problem(string message, bool retry = false) : base(message) { Retry = retry; }
        }

        sealed class Item
        {
            internal readonly string Name;
            internal readonly long Size;
            internal readonly string[] Digests;

            internal Item(string name, long size, string[] digests)
            {
                Name = name;
                Size = size;
                Digests = digests;
            }
        }

        sealed class Meter
        {
            readonly Action<string, int> target;
            string shown;
            int last = -1;

            internal Meter(Action<string, int> progress) { target = progress; }

            internal void Show(string text, int percent)
            {
                if (target == null || (percent == last && text == shown)) return;
                shown = text;
                last = percent;
                target(text, percent);
            }
        }

        // The new copy next to the game. It remembers what it created itself and never deletes anything else.
        internal sealed class Stage
        {
            const uint NameSurrogate = 0x20000000; // symbolic links and junctions, but not OneDrive placeholders
            readonly List<string> folders = new List<string>();
            readonly List<string> files = new List<string>();
            readonly HashSet<string> known = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            readonly string folder;
            internal readonly string Leaf;

            [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true, SetLastError = true)]
            static extern bool CreateDirectoryW(string path, IntPtr security);
            [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true, SetLastError = true)]
            static extern IntPtr FindFirstFileW(string path, [Out] byte[] data);
            [DllImport("kernel32.dll", ExactSpelling = true)]
            static extern bool FindClose(IntPtr handle);

            internal Stage(string parent, int longestName)
            {
                var random = new byte[12];
                using (var source = new RNGCryptoServiceProvider()) source.GetBytes(random);
                Leaf = ".Claw-new-" + BitConverter.ToString(random).Replace("-", "").ToLowerInvariant();
                folder = Path.Combine(parent, Leaf);
                if (folder.Length + 1 + longestName > MaxPathLength)
                    throw new Problem(UiText.Of("Der Pfad zum Spielordner ist zu lang. Bitte das Spiel in einen kürzeren Ordner verschieben.",
                        "The path to the game folder is too long. Please move the game to a folder with a shorter path."));
                Make(folder);
            }

            // Unlike Directory.CreateDirectory this fails when the folder already exists.
            void Make(string path)
            {
                if (!CreateDirectoryW(path, IntPtr.Zero)) throw new Win32Exception(Marshal.GetLastWin32Error());
                folders.Add(path);
            }

            internal FileStream Create(string name)
            {
                string[] parts = name.Split('/');
                string path = folder;
                for (int i = 0; i + 1 < parts.Length; ++i)
                {
                    path = Path.Combine(path, parts[i]);
                    if (known.Add(path)) Make(path);
                }
                path = Path.Combine(path, parts[parts.Length - 1]);
                var stream = new FileStream(path, FileMode.CreateNew, FileAccess.Write, FileShare.None);
                files.Add(path);
                return stream;
            }

            static bool IsLink(string path)
            {
                var data = new byte[592]; // WIN32_FIND_DATAW, attributes at 0 and reparse tag at 36
                IntPtr handle = FindFirstFileW(path, data);
                if (handle == new IntPtr(-1)) return false;
                FindClose(handle);
                return (U32(data, 0) & (uint)FileAttributes.ReparsePoint) != 0 && (U32(data, 36) & NameSurrogate) != 0;
            }

            // Not recursive. Unexpected files stay, and so does everything if a folder was replaced by a link.
            internal void Remove()
            {
                foreach (string path in folders) if (IsLink(path)) return;
                int patience = 25;
                foreach (string path in files)
                {
                    while (true)
                    {
                        try { File.Delete(path); break; }
                        catch (IOException) { }
                        catch (UnauthorizedAccessException) { }
                        if (patience-- <= 0) break;
                        Thread.Sleep(200);
                    }
                }
                for (int i = folders.Count - 1; i >= 0; --i)
                {
                    try { Directory.Delete(folders[i], false); }
                    catch (IOException) { }
                    catch (UnauthorizedAccessException) { }
                }
            }
        }
    }

    internal sealed class PreparedUpdate : IDisposable
    {
        readonly object gate = new object();
        readonly string root;
        readonly string version;
        readonly UpdatePack.Stage stage;
        bool started, unclear, closed;

        internal PreparedUpdate(string gameRoot, string release, UpdatePack.Stage copy)
        {
            root = gameRoot;
            version = release;
            stage = copy;
        }

        public string Version { get { return version; } }

        // After a normal return the window has to close at once. The swap waits up to a minute for that.
        // After a refusal, such as an open game, the same prepared update can be installed again.
        public void Install()
        {
            lock (gate)
            {
                if (closed || started || unclear)
                    throw new UpdatePack.Problem(UiText.Of("Dieses Update ist nicht mehr bereit. Bitte neu vorbereiten.",
                        "This update is no longer ready. Please prepare it again."));
                // Without an answer the swap may already be waiting. Never start a second one.
                unclear = true;
                try
                {
                    UpdatePack.Guarded(() => { UpdatePack.Start(root, stage.Leaf, version); return true; });
                    started = true;
                }
                catch (UpdatePack.Problem problem)
                {
                    if (problem.Retry) unclear = false;
                    throw;
                }
            }
        }

        // If a swap waits after all, it finds no copy, changes nothing and starts the old version again.
        public void Dispose()
        {
            lock (gate)
            {
                if (closed) return;
                closed = true;
                if (!started) stage.Remove();
            }
        }
    }
}
