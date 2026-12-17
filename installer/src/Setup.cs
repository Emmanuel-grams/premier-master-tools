// Premier Master Tools - Windows setup.
// One program does everything: install, update, uninstall (from Settings > Apps), and a silent mode.
// It installs for the signed-in user only, so it never needs administrator rights.
// C# 5 (the compiler built into Windows), .NET Framework 4.5 or later (part of Windows 10 and 11).

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

namespace PMTSetup
{
    static class Product
    {
        public const string Name = "Premier Master Tools";
        public const string Id = "com.eg.premiermastertools";
        public const string Publisher = "EG";
        public const string AppKey = "PremierMasterTools";
        public static string Version { get { return BuildInfo.Version; } }
    }

    class Options
    {
        public bool Silent, Uninstall, RemoveData, Relocated;
        public string TestRoot;   // puts every folder and registry key under this folder / a test key (for testing)
        public string Snapshot;   // SNAPSHOT builds only: write a picture of every page to this folder
        public string Theme;      // dark | light | contrast (SNAPSHOT builds)
        public float Scale;       // SNAPSHOT builds: 1, 1.5, 2

        public static Options Parse(string[] args)
        {
            var o = new Options();
            foreach (string raw in args)
            {
                string a = raw.Trim();
                if (a.StartsWith("--")) a = "/" + a.Substring(2);   // -S, --silent and /S all work
                else if (a.StartsWith("-")) a = "/" + a.Substring(1);
                string low = a.ToLowerInvariant();
                if (low == "/s" || low == "/silent" || low == "/quiet" || low == "/verysilent") o.Silent = true;
                else if (low == "/uninstall") o.Uninstall = true;
                else if (low == "/removedata") o.RemoveData = true;
                else if (low == "/relocated") o.Relocated = true;
                else if (low.StartsWith("/test=")) o.TestRoot = Path.GetFullPath(a.Substring(6).Trim('"'));
                else if (low.StartsWith("/snapshot=")) o.Snapshot = Path.GetFullPath(a.Substring(10).Trim('"'));
                else if (low.StartsWith("/theme=")) o.Theme = low.Substring(7);
                else if (low.StartsWith("/scale=")) { float f; if (float.TryParse(low.Substring(7), System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out f)) o.Scale = f; }
            }
            return o;
        }

        public string ToArgs()
        {
            var sb = new StringBuilder();
            if (Uninstall) sb.Append(" /uninstall");
            if (Silent) sb.Append(" /S");
            if (RemoveData) sb.Append(" /removedata");
            if (TestRoot != null) sb.Append(" \"/test=" + TestRoot + "\"");
            return sb.ToString().Trim();
        }
    }

    /// <summary>Every place setup writes to. A test root moves all of them out of the way.</summary>
    class Paths
    {
        public readonly string Extensions, Target, Staging, Program, Data, Reg;
        public readonly bool Test;

        public Paths(string testRoot)
        {
            Test = testRoot != null;
            string roaming = Test ? Path.Combine(testRoot, "Roaming") : Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
            string local = Test ? Path.Combine(testRoot, "Local") : Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            Extensions = Path.Combine(roaming, @"Adobe\CEP\extensions");
            Target = Path.Combine(Extensions, Product.Id);
            // staging lives beside, not inside, the extensions folder: Premiere would load a second copy from there
            Staging = Path.Combine(roaming, @"Adobe\CEP\.pmt-setup");
            Program = Path.Combine(local, @"Programs\Premier Master Tools");
            Data = Path.Combine(roaming, @"EG\PremierMasterTools");
            Reg = Test ? @"Software\EG\PremierMasterTools-SetupTest" : "Software";
        }

        public string UninstallKey { get { return Reg + @"\Microsoft\Windows\CurrentVersion\Uninstall\" + Product.AppKey; } }
        public string Uninstaller { get { return Path.Combine(Program, "Uninstall.exe"); } }
        public string CsxsKey(int v) { return Reg + @"\Adobe\CSXS." + v; }
    }

    class Helper
    {
        public string Name, Use, Detail, Command;
        public bool Ready;
    }

    /// <summary>What setup found on this computer.</summary>
    class Facts
    {
        public string Installed;        // installed version, or null
        public bool Linked;             // a development link to a project folder
        public string PremierePath;     // newest Adobe Premiere Pro.exe, or null
        public string PremiereName;     // "Premiere Pro 2025"
        public bool PremiereRunning;
        public List<Helper> Helpers;    // null until checked

        public static Facts Read(Paths p)
        {
            var f = new Facts();
            f.Installed = Engine.InstalledVersion(p);
            f.Linked = Engine.IsLink(p.Target);
            string name;
            f.PremierePath = Checks.FindAdobeApp("Adobe Premiere Pro", "Adobe Premiere Pro.exe", out name);
            f.PremiereName = name;
            f.PremiereRunning = Checks.PremiereRunning();
            return f;
        }
    }

    static class Checks
    {
        public static string FindOnPath(string exe)
        {
            string path = Environment.GetEnvironmentVariable("PATH") ?? "";
            foreach (string dir in path.Split(';'))
            {
                string d = dir.Trim().Trim('"');
                if (d.Length == 0) continue;
                // the "python.exe" in WindowsApps only opens the Microsoft Store
                if (d.IndexOf("WindowsApps", StringComparison.OrdinalIgnoreCase) >= 0) continue;
                try { string f = Path.Combine(Environment.ExpandEnvironmentVariables(d), exe); if (File.Exists(f)) return f; }
                catch (ArgumentException) { }
            }
            return null;
        }

        /// <summary>The newest "Adobe X 20NN" folder in Program Files that holds the program.</summary>
        public static string FindAdobeApp(string folderPrefix, string exe, out string name)
        {
            name = null;
            string best = null; string bestKey = null;
            var roots = new List<string>();
            roots.Add(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Adobe"));
            string w6432 = Environment.GetEnvironmentVariable("ProgramW6432");
            if (!string.IsNullOrEmpty(w6432)) roots.Add(Path.Combine(w6432, "Adobe"));
            foreach (string root in roots)
            {
                if (!Directory.Exists(root)) continue;
                string[] dirs;
                try { dirs = Directory.GetDirectories(root, folderPrefix + "*"); } catch { continue; }
                foreach (string d in dirs)
                {
                    string f = Path.Combine(d, exe);
                    if (!File.Exists(f)) continue;
                    string folder = Path.GetFileName(d);
                    bool beta = folder.IndexOf("beta", StringComparison.OrdinalIgnoreCase) >= 0;
                    var m = Regex.Match(folder, @"(\d{4})");
                    string key = (beta ? "0" : "1") + (m.Success ? m.Groups[1].Value : "0000");
                    if (bestKey == null || string.CompareOrdinal(key, bestKey) > 0)
                    {
                        bestKey = key; best = f;
                        name = folder.StartsWith("Adobe ") ? folder.Substring(6) : folder;
                    }
                }
            }
            return best;
        }

        public static bool PremiereRunning()
        {
            try { return Process.GetProcessesByName("Adobe Premiere Pro").Length > 0; } catch { return false; }
        }

        public static string Python()
        {
            string py = FindOnPath("python.exe");
            if (py != null) return py;
            py = FindOnPath("py.exe");
            if (py != null) return py;
            string win = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "py.exe");
            return File.Exists(win) ? win : null;
        }

        static bool Runs(string exe, string args, int ms)
        {
            try
            {
                var si = new ProcessStartInfo(exe, args);
                si.UseShellExecute = false; si.CreateNoWindow = true;
                si.RedirectStandardError = true; si.RedirectStandardOutput = true;
                using (var p = Process.Start(si))
                {
                    p.StandardOutput.ReadToEndAsync(); p.StandardError.ReadToEndAsync();
                    if (!p.WaitForExit(ms)) { try { p.Kill(); } catch { } return false; }
                    return p.ExitCode == 0;
                }
            }
            catch { return false; }
        }

        /// <summary>Optional programs some tools use. Takes a few seconds (it starts Python), so run it off the UI thread.</summary>
        public static List<Helper> Helpers()
        {
            var list = new List<Helper>();

            var w = new Helper { Name = "Whisper", Use = "Transcripts on this computer" };
            string py = Python();
            if (py == null)
            {
                w.Detail = "Needs Python 3.9 or later, then this command:";
                w.Command = "pip install faster-whisper";
            }
            else
            {
                string pre = Path.GetFileName(py).Equals("py.exe", StringComparison.OrdinalIgnoreCase) ? "-3 " : "";
                w.Ready = Runs(py, pre + "-c \"import faster_whisper\"", 20000) || Runs(py, pre + "-c \"import whisper\"", 20000);
                if (w.Ready) w.Detail = "Ready";
                else { w.Detail = "Python is here. Install Whisper with:"; w.Command = "pip install faster-whisper"; }
            }
            list.Add(w);

            var ff = new Helper { Name = "FFmpeg", Use = "B-roll selector and Music video" };
            ff.Ready = FindOnPath("ffmpeg.exe") != null;
            if (ff.Ready) ff.Detail = "Ready";
            else { ff.Detail = "Not found. Install it with:"; ff.Command = "winget install Gyan.FFmpeg"; }
            list.Add(ff);

            string ameName;
            var ame = new Helper { Name = "Media Encoder", Use = "Proxies and batch export" };
            ame.Ready = FindAdobeApp("Adobe Media Encoder", "Adobe Media Encoder.exe", out ameName) != null;
            ame.Detail = ame.Ready ? ameName + " found" : "Not found. Install it from the Creative Cloud app.";
            list.Add(ame);

            return list;
        }
    }

    class Engine
    {
        readonly Paths p;
        public Action<double, string> Progress = delegate { };
        static readonly StringBuilder log = new StringBuilder();

        public Engine(Paths paths) { p = paths; }

        public static void Log(string text)
        {
            lock (log) log.AppendLine(DateTime.Now.ToString("HH:mm:ss.fff") + "  " + text);
        }

        public static void SaveLog(Paths p)
        {
            try
            {
                string dir = p.Test ? Path.GetDirectoryName(p.Program) : Path.GetTempPath();
                Directory.CreateDirectory(dir);
                lock (log) File.AppendAllText(Path.Combine(dir, "PremierMasterTools-Setup.log"), log.ToString(), Encoding.UTF8);
            }
            catch { }
        }

        void Report(double f, string words) { Log(words); Progress(f, words); }

        public static bool IsLink(string dir)
        {
            try { return Directory.Exists(dir) && (File.GetAttributes(dir) & FileAttributes.ReparsePoint) != 0; }
            catch { return false; }
        }

        public static string InstalledVersion(Paths p)
        {
            try
            {
                using (var k = Registry.CurrentUser.OpenSubKey(p.UninstallKey))
                {
                    if (k != null)
                    {
                        string v = k.GetValue("DisplayVersion") as string;
                        if (!string.IsNullOrEmpty(v) && Directory.Exists(p.Target)) return v;
                    }
                }
                string man = Path.Combine(p.Target, @"CSXS\manifest.xml");
                if (File.Exists(man))
                {
                    var m = Regex.Match(File.ReadAllText(man), "ExtensionBundleVersion=\"([^\"]+)\"");
                    return m.Success ? m.Groups[1].Value : "unknown";
                }
            }
            catch (Exception e) { Log("Reading the installed version failed: " + e.Message); }
            return null;
        }

        /// <summary>1 when a is newer than b, -1 when older, 0 when the same or unknown.</summary>
        public static int CompareVersions(string a, string b)
        {
            Version va, vb;
            if (!System.Version.TryParse(a ?? "", out va) || !System.Version.TryParse(b ?? "", out vb)) return 0;
            return va.CompareTo(vb);
        }

        static void RemoveTree(string dir)
        {
            if (!Directory.Exists(dir)) return;
            if (IsLink(dir)) { Directory.Delete(dir, false); return; }   // a link: remove the link, never what it points to
            foreach (string sub in Directory.GetDirectories(dir)) RemoveTree(sub);
            foreach (string f in Directory.GetFiles(dir))
            {
                File.SetAttributes(f, FileAttributes.Normal);
                File.Delete(f);
            }
            Directory.Delete(dir, false);
        }

        static void TryRemoveTree(string dir)
        {
            try { RemoveTree(dir); } catch (Exception e) { Log("Could not remove " + dir + ": " + e.Message); }
        }

        /// <summary>Premiere loads panels that aren't signed by Adobe only with PlayerDebugMode = 1 (per CEP version, this user only).</summary>
        public void AllowUnsignedPanels()
        {
            for (int v = 9; v <= 13; v++)
            {
                using (var k = Registry.CurrentUser.CreateSubKey(p.CsxsKey(v)))
                    k.SetValue("PlayerDebugMode", "1", RegistryValueKind.String);
            }
            Log("PlayerDebugMode = 1 for CSXS.9 to CSXS.13");
        }

        public void Install()
        {
            Log("Install " + Product.Version + " to " + p.Target);
            Report(0.02, "Letting Premiere Pro load the panel…");
            AllowUnsignedPanels();

            string fresh = Path.Combine(p.Staging, "new"), old = Path.Combine(p.Staging, "old");
            TryRemoveTree(p.Staging);   // left over from a setup that was stopped
            Directory.CreateDirectory(fresh);
            long bytes = Extract(fresh);

            Report(0.88, "Replacing the earlier version…");
            Directory.CreateDirectory(p.Extensions);
            if (Directory.Exists(p.Target))
            {
                if (IsLink(p.Target)) Directory.Delete(p.Target, false);
                else Directory.Move(p.Target, old);
            }
            try { Directory.Move(fresh, p.Target); }
            catch
            {
                if (Directory.Exists(old) && !Directory.Exists(p.Target)) Directory.Move(old, p.Target);   // put the earlier version back
                throw;
            }
            TryRemoveTree(p.Staging);

            Report(0.94, "Adding it to Installed apps…");
            Register(bytes);
            Report(1, "Installed");
        }

        long Extract(string dest)
        {
            using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("payload.zip"))
            {
                if (s == null) throw new InvalidDataException("This setup file is damaged: the panel files are missing. Download it again.");
                using (var zip = new ZipArchive(s, ZipArchiveMode.Read))
                {
                    string root = Path.GetFullPath(dest).TrimEnd('\\') + "\\";
                    int n = zip.Entries.Count, i = 0;
                    long total = 0;
                    foreach (ZipArchiveEntry e in zip.Entries)
                    {
                        i++;
                        string full = Path.GetFullPath(Path.Combine(dest, e.FullName.Replace('/', '\\')));
                        if (!full.StartsWith(root, StringComparison.OrdinalIgnoreCase))
                            throw new InvalidDataException("This setup file is damaged (" + e.FullName + "). Download it again.");
                        if (e.FullName.EndsWith("/")) { Directory.CreateDirectory(full); continue; }
                        Directory.CreateDirectory(Path.GetDirectoryName(full));
                        using (Stream src = e.Open())
                        using (FileStream dst = File.Create(full)) src.CopyTo(dst);
                        File.SetLastWriteTime(full, e.LastWriteTime.LocalDateTime);
                        total += e.Length;
                        if (i % 6 == 0 || i == n)
                            Report(0.06 + 0.8 * i / n, string.Format("Copying files ({0} of {1})…", i, n));
                    }
                    return total;
                }
            }
        }

        void Register(long bytes)
        {
            Directory.CreateDirectory(p.Program);
            string self = Assembly.GetExecutingAssembly().Location;
            string exe = p.Uninstaller;
            if (!string.Equals(Path.GetFullPath(self), Path.GetFullPath(exe), StringComparison.OrdinalIgnoreCase))
                File.Copy(self, exe, true);
            string test = p.Test ? " \"/test=" + Path.GetDirectoryName(Path.GetDirectoryName(Path.GetDirectoryName(p.Program))) + "\"" : "";
            using (var k = Registry.CurrentUser.CreateSubKey(p.UninstallKey))
            {
                k.SetValue("DisplayName", Product.Name);
                k.SetValue("DisplayVersion", Product.Version);
                k.SetValue("Publisher", Product.Publisher);
                k.SetValue("DisplayIcon", exe + ",0");
                k.SetValue("InstallLocation", p.Target);
                k.SetValue("UninstallString", "\"" + exe + "\" /uninstall" + test);
                k.SetValue("QuietUninstallString", "\"" + exe + "\" /uninstall /S" + test);
                k.SetValue("InstallDate", DateTime.Now.ToString("yyyyMMdd"));
                k.SetValue("EstimatedSize", (int)Math.Max(1, bytes / 1024), RegistryValueKind.DWord);
                k.SetValue("NoModify", 1, RegistryValueKind.DWord);
                k.SetValue("NoRepair", 1, RegistryValueKind.DWord);
            }
            Log("Registered in Installed apps: " + exe);
        }

        public void Uninstall(bool removeData)
        {
            Log("Uninstall" + (removeData ? ", deleting data" : ""));
            Report(0.1, "Removing the panel…");
            if (Directory.Exists(p.Target)) RemoveTree(p.Target);
            TryRemoveTree(p.Staging);
            if (removeData)
            {
                Report(0.5, "Deleting your settings…");
                if (Directory.Exists(p.Data)) RemoveTree(p.Data);
                try
                {
                    string eg = Path.GetDirectoryName(p.Data);
                    if (Directory.Exists(eg) && Directory.GetFileSystemEntries(eg).Length == 0) Directory.Delete(eg);
                }
                catch { }
            }
            Report(0.8, "Removing it from Installed apps…");
            Registry.CurrentUser.DeleteSubKeyTree(p.UninstallKey, false);
            // PlayerDebugMode stays: other unsigned panels may need it
            RemoveProgramFolder();
            Report(1, "Removed");
        }

        /// <summary>The uninstaller's own folder. It runs from a copy in Temp (see Program), so the folder can go.</summary>
        void RemoveProgramFolder()
        {
            for (int i = 0; i < 20 && Directory.Exists(p.Program); i++)
            {
                try { RemoveTree(p.Program); }
                catch (Exception e) { if (i == 19) Log("Could not remove " + p.Program + ": " + e.Message); else Thread.Sleep(250); }
            }
            try
            {
                string parent = Path.GetDirectoryName(p.Program);
                if (Directory.Exists(parent) && Directory.GetFileSystemEntries(parent).Length == 0 && p.Test) Directory.Delete(parent);
            }
            catch { }
        }
    }

    static class Program
    {
        [STAThread]
        static int Main(string[] args)
        {
            Options o = Options.Parse(args);
            var paths = new Paths(o.TestRoot);
            Engine.Log("Setup " + Product.Version + " started: " + string.Join(" ", args));

            // The uninstaller can't delete the folder it runs from: run a copy from Temp instead.
            if (o.Uninstall && !o.Relocated && RunsFrom(paths.Program))
            {
                try
                {
                    string copy = Path.Combine(Path.GetTempPath(), "PremierMasterTools-Uninstall-" + Guid.NewGuid().ToString("N").Substring(0, 8) + ".exe");
                    File.Copy(Assembly.GetExecutingAssembly().Location, copy, true);
                    var si = new ProcessStartInfo(copy, o.ToArgs() + " /relocated");
                    si.UseShellExecute = false;
                    // don't wait for it: this copy must close so the folder it runs from can be deleted
                    Process.Start(si).Dispose();
                    return 0;
                }
                catch (Exception e) { Engine.Log("Could not start from Temp: " + e.Message); }
            }

            int code;
            if (o.Silent) code = RunSilent(o, paths);
            else
            {
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                Theme.Init(o.Theme, o.Scale);
#if SNAPSHOT
                if (o.Snapshot != null)
                {
                    try { return Shots.Run(o, paths); }
                    catch (Exception e) { Directory.CreateDirectory(o.Snapshot); File.WriteAllText(Path.Combine(o.Snapshot, "error.txt"), e.ToString()); return 2; }
                }
#endif
                Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
                Application.ThreadException += delegate (object s, ThreadExceptionEventArgs e)
                {
                    Engine.Log("Unexpected: " + e.Exception);
                    Engine.SaveLog(paths);
                    MessageBox.Show("Something went wrong in setup: " + e.Exception.Message + "\n\nNothing was half installed. The details are in PremierMasterTools-Setup.log in your Temp folder.",
                        Product.Name + " Setup", MessageBoxButtons.OK, MessageBoxIcon.Error);
                };
                var form = new MainForm(o, paths);
                Application.Run(form);
                code = form.ExitCode;
            }
            Engine.SaveLog(paths);
            if (o.Relocated) DeleteSelfLater();
            return code;
        }

        static bool RunsFrom(string dir)
        {
            try
            {
                string me = Path.GetDirectoryName(Path.GetFullPath(Assembly.GetExecutingAssembly().Location));
                return string.Equals(me.TrimEnd('\\'), Path.GetFullPath(dir).TrimEnd('\\'), StringComparison.OrdinalIgnoreCase);
            }
            catch { return false; }
        }

        static int RunSilent(Options o, Paths p)
        {
            var engine = new Engine(p);
            try
            {
                if (o.Uninstall) engine.Uninstall(o.RemoveData);
                else engine.Install();
                return 0;
            }
            catch (Exception e)
            {
                Engine.Log("Failed: " + e);
                return 1;
            }
        }

        /// <summary>The copy in Temp deletes itself a moment after it closes.</summary>
        static void DeleteSelfLater()
        {
            try
            {
                string me = Assembly.GetExecutingAssembly().Location;
                var si = new ProcessStartInfo("cmd.exe", "/d /c ping 127.0.0.1 -n 3 >nul & del /f /q \"" + me + "\"");
                si.CreateNoWindow = true; si.UseShellExecute = false; si.WindowStyle = ProcessWindowStyle.Hidden;
                Process.Start(si);
            }
            catch { }
        }
    }
}
