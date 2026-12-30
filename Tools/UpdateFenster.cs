// Window and public GitHub lookup of Clawtillery-Update.exe. UpdatePack.cs checks and installs.
// .NET Framework 4.8, C# 5. This file never starts a process and never sends credentials.
using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Globalization;
using System.IO;
using System.Net;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace Clawtillery
{
    internal static class UpdateProgram
    {
        [STAThread]
        static void Main()
        {
            string root = Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location);
            // A working directory inside the game folder would block the later rename.
            WindowNative.LeaveGameFolder();
            // csc.exe writes no target framework, so .NET would fall back to its oldest TLS defaults.
            AppContext.SetSwitch("Switch.System.Net.DontEnableSchUseStrongCrypto", false);
            ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
            WindowNative.UseRealPixels();
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
            UiText.English = UiPreference.English(root);
            Application.ThreadException += delegate(object sender, ThreadExceptionEventArgs e)
            {
                string kind = e.Exception.GetType().Name;
                MessageBox.Show(UiText.Of("Unerwarteter Fehler (" + kind + "). Bitte das Update-Fenster schließen und neu öffnen.",
                    "Unexpected error (" + kind + "). Please close the update window and open it again."),
                    UpdateWindow.Caption, MessageBoxButtons.OK, MessageBoxIcon.Warning);
            };

            bool first;
            Mutex single = null;
            try { single = new Mutex(true, "Local\\Clawtillery-Update-" + Mark(root), out first); }
            catch (UnauthorizedAccessException) { first = false; }
            try
            {
                if (!first)
                {
                    MessageBox.Show(UiText.Of("Das Update-Fenster für diesen Spielordner ist schon geöffnet.", "The update window for this game folder is already open."),
                        UpdateWindow.Caption, MessageBoxButtons.OK, MessageBoxIcon.Information);
                    return;
                }
                using (UpdateWindow window = new UpdateWindow(root)) Application.Run(window);
            }
            finally { if (single != null) single.Dispose(); }
        }

        private static string Mark(string root)
        {
            using (SHA256 sha = new SHA256Cng())
                return GitHubReleases.Hex(sha.ComputeHash(Encoding.UTF8.GetBytes(root.ToUpperInvariant()))).Substring(0, 32);
        }
    }

    // The game keeps its menu language in Clawtillery.json next to the launcher. Only the top-level field
    // counts. A missing, locked, oversized or damaged profile leaves the window German. Nothing is written.
    internal static class UiPreference
    {
        internal const int MaxProfile = 2 * 1024 * 1024; // bytes, within the default limit of JavaScriptSerializer

        internal static bool English(string root)
        {
            try
            {
                string text;
                // Full sharing, so the game can save or replace its profile at any time.
                using (FileStream file = new FileStream(Path.Combine(root, "Clawtillery.json"), FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
                    text = GitHubReleases.ReadText(file, MaxProfile, CancellationToken.None);
                object profile = new JavaScriptSerializer().DeserializeObject(text.TrimStart((char)0xFEFF)); // byte order mark
                return string.Equals(GitHubReleases.Field(profile, "uiLanguage") as string, "en", StringComparison.Ordinal);
            }
            catch (Exception) { return false; } // an optional preference never stops the update
        }
    }

    // A cause the player may read. Never contains paths, addresses or server text.
    internal sealed class GitHubProblem : InvalidOperationException
    {
        internal GitHubProblem(string message) : base(message) { }
    }

    internal sealed class GitHubRelease
    {
        internal readonly string Tag, Build, Sha256;
        internal readonly Version Number;
        internal readonly long Size;
        internal GitHubRelease(string tag, string number, string build, long size, string sha256)
        {
            Tag = tag; Number = new Version(number); Build = build; Size = size; Sha256 = sha256;
        }
    }

    internal static class GitHubReleases
    {
        internal const string Page = "https://github.com/demarc7/clawtillery/releases";
        internal const string Endpoint = "https://api.github.com/repos/demarc7/clawtillery/releases?per_page=100";
        internal const string Asset = "Clawtillery-Win64.zip";
        internal const long MaxZip = 2L * 1024 * 1024 * 1024;
        private const int MaxList = 8 * 1024 * 1024, MaxHops = 4, Patience = 30000;
        internal static readonly CultureInfo German = CultureInfo.GetCultureInfo("de-DE");
        private static readonly DateTime Epoch = new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc);
        private static readonly string[] StorageHosts =
        {
            "release-assets.githubusercontent.com", "objects.githubusercontent.com", "github-releases.githubusercontent.com"
        };
        private static readonly Regex TagShape = new Regex(
            @"\Av((?:0|[1-9][0-9]{0,4})\.(?:0|[1-9][0-9]{0,4})\.(?:0|[1-9][0-9]{0,4}))-(20[0-9]{6}-[0-9]{6})\z", RegexOptions.CultureInvariant);
        private static readonly Regex DigestShape = new Regex(@"\Asha256:([0-9a-fA-F]{64})\z", RegexOptions.CultureInvariant);

        internal static GitHubRelease Newest(CancellationToken user)
        {
            return Guard(user, TimeSpan.FromSeconds(75), UiText.Of("GitHub hat zu lange für die Antwort gebraucht. Bitte später erneut versuchen.",
                "GitHub took too long to respond. Please try again later."), ReadList);
        }

        internal static void Download(GitHubRelease release, string path, Action<string, int> progress, CancellationToken user)
        {
            Guard(user, TimeSpan.FromHours(4), UiText.Of("Der Download hat länger als vier Stunden gedauert und wurde beendet.",
                "The download took longer than four hours and was stopped."),
                token => Transfer(release, path, progress, token));
        }

        private static GitHubRelease ReadList(CancellationToken token)
        {
            // A public mirror of the release metadata supports players sharing an API rate limit.
            // Neither source selects an arbitrary URL or changes signature verification.
            try { return ReadListAt(Endpoint, "application/vnd.github+json", token); }
            catch (Exception e)
            {
                if (!(e is WebException || e is IOException || e is GitHubProblem)) throw;
                token.ThrowIfCancellationRequested();
                try
                {
                    return ReadListAt("https://raw.githubusercontent.com/demarc7/clawtillery/main/updates/windows.json",
                        "application/json", token);
                }
                catch (Exception second)
                {
                    token.ThrowIfCancellationRequested();
                    if (!(second is WebException || second is IOException || second is GitHubProblem)) throw;
                }
                throw;
            }
        }

        private static GitHubRelease ReadListAt(string url, string accept, CancellationToken token)
        {
            HttpWebRequest request = Ask(new Uri(url), accept);
            request.Timeout = request.ReadWriteTimeout = 8500;
            using (token.Register(request.Abort))
            using (HttpWebResponse answer = Send(request))
            {
                if (answer.StatusCode != HttpStatusCode.OK || answer.ContentLength > MaxList)
                    throw new GitHubProblem(UiText.Of("GitHub hat unerwartet geantwortet. Bitte später erneut versuchen.",
                        "GitHub sent an unexpected response. Please try again later."));
                using (Stream body = answer.GetResponseStream()) return Pick(ReadText(body, MaxList, token));
            }
        }

        // Every hop is checked here. The automatic redirects of .NET stay off.
        private static bool Transfer(GitHubRelease release, string path, Action<string, int> progress, CancellationToken token)
        {
            Uri address = new Uri(Page + "/download/" + release.Tag + "/" + Asset);
            for (int hop = 0; ; hop++)
            {
                HttpWebRequest request = Ask(address, "application/octet-stream");
                using (token.Register(request.Abort))
                using (HttpWebResponse answer = Send(request))
                {
                    int code = (int)answer.StatusCode;
                    if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308)
                    {
                        if (hop >= MaxHops)
                            throw new GitHubProblem(UiText.Of("Der Download wurde zu oft weitergeleitet und deshalb beendet.", "The download was redirected too many times and was stopped."));
                        address = Follow(address, answer.Headers[HttpResponseHeader.Location]);
                        continue;
                    }
                    if (code != 200)
                        throw new GitHubProblem(UiText.Of("GitHub hat den Download unerwartet beantwortet. Bitte später erneut versuchen.",
                            "GitHub sent an unexpected response to the download. Please try again later."));
                    if (answer.ContentLength >= 0 && answer.ContentLength != release.Size)
                        throw new GitHubProblem(UiText.Of("Die Größe der Datei passt nicht zur Veröffentlichung. Bitte neu nach Updates suchen.",
                            "The file size does not match the release. Please check for updates again."));
                    using (Stream body = answer.GetResponseStream())
                    {
                        try { Save(body, release, path, progress, token); }
                        catch { request.Abort(); throw; } // closing alone could keep reading the rest
                    }
                    return true;
                }
            }
        }

        private static void Save(Stream body, GitHubRelease release, string path, Action<string, int> progress, CancellationToken token)
        {
            Stopwatch clock = Stopwatch.StartNew();
            long shown = -1000;
            FileStream file;
            try { file = new FileStream(path, FileMode.CreateNew, FileAccess.Write, FileShare.None, 65536); }
            catch (IOException e) { throw Disk(e); }
            catch (UnauthorizedAccessException e) { throw Disk(e); }
            using (file)
            {
                Copy(body, file, release.Size, release.Sha256, delegate(long done)
                {
                    long now = clock.ElapsedMilliseconds;
                    if (now - shown < 150 && done < release.Size) return;
                    shown = now;
                    progress(Pace(done, release.Size, clock.Elapsed.TotalSeconds), (int)(done * 100 / release.Size));
                }, token);
            }
        }

        // Writes exactly the announced number of bytes, or fails.
        internal static void Copy(Stream source, Stream target, long size, string sha256, Action<long> moved, CancellationToken token)
        {
            if (size <= 0 || size > MaxZip)
                throw new GitHubProblem(UiText.Of("Die Datei ist größer als erlaubt und wird nicht geladen.", "The file is larger than allowed and will not be downloaded."));
            byte[] buffer = new byte[128 * 1024];
            long total = 0;
            using (SHA256 sha = new SHA256Cng())
            {
                for (; ; )
                {
                    token.ThrowIfCancellationRequested();
                    int count = source.Read(buffer, 0, buffer.Length);
                    if (count <= 0) break;
                    if (total + count > size)
                        throw new GitHubProblem(UiText.Of("GitHub hat mehr Daten geliefert als angekündigt. Der Download wurde verworfen.",
                            "GitHub sent more data than announced. The download was discarded."));
                    sha.TransformBlock(buffer, 0, count, null, 0);
                    try { target.Write(buffer, 0, count); }
                    catch (IOException e) { throw Disk(e); }
                    total += count;
                    moved(total);
                }
                try { target.Flush(); }
                catch (IOException e) { throw Disk(e); }
                if (total != size)
                    throw new GitHubProblem(UiText.Of("Der Download ist unvollständig angekommen. Bitte erneut versuchen.", "The download arrived incomplete. Please try again."));
                sha.TransformFinalBlock(buffer, 0, 0);
                if (sha256 != null && !string.Equals(Hex(sha.Hash), sha256, StringComparison.OrdinalIgnoreCase))
                    throw new GitHubProblem(UiText.Of("Die Prüfsumme des Downloads stimmt nicht. Die Datei wurde verworfen.",
                        "The checksum of the download does not match. The file was discarded."));
            }
        }

        internal static Uri Follow(Uri current, string location)
        {
            Uri next;
            if (string.IsNullOrEmpty(location) || location.Length > 8192 || !Uri.TryCreate(current, location, out next) || !Trusted(next))
                throw new GitHubProblem(UiText.Of("Der Download sollte an eine unbekannte Adresse gehen und wurde deshalb beendet.",
                    "The download was redirected to an unknown address and was stopped."));
            return next;
        }

        private static bool Trusted(Uri address)
        {
            if (address.Scheme != Uri.UriSchemeHttps || address.Port != 443 || address.UserInfo.Length != 0) return false;
            foreach (string host in StorageHosts)
                if (string.Equals(address.Host, host, StringComparison.OrdinalIgnoreCase)) return true;
            return string.Equals(address.Host, "github.com", StringComparison.OrdinalIgnoreCase)
                && address.AbsolutePath.StartsWith("/demarc7/clawtillery/", StringComparison.OrdinalIgnoreCase);
        }

        // Takes only tag, size and digest from the list. Addresses inside the answer are never used.
        internal static GitHubRelease Pick(string json)
        {
            IList list = null;
            try
            {
                JavaScriptSerializer reader = new JavaScriptSerializer();
                reader.MaxJsonLength = MaxList;
                reader.RecursionLimit = 40;
                list = reader.DeserializeObject(json) as IList;
            }
            catch (ArgumentException) { }
            catch (InvalidOperationException) { }
            if (list == null)
                throw new GitHubProblem(UiText.Of("Die Antwort von GitHub ist nicht lesbar. Bitte später erneut versuchen.",
                    "The response from GitHub could not be read. Please try again later."));
            GitHubRelease best = null;
            foreach (object item in list)
            {
                GitHubRelease next = Judge(item);
                if (next == null) continue;
                int order = best == null ? 1 : string.CompareOrdinal(next.Build, best.Build);
                if (order > 0 || (order == 0 && next.Number > best.Number)) best = next;
            }
            if (best == null)
                throw new GitHubProblem(UiText.Of("Bei GitHub ist im Moment keine passende Version veröffentlicht.", "There is no suitable version on GitHub right now."));
            return best;
        }

        private static GitHubRelease Judge(object item)
        {
            object draft = Field(item, "draft");
            string tag = Field(item, "tag_name") as string;
            IList assets = Field(item, "assets") as IList;
            if (!(draft is bool) || (bool)draft || tag == null || assets == null) return null;
            Match shape = TagShape.Match(tag);
            DateTime when;
            if (!shape.Success || !ReadBuild(shape.Groups[2].Value, out when)) return null;
            object only = null;
            foreach (object entry in assets)
            {
                if (!string.Equals(Field(entry, "name") as string, Asset, StringComparison.Ordinal)) continue;
                if (only != null) return null;
                only = entry;
            }
            if (only == null || !string.Equals(Field(only, "state") as string, "uploaded", StringComparison.Ordinal)) return null;
            object raw = Field(only, "size");
            long size = 0;
            if (raw is int) size = (int)raw;
            else if (raw is long) size = (long)raw;
            if (size <= 0 || size > MaxZip) return null;
            // GitHub leaves the digest empty for old uploads. The signed file list is checked in any case.
            string digest = Field(only, "digest") as string, sha256 = null;
            if (digest != null && digest.StartsWith("sha256:", StringComparison.OrdinalIgnoreCase))
            {
                Match hash = DigestShape.Match(digest);
                if (!hash.Success) return null;
                sha256 = hash.Groups[1].Value;
            }
            return new GitHubRelease(tag, shape.Groups[1].Value, shape.Groups[2].Value, size, sha256);
        }

        internal static object Field(object item, string name)
        {
            IDictionary<string, object> map = item as IDictionary<string, object>;
            object value;
            return map != null && map.TryGetValue(name, out value) ? value : null;
        }

        private static bool ReadBuild(string build, out DateTime when)
        {
            return DateTime.TryParseExact(build, "yyyyMMdd-HHmmss", CultureInfo.InvariantCulture, DateTimeStyles.None, out when);
        }

        internal static string Spoken(string build)
        {
            DateTime when;
            if (!ReadBuild(build, out when)) return build;
            return UiText.Of(when.ToString("dd.MM.yyyy, HH:mm", CultureInfo.InvariantCulture) + " Uhr", when.ToString("d MMM yyyy, HH:mm", CultureInfo.InvariantCulture));
        }

        private static CultureInfo Numbers { get { return UiText.English ? CultureInfo.InvariantCulture : German; } }

        internal static string Megabytes(long bytes)
        {
            return (bytes / 1048576.0).ToString("N0", Numbers) + " MB";
        }

        internal static string Pace(long done, long size, double seconds)
        {
            string text = Megabytes(done) + UiText.Of(" von ", " of ") + Megabytes(size);
            if (seconds < 3 || done <= 0) return text;
            double rate = done / seconds, left = (size - done) / rate;
            text += "  ·  " + (rate / 1048576).ToString("N1", Numbers) + " MB/s";
            if (left < 1) return text;
            if (left < 60) return text + "  ·  " + UiText.Of("noch unter einer Minute", "less than a minute left");
            string minutes = Math.Ceiling(left / 60).ToString("N0", Numbers);
            return text + "  ·  " + UiText.Of("noch etwa " + minutes + " Minuten", "about " + minutes + " min left");
        }

        internal static string Hex(byte[] bytes)
        {
            StringBuilder text = new StringBuilder(bytes.Length * 2);
            foreach (byte b in bytes) text.Append(b.ToString("x2", CultureInfo.InvariantCulture));
            return text.ToString();
        }

        internal static string ReadText(Stream source, int limit, CancellationToken token)
        {
            using (MemoryStream all = new MemoryStream())
            {
                byte[] buffer = new byte[32768];
                for (; ; )
                {
                    token.ThrowIfCancellationRequested();
                    int count = source.Read(buffer, 0, buffer.Length);
                    if (count <= 0) break;
                    if (all.Length + count > limit)
                        throw new GitHubProblem(UiText.Of("Die Antwort von GitHub ist ungewöhnlich groß und wurde verworfen.",
                            "The response from GitHub is unusually large and was discarded."));
                    all.Write(buffer, 0, count);
                }
                return Encoding.UTF8.GetString(all.ToArray());
            }
        }

        private static HttpWebRequest Ask(Uri address, string accept)
        {
            HttpWebRequest request = (HttpWebRequest)WebRequest.Create(address);
            request.Method = "GET";
            request.UserAgent = "Clawtillery-Update";
            request.Accept = accept;
            request.AllowAutoRedirect = false;
            request.UseDefaultCredentials = false;
            request.PreAuthenticate = false;
            request.Timeout = Patience;
            request.ReadWriteTimeout = Patience;
            return request;
        }

        private static HttpWebResponse Send(HttpWebRequest request)
        {
            try { return (HttpWebResponse)request.GetResponse(); }
            catch (WebException e)
            {
                HttpWebResponse answer = e.Response as HttpWebResponse;
                if (answer == null) throw;
                using (answer)
                    throw new GitHubProblem(Refusal((int)answer.StatusCode, answer.Headers["X-RateLimit-Remaining"], answer.Headers["X-RateLimit-Reset"], DateTime.UtcNow));
            }
        }

        internal static string Refusal(int code, string left, string reset, DateTime now)
        {
            if (code == 429 || (code == 403 && left == "0"))
            {
                string wait = UiText.Of("später", "later");
                long stamp;
                if (long.TryParse(reset, NumberStyles.None, CultureInfo.InvariantCulture, out stamp))
                {
                    int minutes = (int)Math.Max(1, Math.Min(60, Math.Ceiling((stamp - (now - Epoch).TotalSeconds) / 60)));
                    wait = minutes == 1 ? UiText.Of("in etwa einer Minute", "in about a minute")
                        : UiText.Of("in etwa " + minutes + " Minuten", "in about " + minutes + " minutes");
                }
                return UiText.Of("GitHub nimmt aus deinem Netz gerade keine weiteren Anfragen an. Bitte " + wait + " erneut versuchen.",
                    "GitHub is not accepting any more requests from your network right now. Please try again " + wait + ".");
            }
            if (code == 404)
                return UiText.Of("Diese Veröffentlichung ist bei GitHub gerade nicht erreichbar. Bitte später erneut versuchen.",
                    "This release is not available on GitHub right now. Please try again later.");
            if (code == 407)
                return UiText.Of("Der Proxy in deinem Netz verlangt eine Anmeldung. Dieses Fenster fragt keine Zugangsdaten ab. Nimm bitte die ZIP aus dem Browser.",
                    "The proxy on your network requires a sign-in. This window never asks for credentials. Please download the ZIP in your browser instead.");
            if (code >= 500)
                return UiText.Of("GitHub hat gerade eine Störung. Bitte später erneut versuchen.", "GitHub is having problems right now. Please try again later.");
            return UiText.Of("GitHub hat die Anfrage abgelehnt (" + code + "). Bitte später erneut versuchen.",
                "GitHub refused the request (" + code + "). Please try again later.");
        }

        // Tells a click on cancel, an elapsed time limit and a real fault apart.
        private static T Guard<T>(CancellationToken user, TimeSpan limit, string late, Func<CancellationToken, T> work)
        {
            using (CancellationTokenSource clock = CancellationTokenSource.CreateLinkedTokenSource(user))
            {
                clock.CancelAfter(limit);
                try { return work(clock.Token); }
                catch (Exception e)
                {
                    if (user.IsCancellationRequested) throw new OperationCanceledException(user);
                    if (e is GitHubProblem) throw;
                    if (clock.IsCancellationRequested) throw new GitHubProblem(late);
                    throw new GitHubProblem(Explain(e));
                }
            }
        }

        private static string Explain(Exception e)
        {
            WebException web = e as WebException;
            if (web != null)
            {
                switch (web.Status)
                {
                    case WebExceptionStatus.NameResolutionFailure:
                    case WebExceptionStatus.ProxyNameResolutionFailure:
                    case WebExceptionStatus.ConnectFailure:
                        return UiText.Of("Keine Verbindung zu GitHub. Bitte Internetverbindung und Firewall prüfen.",
                            "Could not connect to GitHub. Please check your internet connection and firewall.");
                    case WebExceptionStatus.Timeout:
                        return UiText.Of("GitHub hat zu lange für die Antwort gebraucht. Bitte erneut versuchen.",
                            "GitHub took too long to respond. Please try again.");
                    case WebExceptionStatus.TrustFailure:
                    case WebExceptionStatus.SecureChannelFailure:
                        return UiText.Of("Windows konnte die sichere Verbindung zu GitHub nicht bestätigen. Bitte Datum und Uhrzeit prüfen.",
                            "Windows could not verify the secure connection to GitHub. Please check your date and time.");
                }
            }
            return UiText.Of("Die Verbindung zu GitHub wurde unterbrochen. Bitte erneut versuchen.",
                "The connection to GitHub was interrupted. Please try again.");
        }

        private static GitHubProblem Disk(Exception e)
        {
            int code = e.HResult & 0xFFFF; // ERROR_DISK_FULL, ERROR_HANDLE_DISK_FULL
            return new GitHubProblem(code == 112 || code == 39
                ? UiText.Of("Das Laufwerk mit dem Windows-Ordner Temp ist voll.", "The drive with the Windows Temp folder is full.")
                : UiText.Of("Der Download ließ sich im Windows-Ordner Temp nicht speichern. Bitte Ordnerrechte und Virenschutz prüfen.",
                    "The download could not be saved in the Windows Temp folder. Please check folder permissions and antivirus software."));
        }
    }

    // One private folder in Temp per download. Only this name and this single file are ever removed.
    internal sealed class DownloadFolder : IDisposable
    {
        private const string Prefix = "Clawtillery-Download-";
        private const long Reserve = 64L * 1024 * 1024;
        private static readonly Regex Shape = new Regex(@"\AClawtillery-Download-[0-9a-f]{32}\z", RegexOptions.CultureInvariant);
        private readonly string folder;
        internal readonly string ZipPath;

        internal DownloadFolder(long size)
        {
            string temp = Path.GetTempPath();
            long free = Free(temp);
            if (free < size + Reserve)
            {
                string need = GitHubReleases.Megabytes(size + Reserve), rest = GitHubReleases.Megabytes(free);
                throw new GitHubProblem(UiText.Of("Im Windows-Ordner Temp ist zu wenig Platz. Nötig sind " + need + ", frei sind " + rest + ".",
                    "There is not enough space in the Windows Temp folder. " + need + " required, " + rest + " free."));
            }
            folder = Path.Combine(temp, Prefix + Guid.NewGuid().ToString("N"));
            ZipPath = Path.Combine(folder, GitHubReleases.Asset);
            try { Directory.CreateDirectory(folder); }
            catch (IOException) { throw Denied(); }
            catch (UnauthorizedAccessException) { throw Denied(); }
        }

        public void Dispose() { Remove(folder, 15); }

        private static GitHubProblem Denied()
        {
            return new GitHubProblem(UiText.Of("Der Windows-Ordner Temp ist nicht beschreibbar. Bitte Ordnerrechte und Virenschutz prüfen.",
                "The Windows Temp folder is not writable. Please check folder permissions and antivirus software."));
        }

        private static long Free(string temp)
        {
            try { return new DriveInfo(Path.GetPathRoot(Path.GetFullPath(temp))).AvailableFreeSpace; }
            catch (ArgumentException) { return long.MaxValue; } // a network path has no drive letter
            catch (IOException) { return long.MaxValue; }
            catch (UnauthorizedAccessException) { return long.MaxValue; }
        }

        // A virus scanner may still hold the file for a moment.
        private static void Remove(string path, int tries)
        {
            for (int i = 0; i < tries; i++)
            {
                if (i > 0) Thread.Sleep(200);
                try
                {
                    File.Delete(Path.Combine(path, GitHubReleases.Asset));
                    Directory.Delete(path, false);
                    return;
                }
                catch (DirectoryNotFoundException) { return; }
                catch (IOException) { }
                catch (UnauthorizedAccessException) { }
            }
        }

        // Leftovers of a crash or power cut. A running download is never a day old.
        internal static void Sweep(DateTime now)
        {
            try
            {
                foreach (string path in Directory.GetDirectories(Path.GetTempPath(), Prefix + "*"))
                {
                    DirectoryInfo info = new DirectoryInfo(path);
                    if (Shape.IsMatch(info.Name) && (info.Attributes & FileAttributes.ReparsePoint) == 0 && now - info.CreationTimeUtc > TimeSpan.FromDays(1))
                        Remove(path, 1);
                }
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }
    }

    // Only looks. The player closes the game, this program never does.
    internal static class GameWatch
    {
        internal static string Unknown
        {
            get
            {
                return UiText.Of("Windows verrät gerade nicht, ob das Spiel geschlossen ist. Der nächste Versuch läuft.",
                    "Windows can't tell right now whether the game is closed. Trying again.");
            }
        }
        private static string Game
        {
            get
            {
                return UiText.Of("Clawtillery läuft noch. Bitte beende es selbst, danach wird „Jetzt installieren“ frei.",
                    "Clawtillery is still running. Please close it yourself to unlock “Install now”.");
            }
        }
        private static string Helper
        {
            get
            {
                return UiText.Of("Aus dem Spielordner läuft noch ein Hilfsprogramm. Nach dem Ende des Spiels schließt es sich meist von selbst.",
                    "A helper program is still running from the game folder. It usually closes by itself after the game ends.");
            }
        }

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern IntPtr OpenProcess(uint access, [MarshalAs(UnmanagedType.Bool)] bool inherit, int id);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool QueryFullProcessImageName(IntPtr process, uint flags, StringBuilder name, ref uint size);
        [DllImport("kernel32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool CloseHandle(IntPtr handle);

        // Null once nothing runs from the game folder any more, otherwise a line for the player.
        internal static string Blocker(string root)
        {
            int self;
            using (Process me = Process.GetCurrentProcess()) self = me.Id;
            // The own image path has the same spelling Windows reports for the game.
            string own = ImagePath(self), first = Folder(root), second = own == null ? first : Folder(Path.GetDirectoryName(own));
            bool helper = false;
            foreach (Process process in Process.GetProcesses())
            {
                using (process)
                {
                    if (process.Id == self) continue;
                    bool game = process.ProcessName.StartsWith("ClawtilleryUE", StringComparison.OrdinalIgnoreCase);
                    string path = ImagePath(process.Id);
                    bool here = path == null ? game
                        : path.StartsWith(first, StringComparison.OrdinalIgnoreCase) || path.StartsWith(second, StringComparison.OrdinalIgnoreCase);
                    if (here && game) return Game;
                    helper |= here;
                }
            }
            return helper ? Helper : null;
        }

        private static string Folder(string path) { return path.TrimEnd('\\') + "\\"; }

        private static string ImagePath(int id)
        {
            IntPtr handle = OpenProcess(0x1000, false, id); // PROCESS_QUERY_LIMITED_INFORMATION
            if (handle == IntPtr.Zero) return null;
            try
            {
                StringBuilder name = new StringBuilder(2048);
                uint size = (uint)name.Capacity;
                return QueryFullProcessImageName(handle, 0, name, ref size) ? name.ToString() : null;
            }
            finally { CloseHandle(handle); }
        }
    }

    internal static class WindowNative
    {
        [StructLayout(LayoutKind.Sequential)]
        internal struct Box { public int Left, Top, Right, Bottom; }

        [DllImport("user32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool SetProcessDpiAwarenessContext(IntPtr context);
        [DllImport("user32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool SetProcessDPIAware();
        [DllImport("user32.dll")]
        private static extern uint GetDpiForWindow(IntPtr window);
        [DllImport("user32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        internal static extern bool DestroyIcon(IntPtr icon);
        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int size);

        internal static void LeaveGameFolder() { Environment.CurrentDirectory = Environment.SystemDirectory; }

        // Fails harmlessly when the manifest has already chosen a mode.
        internal static void UseRealPixels()
        {
            try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } // per monitor, version 2
            catch (EntryPointNotFoundException) { SetProcessDPIAware(); }
        }

        internal static float Scale(Control window)
        {
            try
            {
                uint dpi = GetDpiForWindow(window.Handle);
                if (dpi > 0) return dpi / 96f;
            }
            catch (EntryPointNotFoundException) { }
            using (Graphics g = window.CreateGraphics()) return g.DpiX / 96f;
        }

        internal static void DarkTitle(IntPtr window)
        {
            int on = 1;
            try { DwmSetWindowAttribute(window, 20, ref on, 4); }
            catch (DllNotFoundException) { }
            catch (EntryPointNotFoundException) { }
        }
    }

    // Harbour at night. Windows high contrast replaces every colour.
    internal static class HarborPalette
    {
        internal static readonly bool Plain = SystemInformation.HighContrast;
        internal static readonly Color Night = Choose(SystemColors.Window, 10, 32, 40);
        internal static readonly Color Card = Choose(SystemColors.Window, 16, 47, 57);
        internal static readonly Color Edge = Choose(SystemColors.WindowText, 48, 92, 103);
        internal static readonly Color Lift = Choose(SystemColors.Window, 26, 68, 80);
        internal static readonly Color Text = Choose(SystemColors.WindowText, 247, 242, 230);
        internal static readonly Color Soft = Choose(SystemColors.WindowText, 188, 208, 210);
        internal static readonly Color Gold = Choose(SystemColors.Highlight, 242, 184, 75);
        internal static readonly Color GoldHot = Choose(SystemColors.Highlight, 255, 206, 112);
        internal static readonly Color GoldDown = Choose(SystemColors.Highlight, 214, 156, 52);
        internal static readonly Color Ink = Choose(SystemColors.HighlightText, 24, 22, 12);
        internal static readonly Color Link = Choose(SystemColors.WindowText, 246, 204, 124);
        internal static readonly Color Idle = Choose(SystemColors.Window, 30, 64, 74);
        internal static readonly Color IdleText = Choose(SystemColors.GrayText, 156, 182, 186);
        internal static readonly Color Track = Choose(SystemColors.Window, 7, 23, 30);
        internal static readonly Color Coral = Choose(SystemColors.WindowText, 255, 160, 134);
        internal static readonly Color Mint = Choose(SystemColors.WindowText, 138, 224, 190);

        private static Color Choose(Color system, int r, int g, int b) { return Plain ? system : Color.FromArgb(r, g, b); }
    }

    internal static class HarborDraw
    {
        internal static GraphicsPath Round(RectangleF box, float radius)
        {
            GraphicsPath path = new GraphicsPath();
            float d = Math.Min(radius * 2, Math.Min(box.Width, box.Height));
            if (d < 1) { path.AddRectangle(box); return path; }
            path.AddArc(box.X, box.Y, d, d, 180, 90);
            path.AddArc(box.Right - d, box.Y, d, d, 270, 90);
            path.AddArc(box.Right - d, box.Bottom - d, d, d, 0, 90);
            path.AddArc(box.X, box.Bottom - d, d, d, 90, 90);
            path.CloseFigure();
            return path;
        }

        internal static void Panel(Graphics g, RectangleF box, float radius, Color fill, Color edge, float line)
        {
            if (box.Width <= 0 || box.Height <= 0) return;
            using (GraphicsPath path = Round(box, radius))
            using (SolidBrush brush = new SolidBrush(fill))
            using (Pen pen = new Pen(edge, line))
            {
                g.FillPath(brush, path);
                g.DrawPath(pen, path);
            }
        }

        internal static Font MakeFont(float size, FontStyle style, params string[] names)
        {
            foreach (string name in names)
            {
                try
                {
                    FontFamily family = new FontFamily(name);
                    if (family.IsStyleAvailable(style)) return new Font(family, size, style, GraphicsUnit.Pixel);
                }
                catch (ArgumentException) { } // not installed
            }
            return new Font(SystemFonts.MessageBoxFont.FontFamily, size, FontStyle.Regular, GraphicsUnit.Pixel);
        }
    }

    // The harbour cat looks through a porthole, one eye closed, one ear nicked. Drawn on a 100 x 100 grid.
    internal static class CatBadge
    {
        internal static void Draw(Graphics g, RectangleF box)
        {
            GraphicsState before = g.Save();
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.TranslateTransform(box.X, box.Y);
            g.ScaleTransform(box.Width / 100f, box.Height / 100f);
            GraphicsState grid = g.Save();
            using (GraphicsPath glass = new GraphicsPath())
            using (SolidBrush sea = new SolidBrush(Color.FromArgb(24, 88, 100)))
            using (SolidBrush moon = new SolidBrush(Color.FromArgb(255, 226, 160)))
            using (SolidBrush fur = new SolidBrush(Color.FromArgb(9, 30, 38)))
            using (SolidBrush inner = new SolidBrush(Color.FromArgb(196, 118, 98)))
            using (SolidBrush scarf = new SolidBrush(Color.FromArgb(226, 98, 74)))
            using (SolidBrush eye = new SolidBrush(Color.FromArgb(250, 196, 84)))
            using (Pen wink = new Pen(Color.FromArgb(250, 196, 84), 2.4f))
            using (Pen hair = new Pen(Color.FromArgb(247, 242, 230), 1.1f))
            {
                wink.StartCap = wink.EndCap = hair.StartCap = hair.EndCap = LineCap.Round;
                glass.AddEllipse(9, 9, 82, 82);
                g.FillPath(sea, glass);
                g.SetClip(glass, CombineMode.Intersect);
                g.FillEllipse(moon, 17, 13, 66, 66);
                using (GraphicsPath body = new GraphicsPath())
                {
                    body.AddBezier(18, 101, 24, 82, 34, 74, 50, 74);
                    body.AddBezier(50, 74, 66, 74, 76, 82, 82, 101);
                    body.CloseFigure();
                    g.FillPath(fur, body);
                }
                g.FillPolygon(fur, new[] { new PointF(28, 58), new PointF(26, 25), new PointF(47, 42) });
                g.FillPolygon(fur, new[] { new PointF(72, 58), new PointF(74.5f, 40), new PointF(70.5f, 35), new PointF(74, 25), new PointF(53, 42) });
                g.FillPolygon(inner, new[] { new PointF(31, 46), new PointF(30, 33), new PointF(39, 41) });
                g.FillPolygon(inner, new[] { new PointF(69, 46), new PointF(69, 37), new PointF(61, 41) });
                g.FillEllipse(fur, 26.5f, 37, 47, 40);
                g.FillPolygon(scarf, new[] { new PointF(33, 75), new PointF(67, 75), new PointF(58, 82), new PointF(50, 92), new PointF(42, 82) });
                using (GraphicsPath open = new GraphicsPath())
                {
                    open.AddBezier(33.5f, 56, 36, 49, 43, 49, 46.5f, 57);
                    open.AddBezier(46.5f, 57, 43, 62, 37, 62, 33.5f, 56);
                    g.FillPath(eye, open);
                }
                g.FillEllipse(fur, 38.8f, 51.2f, 3, 9);
                g.DrawArc(wink, 54, 53.5f, 12, 8, 200, 140);
                g.FillPolygon(inner, new[] { new PointF(47.2f, 62), new PointF(52.8f, 62), new PointF(50, 65.4f) });
                g.DrawArc(hair, 44.4f, 63.4f, 5.6f, 5, 15, 140);
                g.DrawArc(hair, 50, 63.4f, 5.6f, 5, 25, 140);
                g.DrawLine(hair, 34, 64, 20, 61);
                g.DrawLine(hair, 34.5f, 67, 21, 69);
                g.DrawLine(hair, 66, 64, 80, 61);
                g.DrawLine(hair, 65.5f, 67, 79, 69);
            }
            g.Restore(grid); // drops the clip, the ring covers its hard edge
            using (Pen ring = new Pen(Color.FromArgb(242, 184, 75), 9f))
            using (Pen rim = new Pen(Color.FromArgb(150, 100, 28), 1.4f))
            using (SolidBrush rivet = new SolidBrush(Color.FromArgb(120, 78, 20)))
            {
                g.DrawEllipse(ring, 6, 6, 88, 88);
                g.DrawEllipse(rim, 10.5f, 10.5f, 79, 79);
                for (int i = 0; i < 8; i++)
                {
                    double turn = Math.PI * (i + 0.5) / 4;
                    g.FillEllipse(rivet, 48.3f + 44 * (float)Math.Cos(turn), 48.3f + 44 * (float)Math.Sin(turn), 3.4f, 3.4f);
                }
            }
            g.Restore(before);
        }
    }

    // Header with the drawn harbour, the badge, the name and the installed version.
    internal sealed class HarborScene : Control
    {
        private static readonly int[] Stacks = { 1, 2, 3, 2, 0, 1, 3, 2, 1, 0, 2, 3, 1, 2 };
        internal float Factor = 1f;
        internal int Inset;
        internal Font WordFont;
        private string installed = "";

        internal HarborScene()
        {
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            SetStyle(ControlStyles.Selectable, false);
            TabStop = false;
            AccessibleRole = AccessibleRole.StaticText;
        }

        internal string Installed
        {
            set { installed = value; AccessibleName = "Clawtillery Updates. " + value; Invalidate(); }
        }

        protected override void OnPaintBackground(PaintEventArgs e) { }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            int w = ClientSize.Width, h = ClientSize.Height;
            g.Clear(HarborPalette.Night);
            if (w < 2 || h < 2 || WordFont == null) return;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            if (!HarborPalette.Plain) DrawHarbor(g, w, h);

            float mark = Math.Min(h * 0.76f, 132 * Factor);
            CatBadge.Draw(g, new RectangleF(Inset, (h - mark) / 2f, mark, mark));
            const TextFormatFlags flags = TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix | TextFormatFlags.SingleLine;
            Size open = new Size(int.MaxValue, int.MaxValue);
            Size word = TextRenderer.MeasureText(g, "Clawtillery", WordFont, open, flags);
            Size line = TextRenderer.MeasureText(g, "Version", Font, open, flags);
            int x = (int)(Inset + mark + 22 * Factor), y = (h - word.Height - line.Height - (int)(4 * Factor)) / 2;
            TextRenderer.DrawText(g, "Clawtillery", WordFont, new Point(x, y), HarborPalette.Text, flags);
            TextRenderer.DrawText(g, "Updates", WordFont, new Point(x + word.Width + (int)(12 * Factor), y), HarborPalette.Link, flags);
            TextRenderer.DrawText(g, installed, Font, new Rectangle(x, y + word.Height + (int)(4 * Factor), Math.Max(1, w - x - (int)(12 * Factor)), line.Height),
                HarborPalette.Text, flags | TextFormatFlags.EndEllipsis);
        }

        private void DrawHarbor(Graphics g, int w, int h)
        {
            float s = Factor, horizon = h * 0.74f;
            using (LinearGradientBrush sky = new LinearGradientBrush(new RectangleF(0, -1, w, horizon + 3), Color.FromArgb(5, 18, 26), Color.FromArgb(21, 80, 92), LinearGradientMode.Vertical))
                g.FillRectangle(sky, 0, 0, w, horizon + 1);

            Random fixedSky = new Random(77); // same stars every time
            for (int i = 0; i < 46; i++)
            {
                float x = (float)fixedSky.NextDouble() * w, y = (float)fixedSky.NextDouble() * horizon * 0.72f, size = (1 + (float)fixedSky.NextDouble()) * s;
                using (SolidBrush star = new SolidBrush(Color.FromArgb(50 + fixedSky.Next(120), 247, 242, 230))) g.FillEllipse(star, x, y, size, size);
            }

            float moonX = w * 0.77f, moonY = h * 0.30f, r = Math.Min(h * 0.17f, 36 * s), glow = r * 3.4f;
            using (GraphicsPath halo = new GraphicsPath())
            {
                halo.AddEllipse(moonX - glow, moonY - glow, glow * 2, glow * 2);
                using (PathGradientBrush light = new PathGradientBrush(halo))
                {
                    light.CenterColor = Color.FromArgb(105, 255, 214, 130);
                    light.SurroundColors = new[] { Color.FromArgb(0, 255, 214, 130) };
                    g.FillPath(light, halo);
                }
            }
            using (SolidBrush moon = new SolidBrush(Color.FromArgb(255, 228, 166))) g.FillEllipse(moon, moonX - r, moonY - r, r * 2, r * 2);
            using (SolidBrush crater = new SolidBrush(Color.FromArgb(46, 176, 120, 40)))
            {
                g.FillEllipse(crater, moonX - r * 0.5f, moonY - r * 0.45f, r * 0.42f, r * 0.42f);
                g.FillEllipse(crater, moonX + r * 0.15f, moonY + r * 0.1f, r * 0.55f, r * 0.55f);
            }

            float quay = w * 0.56f, boxW = 27 * s, boxH = Math.Min(9 * s, h * 0.05f);
            Crane(g, w * 0.88f, horizon, h * 0.48f, Color.FromArgb(15, 60, 71));
            Color[] paint = { Color.FromArgb(20, 72, 84), Color.FromArgb(120, 92, 46), Color.FromArgb(28, 92, 104), Color.FromArgb(112, 62, 54) };
            for (int i = 0; quay + (i + 1) * (boxW + 2 * s) < w + boxW; i++)
                for (int level = 0; level < Stacks[i % Stacks.Length]; level++)
                    using (SolidBrush crate = new SolidBrush(paint[(i * 3 + level * 5) % paint.Length]))
                        g.FillRectangle(crate, quay + 8 * s + i * (boxW + 2 * s), horizon - 3 * s - (level + 1) * (boxH + s), boxW, boxH);
            Crane(g, w * 0.67f, horizon, h * 0.62f, Color.FromArgb(7, 30, 38));

            using (LinearGradientBrush sea = new LinearGradientBrush(new RectangleF(0, horizon - 1, w, h - horizon + 3), Color.FromArgb(12, 60, 71), HarborPalette.Night, LinearGradientMode.Vertical))
                g.FillRectangle(sea, 0, horizon, w, h - horizon);
            using (SolidBrush wall = new SolidBrush(Color.FromArgb(6, 25, 32))) g.FillRectangle(wall, quay, horizon - 3 * s, w - quay, 6 * s);
            float depth = h - horizon;
            for (int i = 0; i < 16; i++)
            {
                float x = (float)fixedSky.NextDouble() * w, y = horizon + (0.2f + 0.7f * (float)fixedSky.NextDouble()) * depth, half = (10 + 26 * (float)fixedSky.NextDouble()) * s;
                using (Pen ripple = new Pen(Color.FromArgb(42, 150, 210, 214), s)) g.DrawLine(ripple, x - half, y, x + half, y);
            }
            for (int i = 0; i < 6; i++)
            {
                float y = horizon + 5 * s + (i + 0.5f) * (depth - 6 * s) / 6, half = r * (i % 2 == 0 ? 0.95f : 0.55f) * (1 - i * 0.08f), sway = (float)Math.Sin(i * 1.9) * r * 0.25f;
                using (Pen shine = new Pen(Color.FromArgb(Math.Max(20, 170 - i * 26), 250, 200, 104), 1.6f * s)) g.DrawLine(shine, moonX + sway - half, y, moonX + sway + half, y);
            }
        }

        private static void Crane(Graphics g, float x, float ground, float size, Color color)
        {
            using (Pen steel = new Pen(color, Math.Max(1.5f, size * 0.045f)))
            using (Pen rope = new Pen(color, Math.Max(1f, size * 0.014f)))
            using (SolidBrush fill = new SolidBrush(color))
            using (SolidBrush lamp = new SolidBrush(Color.FromArgb(242, 184, 75)))
            {
                float top = ground - size * 0.62f, mast = x + size * 0.17f, peak = ground - size, hook = x - size * 0.34f, dot = Math.Max(2.5f, size * 0.035f);
                g.DrawLine(steel, x, ground, x + size * 0.06f, top);
                g.DrawLine(steel, x + size * 0.34f, ground, x + size * 0.28f, top);
                g.DrawLine(steel, x + size * 0.03f, ground - size * 0.28f, x + size * 0.31f, ground - size * 0.28f);
                g.DrawLine(steel, x - size * 0.55f, top, x + size * 0.5f, top);
                g.FillRectangle(fill, x + size * 0.2f, top - size * 0.1f, size * 0.2f, size * 0.1f);
                g.DrawLine(steel, mast, top, mast, peak);
                g.DrawLine(rope, mast, peak, x - size * 0.48f, top);
                g.DrawLine(rope, mast, peak, x + size * 0.46f, top);
                g.DrawLine(rope, hook, top, hook, ground - size * 0.38f);
                g.FillRectangle(fill, hook - size * 0.1f, ground - size * 0.38f, size * 0.2f, size * 0.08f);
                g.FillEllipse(lamp, mast - dot / 2, peak - dot / 2, dot, dot);
            }
        }
    }

    // Wrapping text which measures exactly the way it draws.
    internal sealed class HarborText : Control
    {
        private const TextFormatFlags Flags = TextFormatFlags.WordBreak | TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding;

        internal HarborText()
        {
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            SetStyle(ControlStyles.Selectable, false);
            TabStop = false;
            AccessibleRole = AccessibleRole.StaticText;
        }

        internal int Measure(int width) { return Text.Length == 0 ? 0 : Fit(Text, width).Height; }
        internal int Lines(int count) { return Fit("Ag", 1000).Height * count; }
        internal int Natural() { return Fit(Text, 100000).Width + 1; }

        private Size Fit(string text, int width)
        {
            return TextRenderer.MeasureText(text, Font, new Size(Math.Max(1, width), int.MaxValue), Flags);
        }

        protected override void OnTextChanged(EventArgs e) { base.OnTextChanged(e); Invalidate(); }

        protected override void OnPaint(PaintEventArgs e)
        {
            TextRenderer.DrawText(e.Graphics, Text, Font, ClientRectangle, ForeColor, BackColor, Flags);
        }
    }

    internal sealed class HarborButton : Button
    {
        internal float Factor = 1f;
        private readonly bool strong;
        private bool hot, down;

        internal HarborButton(bool strong, string text)
        {
            this.strong = strong;
            SetStyle(ControlStyles.AllPaintingInWmPaint, true);
            Text = text;
            Cursor = Cursors.Hand;
        }

        protected override void OnMouseEnter(EventArgs e) { hot = true; Invalidate(); base.OnMouseEnter(e); }
        protected override void OnMouseLeave(EventArgs e) { hot = down = false; Invalidate(); base.OnMouseLeave(e); }
        protected override void OnMouseDown(MouseEventArgs e) { down = e.Button == MouseButtons.Left; Invalidate(); base.OnMouseDown(e); }
        protected override void OnMouseUp(MouseEventArgs e) { down = false; Invalidate(); base.OnMouseUp(e); }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.Clear(Parent == null ? HarborPalette.Night : Parent.BackColor);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            Color fill, edge, ink;
            if (!Enabled) { fill = HarborPalette.Idle; edge = HarborPalette.Edge; ink = HarborPalette.IdleText; }
            else if (strong) { fill = down ? HarborPalette.GoldDown : hot ? HarborPalette.GoldHot : HarborPalette.Gold; edge = fill; ink = HarborPalette.Ink; }
            else { fill = hot && !down ? HarborPalette.Lift : HarborPalette.Card; edge = hot ? HarborPalette.Gold : HarborPalette.Edge; ink = HarborPalette.Text; }
            HarborDraw.Panel(g, new RectangleF(1, 1, Width - 3, Height - 3), 9 * Factor, fill, edge, Math.Max(1f, 1.4f * Factor));
            if (Focused && ShowFocusCues)
            {
                float inset = 4 * Factor;
                using (GraphicsPath ring = HarborDraw.Round(new RectangleF(1 + inset, 1 + inset, Width - 3 - 2 * inset, Height - 3 - 2 * inset), 6 * Factor))
                using (Pen pen = new Pen(ink, Math.Max(1.5f, 1.8f * Factor))) g.DrawPath(pen, ring);
            }
            TextFormatFlags flags = TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.SingleLine | TextFormatFlags.EndEllipsis;
            if (!ShowKeyboardCues) flags |= TextFormatFlags.HidePrefix;
            TextRenderer.DrawText(g, Text, Font, ClientRectangle, ink, flags);
        }
    }

    internal sealed class HarborCard : Panel
    {
        internal float Factor = 1f;

        internal HarborCard()
        {
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            BackColor = HarborPalette.Card;
        }

        protected override void OnPaintBackground(PaintEventArgs e)
        {
            e.Graphics.Clear(Parent == null ? HarborPalette.Night : Parent.BackColor);
            e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            HarborDraw.Panel(e.Graphics, new RectangleF(0.5f, 0.5f, Width - 2, Height - 2), 14 * Factor, BackColor, HarborPalette.Edge, Math.Max(1f, Factor));
        }
    }

    internal sealed class HarborCanvas : Panel
    {
        internal HarborCanvas() { DoubleBuffered = true; AutoScroll = true; }
    }

    // The three steps, so the player always knows what comes next.
    internal sealed class HarborSteps : Control
    {
        private readonly string[] names = { UiText.Of("Suchen", "Check"), UiText.Of("Laden und prüfen", "Download and verify"), UiText.Of("Installieren", "Install") };
        internal float Factor = 1f;
        private int current = 1;

        internal HarborSteps()
        {
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            SetStyle(ControlStyles.Selectable, false);
            TabStop = false;
            AccessibleRole = AccessibleRole.StaticText;
            Current = 1;
        }

        internal int Current
        {
            set { current = value; AccessibleName = UiText.Of("Schritt " + value + " von 3: ", "Step " + value + " of 3: ") + names[value - 1]; Invalidate(); }
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            const TextFormatFlags left = TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix | TextFormatFlags.SingleLine | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis;
            float slot = Width / 3f, d = Math.Min(Height - 3, 22 * Factor), y = (Height - d) / 2f;
            for (int i = 0; i < 3; i++)
            {
                float x = i * slot + 1;
                bool done = i + 1 < current, now = i + 1 == current;
                using (SolidBrush fill = new SolidBrush(now ? HarborPalette.Gold : HarborPalette.Card)) g.FillEllipse(fill, x, y, d, d);
                using (Pen rim = new Pen(now ? HarborPalette.Gold : done ? HarborPalette.Mint : HarborPalette.Edge, 1.4f * Factor)) g.DrawEllipse(rim, x, y, d, d);
                if (done)
                    using (Pen tick = new Pen(HarborPalette.Mint, 2 * Factor))
                        g.DrawLines(tick, new[] { new PointF(x + d * 0.28f, y + d * 0.52f), new PointF(x + d * 0.44f, y + d * 0.68f), new PointF(x + d * 0.73f, y + d * 0.34f) });
                else
                    TextRenderer.DrawText(g, (i + 1).ToString(CultureInfo.InvariantCulture), Font, Rectangle.Round(new RectangleF(x, y, d, d)), now ? HarborPalette.Ink : HarborPalette.Soft,
                        TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.SingleLine | TextFormatFlags.NoPadding);
                Rectangle label = new Rectangle((int)(x + d + 8 * Factor), 0, Math.Max(1, (int)(slot - d - 12 * Factor)), Height);
                TextRenderer.DrawText(g, names[i], Font, label, now ? HarborPalette.Text : HarborPalette.Soft, left);
                float start = label.X + TextRenderer.MeasureText(g, names[i], Font, label.Size, left).Width + 12 * Factor, end = (i + 1) * slot - 10 * Factor;
                if (i < 2 && end > start)
                    using (Pen rope = new Pen(done ? HarborPalette.Mint : HarborPalette.Edge, Math.Max(1f, Factor))) g.DrawLine(rope, start, Height / 2f, end, Height / 2f);
            }
        }
    }

    internal sealed class HarborBar : Control
    {
        private readonly System.Windows.Forms.Timer tide = new System.Windows.Forms.Timer();
        private int percent;
        private bool drifting;
        private double phase;

        internal HarborBar()
        {
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            SetStyle(ControlStyles.Selectable, false);
            TabStop = false;
            AccessibleName = UiText.Of("Fortschritt", "Progress");
            tide.Interval = 40;
            tide.Tick += delegate { phase += 0.045; Invalidate(); };
        }

        internal int Percent
        {
            get { return percent; }
            set
            {
                int next = Math.Max(0, Math.Min(100, value));
                if (next == percent) return;
                percent = next;
                Invalidate();
                AccessibilityNotifyClients(AccessibleEvents.ValueChange, -1);
            }
        }

        // For work without a known length.
        internal bool Drifting
        {
            get { return drifting; }
            set
            {
                drifting = value;
                phase = 0;
                tide.Enabled = value && SystemInformation.UIEffectsEnabled;
                Invalidate();
            }
        }

        protected override AccessibleObject CreateAccessibilityInstance() { return new BarAccess(this); }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            RectangleF all = new RectangleF(0.5f, 0.5f, Width - 2, Height - 2);
            HarborDraw.Panel(g, all, Height, HarborPalette.Track, HarborPalette.Edge, 1);
            float length = drifting ? all.Width * 0.28f : all.Width * percent / 100f;
            if (length < 1) return;
            length = Math.Max(length, Math.Min(all.Height, all.Width));
            float start = drifting ? (all.Width - length) * (float)(0.5 - 0.5 * Math.Cos(phase)) : 0;
            HarborDraw.Panel(g, new RectangleF(all.X + start, all.Y, length, all.Height), Height, HarborPalette.Gold, HarborPalette.Gold, 1);
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing) tide.Dispose();
            base.Dispose(disposing);
        }

        private sealed class BarAccess : Control.ControlAccessibleObject
        {
            private readonly HarborBar bar;
            internal BarAccess(HarborBar bar) : base(bar) { this.bar = bar; }
            public override System.Windows.Forms.AccessibleRole Role { get { return System.Windows.Forms.AccessibleRole.ProgressBar; } }
            public override string Value { get { return bar.Drifting ? UiText.Of("läuft", "in progress") : bar.Percent + UiText.Of(" %", "%"); } set { } }
        }
    }

    internal sealed class UpdateWindow : Form
    {
        internal enum Stage { Opening, Missing, Start, Checking, Current, Found, Loading, Verifying, Stopping, Ready, Installing, Failed }

        // Written by the worker, read by a timer. Fast reports can never flood the window.
        private sealed class Report
        {
            internal readonly bool Verify;
            internal readonly string Text;
            internal readonly int Percent;
            internal Report(bool verify, string text, int percent) { Verify = verify; Text = text; Percent = percent; }
        }

        internal const string Caption = "Clawtillery Updates";
        private static string SearchText { get { return UiText.Of("&Nach Updates suchen", "Check for &updates"); } }
        private static string CopyText { get { return UiText.Of("Adresse &kopieren", "Copy &address"); } }
        private static string Safe { get { return UiText.Of("Deine installierte Version ist unverändert.", "Your installed version is unchanged."); } }

        private readonly string root;
        private readonly HarborScene scene = new HarborScene();
        private readonly HarborCanvas content = new HarborCanvas();
        private readonly HarborSteps steps = new HarborSteps();
        private readonly HarborCard main = new HarborCard(), zipCard = new HarborCard(), lobbyCard = new HarborCard();
        private readonly HarborText headline = new HarborText(), message = new HarborText(), note = new HarborText();
        private readonly HarborText zipHead = new HarborText(), zipText = new HarborText(), lobbyHead = new HarborText(), lobbyText = new HarborText(), pageText = new HarborText();
        private readonly HarborBar bar = new HarborBar();
        private readonly HarborButton primary = new HarborButton(true, SearchText), secondary = new HarborButton(false, UiText.Of("&Abbrechen", "&Cancel"));
        private readonly HarborButton zipButton = new HarborButton(false, UiText.Of("&ZIP auswählen …", "Choose &ZIP…")), copyButton = new HarborButton(false, CopyText);
        private readonly TextBox address = new TextBox();
        private readonly System.Windows.Forms.Timer pulse = new System.Windows.Forms.Timer(), watch = new System.Windows.Forms.Timer(), copied = new System.Windows.Forms.Timer();
        private readonly bool built;
        private Font[] fonts = new Font[0];
        private IntPtr iconHandle;
        private float scale = 1f;
        private bool arranging, hasBar;

        private Stage stage;
        private string installed;            // build of this game folder, null until it was read
        private GitHubRelease found;
        private PreparedUpdate prepared;
        private CancellationTokenSource work; // set while a worker is busy
        private volatile Report latest;
        private bool gameClosed, looking, leaving, finished;
        private Stopwatch leavingSince;

        internal UpdateWindow(string root)
        {
            this.root = root;
            SuspendLayout();
            Text = Caption;
            AutoScaleMode = AutoScaleMode.None;
            BackColor = HarborPalette.Night;
            ForeColor = HarborPalette.Text;
            StartPosition = FormStartPosition.Manual;
            Location = Screen.FromPoint(Cursor.Position).WorkingArea.Location;
            using (Bitmap picture = new Bitmap(48, 48, PixelFormat.Format32bppArgb))
            {
                using (Graphics g = Graphics.FromImage(picture)) CatBadge.Draw(g, new RectangleF(0, 0, 47, 47));
                iconHandle = picture.GetHicon();
                Icon = Icon.FromHandle(iconHandle);
            }

            zipHead.Text = UiText.Of("Ohne Internet", "Without internet");
            zipText.Text = UiText.Of("Du hast die ZIP schon? Wähle sie aus. Sie wird genauso geprüft und bleibt an ihrem Platz.",
                "Already have the ZIP? Choose it here. It goes through the same checks and stays where it is.");
            lobbyHead.Text = UiText.Of("Mit Freunden", "With friends");
            lobbyText.Text = UiText.Of("In der Online-Lobby geht es wie bisher: Dort auf „Version laden“ klicken, wenn der Gastgeber eine neuere hat.",
                "The online lobby works as before: download the new version there if the host has a newer one.");
            pageText.Text = UiText.Of("Im Browser:", "In your browser:");
            zipText.ForeColor = lobbyText.ForeColor = pageText.ForeColor = HarborPalette.Soft;
            zipButton.AccessibleDescription = zipText.Text;
            address.Text = GitHubReleases.Page;
            address.ReadOnly = true;
            address.BorderStyle = BorderStyle.None;
            address.BackColor = HarborPalette.Night;
            address.ForeColor = HarborPalette.Link;
            address.AccessibleName = UiText.Of("Adresse der Release-Seite", "Address of the releases page");

            // Tab order follows the order on screen.
            main.Controls.AddRange(new Control[] { headline, message, bar, note, primary, secondary });
            zipCard.Controls.AddRange(new Control[] { zipHead, zipText, zipButton });
            lobbyCard.Controls.AddRange(new Control[] { lobbyHead, lobbyText });
            content.Controls.AddRange(new Control[] { steps, main, zipCard, lobbyCard, pageText, address, copyButton });
            Controls.AddRange(new Control[] { scene, content });
            foreach (Control parent in new Control[] { main, zipCard, lobbyCard, content })
                for (int i = 0; i < parent.Controls.Count; i++) parent.Controls[i].TabIndex = i;

            primary.Click += delegate { Act(); };
            secondary.Click += delegate { StepBack(); };
            zipButton.Click += delegate { ChooseZip(); };
            copyButton.Click += delegate { CopyAddress(); };
            pulse.Interval = 100;
            pulse.Tick += delegate { ShowReport(); };
            watch.Interval = 1500;
            watch.Tick += delegate { LookForGame(); };
            copied.Interval = 2500;
            copied.Tick += delegate { copied.Stop(); copyButton.Text = CopyText; };

            built = true;
            ApplyScale(1f, Screen.FromPoint(Cursor.Position).WorkingArea);
            Render(Stage.Opening, null);
            ResumeLayout(false);
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            if (!HarborPalette.Plain) WindowNative.DarkTitle(Handle);
        }

        protected override void OnLoad(EventArgs e)
        {
            base.OnLoad(e);
            Rectangle area = Screen.FromControl(this).WorkingArea;
            ApplyScale(WindowNative.Scale(this), area);
            Size wish = SizeFromClientSize(new Size(S(880), S(700)));
            Size size = new Size(Math.Min(wish.Width, area.Width), Math.Min(wish.Height, area.Height));
            Bounds = new Rectangle(area.X + (area.Width - size.Width) / 2, area.Y + (area.Height - size.Height) / 2, size.Width, size.Height);
            Arrange();
            ReadInstalled();
        }

        protected override void OnResize(EventArgs e) { base.OnResize(e); Arrange(); }

        protected override void WndProc(ref Message m)
        {
            if (m.Msg == 0x02E0 && built) // WM_DPICHANGED
            {
                WindowNative.Box box = (WindowNative.Box)Marshal.PtrToStructure(m.LParam, typeof(WindowNative.Box));
                Rectangle bounds = Rectangle.FromLTRB(box.Left, box.Top, box.Right, box.Bottom);
                ApplyScale((m.WParam.ToInt64() & 0xFFFF) / 96f, Screen.FromRectangle(bounds).WorkingArea);
                Bounds = bounds;
                Arrange();
                m.Result = IntPtr.Zero;
                return;
            }
            base.WndProc(ref m);
        }

        protected override bool ProcessCmdKey(ref Message msg, Keys keyData)
        {
            if (keyData == Keys.Escape && work != null) { RequestStop(); return true; }
            return base.ProcessCmdKey(ref msg, keyData);
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing) { pulse.Dispose(); watch.Dispose(); copied.Dispose(); }
            base.Dispose(disposing);
            if (disposing) foreach (Font font in fonts) font.Dispose();
            if (iconHandle != IntPtr.Zero) { WindowNative.DestroyIcon(iconHandle); iconHandle = IntPtr.Zero; }
        }

        // ---- Layout. All lengths are for 96 dpi and pass through S. ----

        private int S(int length) { return (int)Math.Round(length * scale); }

        private void ApplyScale(float next, Rectangle area)
        {
            scale = next;
            Font[] old = fonts;
            fonts = new[]
            {
                HarborDraw.MakeFont(16 * scale, FontStyle.Regular, "Segoe UI"),
                HarborDraw.MakeFont(26 * scale, FontStyle.Bold, "Bahnschrift", "Segoe UI"),
                HarborDraw.MakeFont(16 * scale, FontStyle.Bold, "Bahnschrift", "Segoe UI"),
                HarborDraw.MakeFont(14 * scale, FontStyle.Regular, "Segoe UI"),
                HarborDraw.MakeFont(36 * scale, FontStyle.Bold, "Bahnschrift", "Segoe UI")
            };
            Font = message.Font = scene.Font = fonts[0];
            headline.Font = fonts[1];
            zipHead.Font = lobbyHead.Font = primary.Font = fonts[2];
            note.Font = zipText.Font = lobbyText.Font = pageText.Font = address.Font = steps.Font = secondary.Font = zipButton.Font = copyButton.Font = fonts[3];
            scene.WordFont = fonts[4];
            scene.Factor = steps.Factor = main.Factor = zipCard.Factor = lobbyCard.Factor = scale;
            primary.Factor = secondary.Factor = zipButton.Factor = copyButton.Factor = scale;
            Size least = SizeFromClientSize(new Size(S(700), S(480)));
            MinimumSize = new Size(Math.Min(least.Width, area.Width), Math.Min(least.Height, area.Height));
            foreach (Font font in old) font.Dispose();
            Invalidate(true);
        }

        // The harbour gives way first. Only a very small window scrolls.
        private void Arrange()
        {
            if (!built || arranging || ClientSize.Width < 1 || ClientSize.Height < 1) return;
            arranging = true;
            try
            {
                int width = ClientSize.Width, height = ClientSize.Height, need = Place(width, 0, 0, false);
                int top = Math.Max(S(84), Math.Min(S(230), height - need)), room = Math.Max(1, height - top);
                bool scroll = need > room;
                if (scroll)
                {
                    width -= SystemInformation.VerticalScrollBarWidth;
                    need = Place(width, 0, 0, false);
                }
                scene.SetBounds(0, 0, ClientSize.Width, top);
                if (scroll)
                {
                    content.SetBounds(0, top, ClientSize.Width, room);
                    content.AutoScrollMinSize = new Size(0, need);
                    // The real bar can be wider than the system value on a second monitor.
                    Place(content.ClientSize.Width, 0, content.AutoScrollPosition.Y, true);
                }
                else
                {
                    // Scroll back first, otherwise Windows shifts the controls again when the bar goes.
                    content.AutoScrollPosition = Point.Empty;
                    // Without the pause a shrinking window would flash a scroll bar.
                    content.SuspendLayout();
                    content.SetBounds(0, top, ClientSize.Width, room);
                    content.AutoScrollMinSize = Size.Empty;
                    Place(width, room - need, 0, true);
                    content.ResumeLayout(true);
                }
            }
            finally { arranging = false; }
            scene.Invalidate();
        }

        // Returns the needed height. With commit it also moves the controls.
        private int Place(int width, int spare, int shift, bool commit)
        {
            int gap = S(14), margin = Math.Max(S(20), Math.Min(S(44), width / 18));
            int inner = Math.Min(width - 2 * margin, S(960)), left = (width - inner) / 2, y = S(16);
            if (commit) { scene.Inset = left; steps.SetBounds(left, y + shift, inner, S(26)); }
            y += S(26) + S(12);

            int pad = S(22), field = inner - 2 * pad, row = pad, high = headline.Measure(field);
            if (commit) headline.SetBounds(pad, row, field, high);
            row += high + S(6);
            high = Math.Max(message.Measure(field), message.Lines(hasBar ? 3 : 2));
            if (commit) message.SetBounds(pad, row, field, high);
            row += high + S(10);
            if (commit) bar.SetBounds(pad, row, field, hasBar ? S(12) : 0);
            if (hasBar) row += S(12) + S(7);
            high = note.Text.Length == 0 ? 0 : note.Measure(field);
            if (commit) note.SetBounds(pad, row, field, high);
            row += high + S(12);
            int big = Math.Min(S(260), field * 58 / 100), small = Math.Min(S(180), field - big - S(12));
            if (commit)
            {
                primary.SetBounds(pad, row, big, S(46));
                secondary.SetBounds(pad + big + S(12), row, small, S(46));
                main.SetBounds(left, y + shift, inner, row + S(46) + pad);
            }
            y += row + S(46) + pad + gap;

            bool pair = inner >= S(600);
            pad = S(16);
            int zipWidth = pair ? (inner - gap) * 58 / 100 : inner, lobbyWidth = pair ? inner - gap - zipWidth : inner;
            int press = S(150), zipField = zipWidth - 2 * pad - press - S(14), lobbyField = lobbyWidth - 2 * pad;
            int zipTop = zipHead.Measure(zipField), zipBody = zipText.Measure(zipField), zipHigh = Math.Max(zipTop + S(3) + zipBody, S(40)) + 2 * pad;
            int lobbyTop = lobbyHead.Measure(lobbyField), lobbyBody = lobbyText.Measure(lobbyField), lobbyHigh = lobbyTop + S(3) + lobbyBody + 2 * pad;
            if (pair) zipHigh = lobbyHigh = Math.Max(zipHigh, lobbyHigh);
            int lobbyY = pair ? y : y + zipHigh + gap;
            if (commit)
            {
                zipHead.SetBounds(pad, pad, zipField, zipTop);
                zipText.SetBounds(pad, pad + zipTop + S(3), zipField, zipBody);
                zipButton.SetBounds(zipWidth - pad - press, (zipHigh - S(40)) / 2, press, S(40));
                zipCard.SetBounds(left, y + shift, zipWidth, zipHigh);
                lobbyHead.SetBounds(pad, pad, lobbyField, lobbyTop);
                lobbyText.SetBounds(pad, pad + lobbyTop + S(3), lobbyField, lobbyBody);
                lobbyCard.SetBounds(pair ? left + zipWidth + gap : left, lobbyY + shift, lobbyWidth, lobbyHigh);
            }
            y = lobbyY + lobbyHigh + S(12) + spare;

            if (commit)
            {
                int line = pageText.Lines(1), label = pageText.Natural(), start = left + label + S(10), end = left + inner - press;
                pageText.SetBounds(left, y + shift + (S(34) - line) / 2, label, line);
                address.SetBounds(start, y + shift + (S(34) - address.PreferredHeight) / 2, Math.Max(1, end - S(12) - start), address.PreferredHeight);
                copyButton.SetBounds(end, y + shift, press, S(34));
            }
            return y + S(34) + S(14);
        }

        // ---- What the player sees in every stage ----

        private void Render(Stage next, string detail)
        {
            Stage before = stage;
            stage = next;
            string head = "", say = "", low = "", act = SearchText, other = null;
            bool open = false, track = false, drift = false;
            int step = 1;
            Color tone = HarborPalette.Text;
            switch (next)
            {
                case Stage.Opening:
                    head = UiText.Of("Einen Moment …", "One moment…");
                    say = UiText.Of("Deine installierte Version wird gelesen.", "Reading your installed version.");
                    break;
                case Stage.Missing:
                    head = UiText.Of("Hier fehlt ein vollständiges Spiel", "No complete game found here");
                    say = detail + UiText.Of(" Clawtillery-Update.exe gehört in den Spielordner, direkt neben ClawtilleryUE.exe.",
                        " Clawtillery-Update.exe belongs in the game folder, right next to ClawtilleryUE.exe.");
                    act = UiText.Of("&Nochmals prüfen", "&Check again");
                    open = true;
                    tone = HarborPalette.Coral;
                    break;
                case Stage.Start:
                    head = UiText.Of("Gibt es eine neue Version?", "Is there a new version?");
                    say = (detail == null ? "" : detail + " ") + UiText.Of("Die Suche auf GitHub funktioniert ohne Konto. Du entscheidest, ob du die neue Version laden und installieren möchtest.",
                        "Checking GitHub works without an account. You decide whether to download and install the new version.");
                    open = true;
                    break;
                case Stage.Checking:
                    head = UiText.Of("Suche nach einer neuen Version …", "Checking for a new version…");
                    say = UiText.Of("GitHub wird nach den veröffentlichten Versionen gefragt. Das dauert meist nur wenige Sekunden.",
                        "Asking GitHub for the published versions. This usually takes only a few seconds.");
                    act = UiText.Of("Suche läuft …", "Checking…");
                    other = UiText.Of("&Abbrechen", "&Cancel");
                    track = drift = true;
                    break;
                case Stage.Current:
                    head = UiText.Of("Alles aktuell", "You're up to date");
                    say = detail;
                    open = true;
                    tone = HarborPalette.Mint;
                    break;
                case Stage.Found:
                    head = UiText.Of("Neue Version gefunden", "New version found");
                    say = UiText.Of("Version vom ", "Version from ") + GitHubReleases.Spoken(found.Build) + ", " + GitHubReleases.Megabytes(found.Size)
                        + UiText.Of(". Du kannst weiterspielen, während sie geladen und geprüft wird. Installiert wird noch nichts.",
                            ". You can keep playing while it is downloaded and verified. Nothing will be installed yet.");
                    act = UiText.Of("&Herunterladen", "&Download");
                    other = UiText.Of("Ni&cht jetzt", "&Not now");
                    open = true;
                    step = 2;
                    tone = HarborPalette.Link;
                    break;
                case Stage.Loading:
                    head = UiText.Of("Neue Version wird geladen", "Downloading new version");
                    say = UiText.Of("Lass dieses Fenster offen. Du kannst weiterspielen, installiert wird noch nichts.",
                        "Keep this window open. You can keep playing, nothing will be installed yet.");
                    low = UiText.Of("Verbindung zu GitHub wird aufgebaut …", "Connecting to GitHub…");
                    act = UiText.Of("Lädt …", "Downloading…");
                    other = UiText.Of("&Abbrechen", "&Cancel");
                    track = true;
                    step = 2;
                    break;
                case Stage.Verifying:
                    head = UiText.Of("Version wird geprüft", "Verifying version");
                    say = UiText.Of("Signatur und Dateien werden geprüft und als Kopie neben dem Spiel vorbereitet. Dein Spiel bleibt dabei unverändert.",
                        "The signature and files are being verified and prepared as a copy next to the game. Your game stays unchanged.");
                    act = UiText.Of("Prüft …", "Verifying…");
                    other = UiText.Of("&Abbrechen", "&Cancel");
                    track = true;
                    step = 2;
                    break;
                case Stage.Stopping:
                    head = UiText.Of("Wird beendet …", "Stopping…");
                    say = UiText.Of("Eigene temporäre Dateien werden entfernt. ", "Removing the updater's own temporary files. ") + Safe;
                    act = UiText.Of("Räumt auf …", "Cleaning up…");
                    track = drift = true;
                    step = before == Stage.Checking ? 1 : 2;
                    break;
                case Stage.Ready:
                    head = detail == null ? UiText.Of("Bereit zur Installation", "Ready to install") : UiText.Of("Noch nicht installiert", "Not installed yet");
                    say = (detail == null ? "" : detail + " ") + UiText.Of("Die Version vom ", "The version from ") + (prepared == null ? "…" : GitHubReleases.Spoken(prepared.Version))
                        + UiText.Of(" ist geprüft. Mit „Jetzt installieren“ stimmst du dem Wechsel zu. Dieses Fenster schließt sich, danach startet Clawtillery neu. Teams und Einstellungen bleiben erhalten.",
                            " has been verified. Clicking “Install now” confirms the switch. This window closes, then Clawtillery restarts. Teams and settings are kept.");
                    low = UiText.Of("Es wird nachgesehen, ob das Spiel geschlossen ist …", "Checking whether the game is closed…");
                    act = UiText.Of("&Jetzt installieren", "&Install now");
                    other = UiText.Of("&Verwerfen", "Di&scard"); // not D, which was Download a step earlier
                    step = 3;
                    tone = detail == null ? HarborPalette.Link : HarborPalette.Coral;
                    break;
                case Stage.Installing:
                    head = UiText.Of("Installation startet …", "Starting installation…");
                    say = UiText.Of("Das Fenster schließt sich gleich von selbst. Bitte das Spiel jetzt nicht öffnen, es startet nach dem Wechsel automatisch.",
                        "This window will close by itself in a moment. Please don't open the game now, it starts automatically after the switch.");
                    act = UiText.Of("Startet …", "Starting…");
                    track = drift = true;
                    step = 3;
                    break;
                case Stage.Failed:
                    head = UiText.Of("Das hat nicht geklappt", "That didn't work");
                    say = detail + " " + Safe;
                    low = UiText.Of("Du kannst die ZIP auch im Browser laden und hier mit „ZIP auswählen“ öffnen.",
                        "You can also download the ZIP in your browser and open it here with “Choose ZIP”.");
                    open = true;
                    tone = HarborPalette.Coral;
                    break;
            }

            Text = Caption;
            steps.Current = step;
            headline.ForeColor = tone;
            headline.Text = head;
            message.Text = say;
            note.ForeColor = HarborPalette.Soft;
            note.Text = low;
            bar.Percent = 0;
            bar.Drifting = drift;
            hasBar = track;
            bar.Visible = track;
            primary.Text = act;
            primary.AccessibleDescription = secondary.AccessibleDescription = head + ". " + say;
            primary.Enabled = open;
            secondary.Visible = other != null;
            if (other != null) secondary.Text = other;
            zipButton.Enabled = next == Stage.Start || next == Stage.Current || next == Stage.Found || next == Stage.Failed;
            // A key press meant for "Abbrechen" must never land on "Jetzt installieren".
            AcceptButton = next == Stage.Ready ? null : primary;
            Arrange();
            if (!IsHandleCreated) return;
            HarborButton goal = open && next != Stage.Ready ? primary : secondary;
            if (goal.CanSelect) goal.Select();
        }

        private void ShowNote(string text, Color color)
        {
            note.ForeColor = color;
            if (note.Text == text) return;
            note.Text = text;
            if (note.Measure(note.Width) != note.Height) Arrange();
        }

        private void ShowReport()
        {
            Report now = latest;
            if (now == null || (stage != Stage.Loading && stage != Stage.Verifying)) return;
            if (now.Verify && stage == Stage.Loading) Render(Stage.Verifying, null);
            bar.Percent = now.Percent;
            ShowNote(now.Text ?? "", HarborPalette.Soft);
            Text = bar.Percent + UiText.Of(" %", "%") + "  ·  " + Caption;
        }

        // ---- Actions ----

        private void Act()
        {
            switch (stage)
            {
                case Stage.Missing: ReadInstalled(); break;
                case Stage.Start:
                case Stage.Current:
                case Stage.Failed: Search(); break;
                case Stage.Found: Obtain(found, null); break;
                case Stage.Ready: Install(); break;
            }
        }

        private void StepBack()
        {
            if (stage == Stage.Found) { found = null; Render(Stage.Start, null); }
            else if (stage == Stage.Ready) { if (MayDrop()) Discard(); }
            else RequestStop();
        }

        private bool MayDrop()
        {
            return MessageBox.Show(this, UiText.Of("Die geprüfte Version ist noch nicht installiert. Soll sie verworfen werden? Für einen neuen Versuch muss sie dann erneut vorbereitet werden.",
                "The verified version has not been installed yet. Do you want to discard it? To try again, it will have to be prepared again."),
                Caption, MessageBoxButtons.YesNo, MessageBoxIcon.Question, MessageBoxDefaultButton.Button2) == DialogResult.Yes;
        }

        private async void ReadInstalled()
        {
            Render(Stage.Opening, null);
            scene.Installed = UiText.Of("Installierte Version wird gelesen …", "Reading installed version…");
            string build = null;
            Exception fault = null;
            try
            {
                build = await Task.Run(() =>
                {
                    DownloadFolder.Sweep(DateTime.UtcNow);
                    return UpdatePack.Local(root);
                });
            }
            catch (Exception e) { fault = e; }
            if (IsDisposed) return;
            installed = build;
            scene.Installed = build == null ? UiText.Of("Keine Installation gefunden", "No installation found")
                : UiText.Of("Installiert: ", "Installed: ") + GitHubReleases.Spoken(build) + "  ·  " + build;
            if (build == null) Render(Stage.Missing, fault == null ? UiText.Of("Die installierte Version ist nicht lesbar.", "The installed version could not be read.") : Explain(fault));
            else Render(Stage.Start, null);
        }

        private async void Search()
        {
            if (work != null || prepared != null || installed == null) return;
            CancellationToken stop = Begin(Stage.Checking);
            GitHubRelease newest = null;
            Exception fault = null;
            try { newest = await Task.Run(() => GitHubReleases.Newest(stop)); }
            catch (Exception e) { fault = e; }
            bool stopped = stage == Stage.Stopping;
            Finish();
            if (CloseNow()) return;
            if (stopped) { Render(Stage.Start, UiText.Of("Die Suche wurde abgebrochen.", "The check was canceled.")); return; }
            if (fault != null) { Render(Stage.Failed, Explain(fault)); return; }
            int order = string.CompareOrdinal(newest.Build, installed);
            if (order > 0) { found = newest; Render(Stage.Found, null); return; }
            Render(Stage.Current, order == 0
                ? UiText.Of("Du spielst schon die neueste Version vom ", "You already have the latest version from ") + GitHubReleases.Spoken(installed) + UiText.Of(". Es gibt nichts zu tun.", ". There is nothing to do.")
                : UiText.Of("Deine Version ist neuer als die neueste Veröffentlichung vom ", "Your version is newer than the latest release from ") + GitHubReleases.Spoken(newest.Build) + UiText.Of(". Es gibt nichts zu tun.", ". There is nothing to do."));
        }

        private void ChooseZip()
        {
            if (!zipButton.Enabled || work != null || prepared != null || installed == null) return;
            string zip = null;
            using (OpenFileDialog dialog = new OpenFileDialog())
            {
                dialog.Title = UiText.Of("ZIP von Clawtillery auswählen", "Choose the Clawtillery ZIP");
                dialog.Filter = UiText.Of("ZIP-Datei (*.zip)|*.zip", "ZIP file (*.zip)|*.zip");
                dialog.RestoreDirectory = true;
                string downloads = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Downloads");
                if (Directory.Exists(downloads)) dialog.InitialDirectory = downloads;
                if (dialog.ShowDialog(this) == DialogResult.OK) zip = dialog.FileName;
            }
            WindowNative.LeaveGameFolder(); // the dialog may have moved the working directory
            if (zip != null) Obtain(null, zip);
        }

        // Either a release from GitHub or a ZIP the player picked.
        private async void Obtain(GitHubRelease release, string zip)
        {
            if (work != null || prepared != null || installed == null) return;
            CancellationToken stop = Begin(release == null ? Stage.Verifying : Stage.Loading);
            PreparedUpdate update = null;
            Exception fault = null;
            try { update = await Task.Run(() => release == null ? Check(zip, null, stop) : Fetch(release, stop)); }
            catch (Exception e) { fault = e; }
            bool stopped = stage == Stage.Stopping;
            if (stopped && update != null) await Task.Run(() => Drop(update));
            Finish();
            found = null;
            if (CloseNow()) return;
            if (stopped) Render(Stage.Start, release == null ? UiText.Of("Abgebrochen. Deine ZIP bleibt an ihrem Platz.", "Canceled. Your ZIP stays where it is.")
                : UiText.Of("Der Download wurde abgebrochen.", "The download was canceled."));
            else if (fault != null) Render(Stage.Failed, Explain(fault));
            else { prepared = update; AwaitConsent(null); }
        }

        // Worker thread. The download is gone again as soon as the checked copy exists or anything fails.
        private PreparedUpdate Fetch(GitHubRelease release, CancellationToken stop)
        {
            using (DownloadFolder folder = new DownloadFolder(release.Size))
            {
                GitHubReleases.Download(release, folder.ZipPath, (text, percent) => latest = new Report(false, text, percent), stop);
                return Check(folder.ZipPath, release.Build, stop);
            }
        }

        // Worker thread. Never deletes the ZIP it was given.
        private PreparedUpdate Check(string zip, string expected, CancellationToken stop)
        {
            stop.ThrowIfCancellationRequested();
            latest = new Report(true, UiText.Of("ZIP wird geöffnet …", "Opening ZIP…"), 0);
            PreparedUpdate update = UpdatePack.Prepare(root, zip, expected, (text, percent) => latest = new Report(true, text, percent), stop);
            if (expected != null ? update.Version == expected : string.CompareOrdinal(update.Version, installed) > 0) return update;
            Drop(update);
            throw new GitHubProblem(expected != null ? UiText.Of("Der Download enthält eine andere Version als angekündigt.", "The download contains a different version than announced.")
                : UiText.Of("Diese ZIP enthält keine neuere Version.", "This ZIP does not contain a newer version."));
        }

        private static void Drop(PreparedUpdate update)
        {
            try { update.Dispose(); }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
            catch (InvalidOperationException) { }
        }

        private void AwaitConsent(string problem)
        {
            gameClosed = false;
            Render(Stage.Ready, problem);
            watch.Start();
            LookForGame();
        }

        private async void LookForGame()
        {
            if (looking) return;
            looking = true;
            string blocker;
            try { blocker = await Task.Run(() => GameWatch.Blocker(root)); }
            catch (Exception) { blocker = GameWatch.Unknown; }
            looking = false;
            if (stage != Stage.Ready) return;
            gameClosed = blocker == null;
            primary.Enabled = gameClosed;
            ShowNote(blocker ?? UiText.Of("Das Spiel ist geschlossen. Du kannst jetzt installieren.", "The game is closed. You can install now."), gameClosed ? HarborPalette.Mint : HarborPalette.Link);
        }

        // Only reached through the player's own click on "Jetzt installieren".
        private async void Install()
        {
            if (prepared == null || !gameClosed) return;
            PreparedUpdate update = prepared;
            watch.Stop();
            Render(Stage.Installing, null);
            string blocker = null;
            Exception fault = null;
            try
            {
                blocker = await Task.Run(() =>
                {
                    string still = GameWatch.Blocker(root);
                    if (still == null) update.Install();
                    return still;
                });
            }
            catch (Exception e) { fault = e; }
            if (blocker == null && fault == null)
            {
                // The swap waits for the end of this process.
                prepared = null;
                finished = true;
                Close();
                return;
            }
            AwaitConsent(fault == null ? null : Explain(fault));
        }

        private async void Discard()
        {
            PreparedUpdate update = prepared;
            if (update == null || work != null) return;
            watch.Stop();
            prepared = null;
            work = new CancellationTokenSource();
            Render(Stage.Stopping, null);
            await Task.Run(() => Drop(update));
            Finish();
            if (!CloseNow()) Render(Stage.Start, UiText.Of("Die vorbereitete Version wurde verworfen.", "The prepared version was discarded."));
        }

        private CancellationToken Begin(Stage next)
        {
            work = new CancellationTokenSource();
            latest = null;
            Render(next, null);
            pulse.Start();
            return work.Token;
        }

        private void Finish()
        {
            pulse.Stop();
            latest = null;
            work = null;
        }

        private void RequestStop()
        {
            CancellationTokenSource source = work;
            if (source == null || stage == Stage.Stopping) return;
            Render(Stage.Stopping, null);
            // Closing a connection can take a moment, so not on the window thread.
            ThreadPool.QueueUserWorkItem(delegate
            {
                try { source.Cancel(); }
                catch (AggregateException) { }
            });
        }

        // The player closed the window while a worker was busy. Now it is done.
        private bool CloseNow()
        {
            if (!leaving) return false;
            finished = true;
            Close();
            return true;
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            base.OnFormClosing(e);
            if (finished || e.Cancel) return;
            if (e.CloseReason == CloseReason.WindowsShutDown || e.CloseReason == CloseReason.TaskManagerClosing)
            {
                RequestStop();
                if (prepared != null && stage != Stage.Installing) { Drop(prepared); prepared = null; }
                return;
            }
            if (stage == Stage.Installing) { e.Cancel = true; return; }
            if (work != null)
            {
                // Clean up first, but never trap the player behind a stuck drive.
                if (leaving && leavingSince.ElapsedMilliseconds > 10000) return;
                e.Cancel = true;
                if (!leaving) { leaving = true; leavingSince = Stopwatch.StartNew(); RequestStop(); }
                return;
            }
            if (prepared == null) return;
            e.Cancel = true;
            if (!MayDrop()) return;
            leaving = true;
            leavingSince = Stopwatch.StartNew();
            Discard();
        }

        private void CopyAddress()
        {
            try
            {
                Clipboard.SetText(GitHubReleases.Page);
                copyButton.Text = UiText.Of("Kopiert", "Copied");
            }
            catch (ExternalException) { copyButton.Text = UiText.Of("Bitte markieren", "Select manually"); } // another program holds the clipboard
            copied.Stop();
            copied.Start();
        }

        // WebException and ObjectDisposedException are InvalidOperationExceptions too, but not meant for players.
        private static string Explain(Exception e)
        {
            if (e is InvalidOperationException && !(e is WebException) && !(e is ObjectDisposedException)) return e.Message;
            return UiText.Of("Unerwarteter Fehler (", "Unexpected error (") + e.GetType().Name + ").";
        }

        // Offline layout check in UpdateFenster.test.cs. Shows nothing and starts nothing.
        internal void Preview(Stage next, string detail, float factor, Size client)
        {
            installed = "20261227-091649";
            found = new GitHubRelease("v0.1.0-20261228-101500", "0.1.0", "20261228-101500", 912345678, null);
            ApplyScale(factor, new Rectangle(0, 0, 20000, 20000));
            ClientSize = client;
            Render(next, detail);
        }
    }
}
