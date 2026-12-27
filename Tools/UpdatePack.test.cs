// Offline check of UpdatePack.cs with an own short-lived signer in a temporary folder.
// Needs the project folder as its only argument, for runtime\node\node.exe, Release.cjs and CheckUpdate.cjs.
// The last check performs a real swap of the fixture. A copy of this program stands in for the game.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using Files = System.Collections.Generic.List<System.Collections.Generic.KeyValuePair<string, byte[]>>;

namespace Clawtillery
{
    static class UpdatePackTests
    {
        const string First = "20261225-180000", Last = "20261226-090000", Older = "20261224-120000";
        const string Runtime = "ClawtilleryUE/runtime/", Host = Runtime + "Host.cjs", Top = "Clawtillery/";
        const int Block = 256 * 1024;
        static readonly string Self = Assembly.GetExecutingAssembly().Location;
        static readonly byte[] Profile = Encoding.UTF8.GetBytes("{\"name\":\"\u00d6lprinz\",\"team\":[\"Miezi\"]}\r\n");
        static RSACng key;
        static string home, root, parent;
        static byte[] verifier, helper;
        static int failed;

        static int Main(string[] args)
        {
            if (Path.GetFileName(Self) == "ClawtilleryUE.exe") return Restarted();
            if (args.Length == 4 && args[0] == "--install")
            {
                // Ends right after Install, as the window has to.
                UpdatePack.Prepare(args[1], args[2], args[3], null, CancellationToken.None).Install();
                return 0;
            }
            if (args.Length != 1 || !File.Exists(Path.Combine(args[0], "runtime", "node", "node.exe")))
            {
                Console.WriteLine("Usage: UpdatePack-tests.exe PROJECT (with runtime\\node\\node.exe)");
                return 2;
            }
            home = Path.Combine(Path.GetTempPath(), "Clawtillery-Paket-" + Guid.NewGuid().ToString("N").Substring(0, 8));
            parent = Path.Combine(home, "Spiele f\u00fcr G\u00e4ste");
            root = Path.Combine(parent, "Clawtillery");
            try
            {
                using (key = new RSACng(3072))
                {
                    Install(args[0]);
                    Run();
                }
            }
            finally { Clean(); }
            Console.WriteLine(failed == 0 ? "UpdatePack OK" : failed + " failed");
            return failed == 0 ? 0 : 1;
        }

        // Runs instead of the game after the swap. The name of its folder tells which version was started.
        static int Restarted()
        {
            string folder = Path.GetDirectoryName(Self);
            File.WriteAllText(Path.Combine(Path.GetDirectoryName(folder), "gestartet-" + Path.GetFileName(folder) + ".txt"), "ok");
            return 0;
        }

        static void Run()
        {
            Files files = Package(Last);
            byte[] list = Seal(files, Last);
            string good = Zip("gut", files, list, null);

            Check("installed version", delegate { Equal(First, UpdatePack.Local(root)); });
            Check("Fastest can expand signed PCM and game data", delegate
            {
                var sound = new byte[700000];
                new Random(826).NextBytes(sound);
                Files audio = Package(Last);
                audio.Add(new KeyValuePair<string,byte[]>(Runtime + "Music/menu.pcm", sound));
                string packed = Zip("musik", audio, Seal(audio, Last), null);
                using (var update = UpdatePack.Prepare(root, packed, Last, null, CancellationToken.None))
                    Equal(Last, update.Version);
                Equal(0, Stages());
            });
            Check("prepare and discard", delegate
            {
                int last = -1;
                bool ordered = true;
                var update = UpdatePack.Prepare(root, good, Last, delegate(string text, int percent)
                {
                    if (percent < last || percent > 100 || String.IsNullOrEmpty(text)) ordered = false;
                    last = percent;
                }, CancellationToken.None);
                Equal(Last, update.Version);
                Equal(1, Stages());
                Equal(100, last);
                Equal(true, ordered);
                update.Dispose();
                update.Dispose();
                Equal(0, Stages());
                Throws(delegate { update.Install(); });
            });
            Check("backslashes and a local ZIP without expected version", delegate
            {
                string zip = Zip("powershell", files, list, delegate(string name) { return name.Replace('/', '\\'); });
                using (var update = UpdatePack.Prepare(root, zip, null, null, CancellationToken.None)) Equal(Last, update.Version);
            });

            Refused("other version than offered", good, "20261226-090001");
            Refused("malformed expected version", good, "v0.1.0-" + Last);
            Refused("same version", Zip("gleich", Package(First), Seal(Package(First), First), null), null);
            Refused("older version", Zip("alt", Package(Older), Seal(Package(Older), Older), null), null);

            string envelope = Encoding.UTF8.GetString(list);
            Refused("forged signature", Zip("signatur", files,
                Encoding.UTF8.GetBytes(Regex.Replace(envelope, "\"signature\":\"[^\"]+\"", "\"signature\":\"" + new String('A', 512) + "\"")), null), null);
            Refused("oversized list", Zip("liste", files, new byte[400 * 1024], null), null);

            Files more = Package(Last);
            more.Add(Pair("unexpected.dll", "fixture"));
            Refused("additional file", Zip("mehr", more, list, null), null);
            Files less = Package(Last);
            less.RemoveAt(less.Count - 1);
            Refused("missing file", Zip("weniger", less, list, null), null);
            Refused("changed file of the same size", Zip("inhalt", Replaced(Host, new String('x', Last.Length)), list, null), null);
            Refused("longer file", Zip("lang", Replaced(Host, Last + "x"), list, null), null);
            Refused("other spelling", Zip("schreibweise", files, list, delegate(string name)
            {
                return name == Top + Host ? Top + Runtime + "host.cjs" : name;
            }), null);
            Refused("other top folder", Zip("ordner", files, list, delegate(string name) { return "Spiel/" + name.Substring(Top.Length); }), null);

            foreach (string name in new string[] { "leer/", "../flucht.txt", "C:/flucht.txt", Host, Host.ToUpperInvariant() })
            {
                Files odd = Package(Last);
                odd.Add(Pair(name, name.EndsWith("/", StringComparison.Ordinal) ? "" : "fixture"));
                Refused("entry " + name, Zip("name" + Guid.NewGuid().ToString("N"), odd, list, null), null);
                // The count alone must not be what stops it.
                odd.RemoveAt(odd.Count - 2);
                Refused("exchanged entry " + name, Zip("tausch" + Guid.NewGuid().ToString("N"), odd, list, null), null);
            }
            Equal(false, File.Exists(Path.Combine(parent, "flucht.txt")));

            Refused("symbolic link", Patched(good, "link", 38, new byte[] { 0, 0, 0xFF, 0xA1 }), null);
            Refused("reparse point", Patched(good, "reparse", 38, new byte[] { 0, 4, 0, 0 }), null);
            Refused("encrypted entry", Patched(good, "geheim", 8, new byte[] { 1, 0 }), null);
            byte[] bytes = File.ReadAllBytes(good);
            string cut = Path.Combine(home, "kurz.zip");
            Array.Resize(ref bytes, bytes.Length / 2);
            File.WriteAllBytes(cut, bytes);
            Refused("incomplete download", cut, null);
            File.WriteAllText(cut, "<html>");
            Refused("no ZIP", cut, null);
            Refused("missing ZIP", Path.Combine(home, "fehlt.zip"), null);

            Check("cancel removes the copy", delegate
            {
                using (var source = new CancellationTokenSource())
                {
                    bool cancelled = false;
                    try
                    {
                        UpdatePack.Prepare(root, good, Last, delegate(string text, int percent) { if (percent > 2) source.Cancel(); }, source.Token).Dispose();
                    }
                    catch (OperationCanceledException) { cancelled = true; }
                    Equal(true, cancelled);
                    Equal(0, Stages());
                }
            });
            Check("an open game prevents the installation and keeps the prepared copy", delegate
            {
                using (var update = UpdatePack.Prepare(root, good, Last, null, CancellationToken.None))
                {
                    using (new FileStream(Path.Combine(root, "ClawtilleryUE.exe"), FileMode.Open, FileAccess.Read, FileShare.Read))
                        for (int i = 0; i < 2; ++i) Throws(delegate { update.Install(); }, "l\u00e4uft noch");
                    Equal(1, Stages());
                }
                Equal(0, Stages());
            });
            Check("files of others stay when the copy is discarded", delegate
            {
                var update = UpdatePack.Prepare(root, good, Last, null, CancellationToken.None);
                string stage = Directory.GetDirectories(parent, ".Claw-new-*")[0], extra = Path.Combine(stage, "fremd.txt");
                File.WriteAllText(extra, "fixture");
                Throws(delegate
                {
                    File.Delete(Path.Combine(stage, "Clawtillery.release"));
                    update.Install();
                }, "neu vorbereiten");
                update.Dispose();
                Equal(true, File.Exists(extra));
                Equal(1, Directory.GetFileSystemEntries(stage).Length);
                File.Delete(extra);
                Directory.Delete(stage, false);
            });
            Equal(First, UpdatePack.Local(root));

            Check("real swap with profile, backup and restart", delegate { Swap(good, list); });
        }

        static void Swap(string zip, byte[] list)
        {
            string temp = Path.Combine(home, "Temp"), marker = Path.Combine(parent, "gestartet-Clawtillery.txt");
            Directory.CreateDirectory(temp);
            var start = new ProcessStartInfo(Self, "--install \"" + root + "\" \"" + zip + "\" " + Last) {
                UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = home
            };
            // The helper copies of the swap stay inside the fixture and go with it.
            start.EnvironmentVariables["TEMP"] = temp;
            start.EnvironmentVariables["TMP"] = temp;
            using (var process = Process.Start(start))
            {
                Equal(true, process.WaitForExit(120000));
                Equal(0, process.ExitCode);
            }
            for (int i = 0; i < 300 && !File.Exists(marker); ++i) Thread.Sleep(200);
            Equal(true, File.Exists(marker));
            Same(list, File.ReadAllBytes(Path.Combine(root, "Clawtillery.release")));
            Same(Encoding.UTF8.GetBytes(Last), File.ReadAllBytes(Path.Combine(root, Host.Replace('/', '\\'))));
            Same(Profile, File.ReadAllBytes(Path.Combine(root, "Clawtillery.json")));
            string[] backup = Directory.GetDirectories(parent, "Clawtillery-Vorher-" + First + "-*");
            Equal(1, backup.Length);
            Same(Encoding.UTF8.GetBytes(First), File.ReadAllBytes(Path.Combine(backup[0], Host.Replace('/', '\\'))));
            Same(Profile, File.ReadAllBytes(Path.Combine(backup[0], "Clawtillery.json")));
            Equal(0, Stages());
        }

        // ---- Fixture ----

        static void Install(string project)
        {
            string source = File.ReadAllText(Path.Combine(project, "runtime", "Release.cjs"), Encoding.UTF8);
            string test = Regex.Replace(source, "pin=\"[^\"]+\";", "pin=\"" + PublicKey() + "\";");
            if (test == source) throw new Exception("Release.cjs has no pin");
            verifier = new UTF8Encoding(false).GetBytes(test);
            helper = File.ReadAllBytes(Path.Combine(project, "runtime", "CheckUpdate.cjs"));
            Files files = Package(First);
            int node = files.FindIndex(delegate(KeyValuePair<string, byte[]> file) { return file.Key == Runtime + "node/node.exe"; });
            files[node] = new KeyValuePair<string, byte[]>(files[node].Key, File.ReadAllBytes(Path.Combine(project, "runtime", "node", "node.exe")));
            foreach (KeyValuePair<string, byte[]> file in files)
            {
                string path = Path.Combine(root, file.Key.Replace('/', '\\'));
                Directory.CreateDirectory(Path.GetDirectoryName(path));
                File.WriteAllBytes(path, file.Value);
            }
            File.WriteAllBytes(Path.Combine(root, "Clawtillery.release"), Seal(files, First));
            File.WriteAllBytes(Path.Combine(root, "Clawtillery.json"), Profile);
        }

        static Files Package(string release)
        {
            var speech = new byte[2 * Block + 7];
            for (int i = 0; i < speech.Length; ++i) speech[i] = (byte)(i * 31 >> 3);
            return new Files {
                new KeyValuePair<string, byte[]>("ClawtilleryUE.exe", File.ReadAllBytes(Self)),
                Pair("ClawtilleryUE/Binaries/Win64/ClawtilleryUE-Win64-Shipping.exe", "UE fixture"),
                Pair(Host, release),
                new KeyValuePair<string, byte[]>(Runtime + "Release.cjs", verifier),
                new KeyValuePair<string, byte[]>(Runtime + "CheckUpdate.cjs", helper),
                Pair(Runtime + "node/node.exe", "node fixture"),
                Pair("art/empty", ""),
                new KeyValuePair<string, byte[]>("art/speech", speech)
            };
        }

        static KeyValuePair<string, byte[]> Pair(string name, string text)
        {
            return new KeyValuePair<string, byte[]>(name, Encoding.UTF8.GetBytes(text));
        }

        static Files Replaced(string name, string text)
        {
            Files files = Package(Last);
            for (int i = 0; i < files.Count; ++i) if (files[i].Key == name) files[i] = Pair(name, text);
            return files;
        }

        static byte[] Seal(Files files, string release)
        {
            var rows = new List<object>();
            using (var sha = SHA256.Create())
            {
                foreach (KeyValuePair<string, byte[]> file in files)
                {
                    var digests = new List<string>();
                    for (int i = 0; i < file.Value.Length; i += Block)
                        digests.Add(Convert.ToBase64String(sha.ComputeHash(file.Value, i, Math.Min(Block, file.Value.Length - i)))
                            .TrimEnd('=').Replace('+', '-').Replace('/', '_'));
                    rows.Add(new object[] { file.Key, file.Value.Length, digests });
                }
            }
            var json = new JavaScriptSerializer();
            byte[] data = Encoding.UTF8.GetBytes(json.Serialize(new Dictionary<string, object> {
                { "format", "claw-win64-1" }, { "release", release }, { "build", new String('c', 64) }, { "files", rows }
            }));
            byte[] proof = key.SignData(data, HashAlgorithmName.SHA256, RSASignaturePadding.Pss);
            return Encoding.UTF8.GetBytes(json.Serialize(new Dictionary<string, object> {
                { "data", Convert.ToBase64String(data) }, { "signature", Convert.ToBase64String(proof) }
            }));
        }

        static string Zip(string name, Files files, byte[] list, Func<string, string> rename)
        {
            string path = Path.Combine(home, name + ".zip");
            var all = new Files(files);
            all.Add(new KeyValuePair<string, byte[]>("Clawtillery.release", list));
            using (var stream = new FileStream(path, FileMode.CreateNew))
            using (var archive = new ZipArchive(stream, ZipArchiveMode.Create))
            {
                foreach (KeyValuePair<string, byte[]> file in all)
                {
                    string entry = Top + file.Key;
                    using (Stream target = archive.CreateEntry(rename == null ? entry : rename(entry), CompressionLevel.Fastest).Open())
                        target.Write(file.Value, 0, file.Value.Length);
                }
            }
            return path;
        }

        // Changes a field in the first record of the central directory.
        static string Patched(string zip, string name, int field, byte[] value)
        {
            byte[] data = File.ReadAllBytes(zip);
            int start = BitConverter.ToInt32(data, data.Length - 6);
            Equal(0x02014b50, BitConverter.ToInt32(data, start));
            Array.Copy(value, 0, data, start + field, value.Length);
            string path = Path.Combine(home, name + ".zip");
            File.WriteAllBytes(path, data);
            return path;
        }

        // SubjectPublicKeyInfo as the source text of a JavaScript string. The framework cannot export it.
        static string PublicKey()
        {
            RSAParameters value = key.ExportParameters(false);
            byte[] pair = Der(0x30, Der(2, Positive(value.Modulus)), Der(2, Positive(value.Exponent)));
            byte[] type = Der(0x30, Der(6, new byte[] { 0x2A, 0x86, 0x48, 0x86, 0xF7, 0x0D, 1, 1, 1 }), Der(5));
            string text = Convert.ToBase64String(Der(0x30, type, Der(3, new byte[] { 0 }, pair)));
            return "-----BEGIN PUBLIC KEY-----\\n" + Regex.Replace(text, ".{1,64}", "$0\\n") + "-----END PUBLIC KEY-----";
        }

        static byte[] Positive(byte[] number)
        {
            if (number[0] < 0x80) return number;
            var result = new byte[number.Length + 1];
            number.CopyTo(result, 1);
            return result;
        }

        static byte[] Der(byte tag, params byte[][] parts)
        {
            var body = new List<byte>();
            foreach (byte[] part in parts) body.AddRange(part);
            var result = new List<byte> { tag };
            if (body.Count >= 256) result.AddRange(new byte[] { 0x82, (byte)(body.Count >> 8) });
            else if (body.Count >= 128) result.Add(0x81);
            result.Add((byte)body.Count);
            result.AddRange(body);
            return result.ToArray();
        }

        // ---- Checks ----

        static int Stages() { return Directory.GetDirectories(parent, ".Claw-new-*").Length; }

        static void Check(string name, Action work)
        {
            try
            {
                work();
                Console.WriteLine("ok     " + name);
            }
            catch (Exception error)
            {
                failed++;
                Console.WriteLine("FAILED " + name + ": " + error.GetType().Name + " " + error.Message);
            }
        }

        static void Refused(string name, string zip, string expected)
        {
            Check(name, delegate
            {
                Throws(delegate { UpdatePack.Prepare(root, zip, expected, null, CancellationToken.None).Dispose(); });
                Equal(0, Stages());
            });
        }

        static void Throws(Action work, string text = "")
        {
            try { work(); }
            catch (InvalidOperationException error)
            {
                if (error.Message.Length < 20 || !error.Message.Contains(text) || error.Message.Contains(home))
                    throw new Exception("Unexpected message: " + error.Message);
                return;
            }
            throw new Exception("Accepted");
        }

        static void Equal(object expected, object actual)
        {
            if (!Object.Equals(expected, actual)) throw new Exception("Expected " + expected + ", found " + actual);
        }

        static void Same(byte[] expected, byte[] actual)
        {
            Equal(Convert.ToBase64String(expected), Convert.ToBase64String(actual));
        }

        // Only the folder created above. The swap may hold its node.exe for a moment longer.
        static void Clean()
        {
            for (int i = 0; i < 40 && Directory.Exists(home); ++i)
            {
                try { Directory.Delete(home, true); }
                catch (IOException) { Thread.Sleep(250); }
                catch (UnauthorizedAccessException) { Thread.Sleep(250); }
            }
            if (Directory.Exists(home)) Console.WriteLine("Left behind: " + home);
        }
    }
}
