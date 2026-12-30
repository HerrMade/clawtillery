// Offline checks for UpdateFenster.cs. Opens no window, no connection and no other program.
// Compile UpdatePack.cs, UpdateFenster.cs and this file with the references of the updater and
// /target:exe /platform:x64 /codepage:65001 /main:Clawtillery.FensterTests
using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Windows.Forms;

namespace Clawtillery
{
    internal static class FensterTests
    {
        private const string Good = "v0.1.0-20261227-091649";
        private static readonly string Hash = new string('a', 64);
        private static int passed, failed;

        [STAThread]
        private static int Main()
        {
            Run("Neueste Version", Newest);
            Run("Strikte Tags", Tags);
            Run("Assets", Assets);
            Run("Unlesbare Antworten", Unreadable);
            Run("Weiterleitungen", Redirects);
            Run("Übertragung", Transfer);
            Run("Grenze der Liste", ListLimit);
            Run("Meldungen", Messages);
            Run("Temporärer Ordner", Folder);
            Run("Spielende erkennen", Watch);
            Run("Layout", Layout);
            Run("Sprachwahl", Language);
            Run("Englische Texte", EnglishTexts);
            Console.WriteLine(passed + " ok, " + failed + " fehlgeschlagen");
            return failed == 0 ? 0 : 1;
        }

        private static void Run(string name, Action test)
        {
            try { test(); }
            catch (Exception e) { failed++; Console.WriteLine("FEHLER " + name + ": " + e); }
        }

        private static void Must(bool ok, string what)
        {
            if (ok) { passed++; return; }
            failed++;
            Console.WriteLine("FEHLER " + what);
        }

        private static void Refuses(Action action, string what)
        {
            try { action(); }
            catch (GitHubProblem) { passed++; return; }
            Must(false, what + " wurde angenommen");
        }

        private static string Zip(string name, string size, string digest, string state)
        {
            return "{\"name\":\"" + name + "\",\"size\":" + size + ",\"digest\":" + (digest == null ? "null" : "\"" + digest + "\"")
                + ",\"state\":\"" + state + "\",\"browser_download_url\":\"https://example.invalid/fremd.zip\"}";
        }

        private static string Zip() { return Zip(GitHubReleases.Asset, "1000", null, "uploaded"); }

        private static string Item(string tag, bool draft, params string[] assets)
        {
            return "{\"tag_name\":\"" + tag + "\",\"draft\":" + (draft ? "true" : "false") + ",\"prerelease\":true,\"assets\":[" + string.Join(",", assets) + "]}";
        }

        private static GitHubRelease Pick(params string[] items) { return GitHubReleases.Pick("[" + string.Join(",", items) + "]"); }

        private static void Newest()
        {
            GitHubRelease best = Pick(
                Item("v0.1.0-20261227-091649", false, Zip()),
                Item("v0.2.0-20270102-080000", false, Zip()),
                Item("v9.0.0-20260101-000000", false, Zip()),
                Item("v0.3.0-20280101-000000", true, Zip()));
            Must(best.Tag == "v0.2.0-20270102-080000" && best.Build == "20270102-080000", "Das Baudatum entscheidet, Entwürfe zählen nicht");
            best = Pick(Item("v0.9.0-20270102-080000", false, Zip()), Item("v0.10.0-20270102-080000", false, Zip()));
            Must(best.Tag == "v0.10.0-20270102-080000", "Bei gleichem Baudatum zählt die höhere Versionsnummer");
        }

        private static void Tags()
        {
            Must(Pick(Item(Good, false, Zip())).Build == "20261227-091649", "Gültiger Tag");
            foreach (string tag in new[]
            {
                "", "latest", "0.1.0-20261227-091649", "V0.1.0-20261227-091649", "v0.1-20261227-091649", "v00.1.0-20261227-091649", "v0.1.0-20261327-091649",
                "v0.1.0-20261227-246000", "v0.1.0-20261227-091649\\n", "v0.1.0-20261227-091649-x", " v0.1.0-20261227-091649", "v0.1.0-20261227-09164\u0669", "v0.1.0-../../x"
            })
            {
                string wrong = tag;
                Refuses(delegate { Pick(Item(wrong, false, Zip())); }, "Tag " + wrong);
            }
        }

        private static void Assets()
        {
            const string name = GitHubReleases.Asset;
            Refuses(delegate { Pick(Item(Good, false)); }, "Release ohne Datei");
            Refuses(delegate { Pick(Item(Good, false, Zip("clawtillery-win64.zip", "1000", null, "uploaded"))); }, "Abweichender Dateiname");
            Refuses(delegate { Pick(Item(Good, false, Zip(), Zip())); }, "Doppelte Datei");
            Refuses(delegate { Pick(Item(Good, false, Zip(name, "1000", null, "new"))); }, "Unfertiger Upload");
            foreach (string size in new[] { "0", "-5", "1.5", "\"1000\"", "null", "2147483649", "99999999999999999999" })
            {
                string wrong = size;
                Refuses(delegate { Pick(Item(Good, false, Zip(name, wrong, null, "uploaded"))); }, "Größe " + wrong);
            }
            Must(Pick(Item(Good, false, Zip(name, "2147483648", null, "uploaded"))).Size == GitHubReleases.MaxZip, "Genau 2 GiB sind erlaubt");
            Must(Pick(Item(Good, false, Zip(name, "1000", "sha256:" + Hash, "uploaded"))).Sha256 == Hash, "Prüfsumme übernommen");
            Must(Pick(Item(Good, false, Zip())).Sha256 == null, "Fehlende Prüfsumme bleibt leer");
            Refuses(delegate { Pick(Item(Good, false, Zip(name, "1000", "sha256:abc", "uploaded"))); }, "Kaputte Prüfsumme");
            Must(Pick(Item("v0.2.0-20270102-080000", false), Item(Good, false, Zip("Notizen.txt", "5", null, "uploaded"), Zip())).Tag == Good, "Ein Release ohne ZIP verdeckt kein vollständiges");
        }

        private static void Unreadable()
        {
            foreach (string json in new[] { "", "{", "[", "null", "5", "{\"message\":\"Not Found\"}", "[]", "[null,5,\"x\",[]]", "[{\"tag_name\":\"" + Good + "\"}]" })
            {
                string wrong = json;
                Refuses(delegate { GitHubReleases.Pick(wrong); }, "Antwort " + wrong);
            }
        }

        private static void Redirects()
        {
            Uri start = new Uri(GitHubReleases.Page + "/download/" + Good + "/" + GitHubReleases.Asset);
            foreach (string fine in new[]
            {
                "https://release-assets.githubusercontent.com/github-production-release-asset/1/2?sig=a%2Bb%3D&se=2026-12-27T10%3A00%3A00Z",
                "https://objects.githubusercontent.com/x?y=1", "https://github-releases.githubusercontent.com/x", "/demarc7/clawtillery/releases/download/x"
            }) Must(GitHubReleases.Follow(start, fine).Scheme == "https", "Erlaubt " + fine);
            foreach (string target in new[]
            {
                null, "", "http://objects.githubusercontent.com/x", "https://objects.githubusercontent.com:8443/x", "https://user:pw@objects.githubusercontent.com/x",
                "https://objects.githubusercontent.com.example.invalid/x", "https://example.invalid/objects.githubusercontent.com", "https://raw.githubusercontent.com/x",
                "https://gist.github.com/x", "https://github.com/anderes/projekt/releases/download/x", "https://github.com/demarc7/clawtillery/../fremd/x",
                "//example.invalid/x", "file:///C:/Windows/win.ini", "ftp://github.com/demarc7/clawtillery/x", "https://github.com/" + new string('a', 9000)
            })
            {
                string wrong = target;
                Refuses(delegate { GitHubReleases.Follow(start, wrong); }, "Weiterleitung " + wrong);
            }
        }

        private static void Transfer()
        {
            byte[] data = new byte[300000];
            new Random(7).NextBytes(data);
            string hash;
            using (SHA256 sha = new SHA256Cng()) hash = GitHubReleases.Hex(sha.ComputeHash(data));
            long last = 0;
            using (MemoryStream copy = new MemoryStream())
            {
                GitHubReleases.Copy(new MemoryStream(data), copy, data.Length, hash.ToUpperInvariant(), delegate(long done) { last = done; }, CancellationToken.None);
                Must(Convert.ToBase64String(copy.ToArray()) == Convert.ToBase64String(data) && last == data.Length, "Kopie ist gleich");
            }
            Refuses(delegate { Copy(data, data.Length + 1, null); }, "Zu kurzer Download");
            Refuses(delegate { Copy(data, data.Length - 1, null); }, "Zu langer Download");
            Refuses(delegate { Copy(data, data.Length, Hash); }, "Falsche Prüfsumme");
            Refuses(delegate { Copy(data, GitHubReleases.MaxZip + 1, null); }, "Download über 2 GiB");
            CancellationTokenSource stop = new CancellationTokenSource();
            stop.Cancel();
            bool stopped = false;
            try { GitHubReleases.Copy(new MemoryStream(data), Stream.Null, data.Length, null, delegate { }, stop.Token); }
            catch (OperationCanceledException) { stopped = true; }
            Must(stopped, "Abbruch beendet die Übertragung");
        }

        private static void Copy(byte[] data, long size, string hash)
        {
            GitHubReleases.Copy(new MemoryStream(data), Stream.Null, size, hash, delegate { }, CancellationToken.None);
        }

        private static void ListLimit()
        {
            byte[] text = Encoding.UTF8.GetBytes("Größe");
            Must(GitHubReleases.ReadText(new MemoryStream(text), text.Length, CancellationToken.None) == "Größe", "Antwort bis zur Grenze");
            Refuses(delegate { GitHubReleases.ReadText(new MemoryStream(text), text.Length - 1, CancellationToken.None); }, "Zu große Antwort");
        }

        private static void Messages()
        {
            DateTime now = new DateTime(2026, 12, 27, 9, 0, 0, DateTimeKind.Utc);
            long stamp = (long)(now - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalSeconds;
            Must(GitHubReleases.Refusal(403, "0", (stamp + 601).ToString(), now).Contains("in etwa 11 Minuten"), "Wartezeit wird genannt");
            Must(GitHubReleases.Refusal(429, null, null, now).Contains("später"), "Wartezeit fehlt");
            Must(GitHubReleases.Refusal(403, "0", "9999999999999", now).Contains("60 Minuten"), "Wartezeit bleibt begrenzt");
            Must(GitHubReleases.Refusal(407, null, null, now).Contains("keine Zugangsdaten"), "Kein Abfragen von Zugangsdaten");
            Must(GitHubReleases.Spoken("20261227-091649") == "27.12.2026, 09:16 Uhr", "Datum lesbar");
            Must(GitHubReleases.Pace(0, 1000, 0).Length > 0 && GitHubReleases.Pace(1048576, 104857600, 10).Contains("0,1 MB/s"), "Tempo lesbar");
        }

        private static void Folder()
        {
            string path;
            using (DownloadFolder folder = new DownloadFolder(1000))
            {
                path = Path.GetDirectoryName(folder.ZipPath);
                File.WriteAllText(folder.ZipPath, "x");
                Must(Directory.Exists(path) && Path.GetFileName(folder.ZipPath) == GitHubReleases.Asset, "Ordner ist angelegt");
            }
            Must(!Directory.Exists(path), "Ordner ist wieder weg");
            Refuses(delegate { new DownloadFolder(long.MaxValue / 2).Dispose(); }, "Download ohne freien Platz");
        }

        private static void Watch()
        {
            string empty = Path.Combine(Path.GetTempPath(), "Clawtillery-Leer-" + Guid.NewGuid().ToString("N"));
            string answer = GameWatch.Blocker(empty);
            Must(answer == null || answer.Length > 20, "Abfrage läuft ohne Fehler");
            string windows = Environment.GetFolderPath(Environment.SpecialFolder.Windows);
            Must(GameWatch.Blocker(windows) != null, "Laufende Programme aus einem Ordner werden erkannt");
        }

        // Every stage at several sizes and scales: nothing overlaps, nothing is cut off.
        private static void Layout()
        {
            string longText = "Im Windows-Ordner Temp ist zu wenig Platz. Nötig sind 1.934 MB, frei sind 812 MB. Bitte Platz schaffen und danach erneut versuchen.";
            foreach (float factor in new[] { 1f, 1.25f, 1.5f, 2f, 3f })
                foreach (Size size in new[] { new Size(700, 480), new Size(880, 700), new Size(1280, 640), new Size(1900, 1000) })
                    using (UpdateWindow window = new UpdateWindow(Path.GetTempPath()))
                        foreach (UpdateWindow.Stage stage in Enum.GetValues(typeof(UpdateWindow.Stage)))
                        {
                            window.Preview(stage, longText, factor, new Size((int)(size.Width * factor), (int)(size.Height * factor)));
                            Inspect(window, factor, stage + " " + size.Width + "x" + size.Height + " @" + factor);
                        }
        }

        // Only the top-level field uiLanguage with exactly "en" switches to English.
        private static void Language()
        {
            Must(!UiText.English, "Deutsch ist die Vorgabe");
            string folder = Path.Combine(Path.GetTempPath(), "Clawtillery-Sprache-" + Guid.NewGuid().ToString("N")), file = Path.Combine(folder, "Clawtillery.json");
            Must(!UiPreference.English(null) && !UiPreference.English(folder), "Ohne Profil bleibt es Deutsch");
            Directory.CreateDirectory(folder);
            try
            {
                foreach (string json in new[] { "{\"uiLanguage\":\"en\"}", "{\"name\":\"Ölprinz\",\"team\":[\"Miezi\"],\"uiLanguage\" : \"en\"}\r\n" })
                    foreach (bool mark in new[] { false, true })
                    {
                        File.WriteAllText(file, json, new UTF8Encoding(mark));
                        Must(UiPreference.English(folder), "Englisch " + json);
                    }
                foreach (string json in new[]
                {
                    "", "{", "null", "5", "[{\"uiLanguage\":\"en\"}]", "{}", "{\"uiLanguage\":\"de\"}", "{\"uiLanguage\":\"EN\"}", "{\"uiLanguage\":true}", "{\"uiLanguage\":[\"en\"]}",
                    "{\"UILANGUAGE\":\"en\"}", "{\"options\":{\"uiLanguage\":\"en\"}}", "{\"name\":\"\\\"uiLanguage\\\":\\\"en\\\"\"}", "{\"uiLanguage\":\"en\""
                })
                {
                    File.WriteAllText(file, json);
                    Must(!UiPreference.English(folder), "Deutsch " + json);
                }
                File.WriteAllText(file, "{\"uiLanguage\":\"en\"}" + new string(' ', UiPreference.MaxProfile));
                Must(!UiPreference.English(folder), "Zu großes Profil bleibt Deutsch");
                File.WriteAllText(file, "{\"uiLanguage\":\"en\"}");
                using (new FileStream(file, FileMode.Open, FileAccess.ReadWrite, FileShare.None)) Must(!UiPreference.English(folder), "Gesperrtes Profil bleibt Deutsch");
                using (new FileStream(file, FileMode.Open, FileAccess.ReadWrite, FileShare.ReadWrite)) Must(UiPreference.English(folder), "Ein offenes Profil ist lesbar");
            }
            finally
            {
                File.Delete(file);
                Directory.Delete(folder, false);
            }
        }

        private static void EnglishTexts()
        {
            UiText.English = true;
            try
            {
                Must(GitHubReleases.Spoken("20261227-091649") == "27 Dec 2026, 09:16", "Englisches Datum");
                Must(GitHubReleases.Megabytes(1934L * 1048576) == "1,934 MB", "Englische Zahlen");
                Must(GitHubReleases.Pace(1048576, 104857600, 10) == "1 MB of 100 MB  ·  0.1 MB/s  ·  about 17 min left", "Englisches Tempo");
                Must(GitHubReleases.Refusal(429, null, null, DateTime.UtcNow).EndsWith("Please try again later.", StringComparison.Ordinal), "Englische Wartezeit");
                Layout();
            }
            finally { UiText.English = false; }
        }

        private static void Inspect(Control parent, float factor, string where)
        {
            List<Control> seen = new List<Control>();
            foreach (Control child in parent.Controls)
            {
                string name = where + " " + child.GetType().Name + " \"" + child.Text + "\"";
                Must(child.Left >= 0 && child.Width > 0 && child.Right <= parent.ClientSize.Width, name + " ragt seitlich hinaus");
                if (parent is HarborCard) Must(child.Top >= 0 && child.Bottom <= parent.ClientSize.Height, name + " ragt aus der Karte");
                foreach (Control other in seen) Must(!child.Bounds.IntersectsWith(other.Bounds), name + " überdeckt \"" + other.Text + "\"");
                seen.Add(child);
                HarborText text = child as HarborText;
                if (text != null) Must(text.Measure(text.Width) <= text.Height, name + " ist abgeschnitten");
                if (child is HarborButton || child is TextBox)
                {
                    int need = TextRenderer.MeasureText(child.Text, child.Font, new Size(int.MaxValue, int.MaxValue), TextFormatFlags.NoPadding | TextFormatFlags.SingleLine).Width;
                    Must(need + (child is HarborButton ? (int)(12 * factor) : 0) <= child.Width, name + " ist zu schmal");
                }
                Inspect(child, factor, where);
            }
        }
    }
}
