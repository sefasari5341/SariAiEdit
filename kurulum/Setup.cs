// SarıAiEdit kurulumu. Derleme: kurulum/paketle.py (csc.exe, .NET Framework 4).
// Program dosyaları exe'nin sonuna eklenmiş ZIP'tir: [exe][zip][8 bayt zip uzunluğu]["SARIZIP1"].
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Management;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("SarıAiEdit kurulumu")]
[assembly: AssemblyProduct("SarıAiEdit")]
[assembly: AssemblyVersion("0.5.0.0")]

class SubStream : Stream {
    Stream s; long start, len, pos;
    public SubStream(Stream s, long start, long len) { this.s = s; this.start = start; this.len = len; }
    public override bool CanRead { get { return true; } } public override bool CanSeek { get { return true; } } public override bool CanWrite { get { return false; } }
    public override long Length { get { return len; } }
    public override long Position { get { return pos; } set { pos = value; } }
    public override void Flush() {}
    public override int Read(byte[] b, int o, int c) { if (pos >= len) return 0; if (pos + c > len) c = (int)(len - pos); s.Position = start + pos; int n = s.Read(b, o, c); pos += n; return n; }
    public override long Seek(long o, SeekOrigin r) { pos = r == SeekOrigin.Begin ? o : r == SeekOrigin.Current ? pos + o : len + o; return pos; }
    public override void SetLength(long v) { throw new NotSupportedException(); }
    public override void Write(byte[] b, int o, int c) { throw new NotSupportedException(); }
}

class Kurulum : Form {
    const string AD = "SarıAiEdit";
    const string KLASOR = "SariAiEdit";
    const string SURUM = "0.5.0";
    const string LISTE = "kurulum-dosyalari.txt";
    const string ANAHTAR = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\SariAiEdit";
    static readonly Color KOYU = Color.FromArgb(21, 23, 28), KART = Color.FromArgb(31, 35, 43), YAZI = Color.FromArgb(229, 231, 235),
        SOLUK = Color.FromArgb(154, 163, 178), KIRMIZI = Color.FromArgb(255, 77, 109), YESIL = Color.FromArgb(52, 211, 153), SARI = Color.FromArgb(242, 201, 76);
    TextBox yer; Label durum; Button sec, kur; ProgressBar bar; CheckBox ac; Label[] satir = new Label[4];
    long gereken; // bayt

    Kurulum() {
        Text = AD + " Kurulum " + SURUM; ClientSize = new Size(640, 500); FormBorderStyle = FormBorderStyle.FixedSingle; MaximizeBox = false;
        StartPosition = FormStartPosition.CenterScreen; BackColor = KOYU; ForeColor = YAZI; Font = new Font("Segoe UI", 10f);
        try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch {}
        using (var z = Ac()) foreach (var e in z.Entries) gereken += e.Length;
        Controls.Add(new Label { Text = AD, Location = new Point(26, 18), AutoSize = true, Font = new Font("Segoe UI", 20f, FontStyle.Bold) });
        Controls.Add(new Label { Text = "Video düzenleyiciyi bilgisayarınıza kurar. İnternet gerekmez.", Location = new Point(30, 60), AutoSize = true, ForeColor = SOLUK });
        Baslik("Bilgisayar kontrolü", 96);
        for (int i = 0; i < satir.Length; i++) { satir[i] = new Label { Location = new Point(30, 122 + i * 26), Size = new Size(580, 24), AutoEllipsis = true }; Controls.Add(satir[i]); }
        Baslik("Kurulum yeri", 238);
        yer = new TextBox { Location = new Point(30, 264), Width = 460, BackColor = KART, ForeColor = YAZI, BorderStyle = BorderStyle.FixedSingle, Text = Varsayilan() };
        yer.TextChanged += (s, e) => Kontrol(); Controls.Add(yer);
        sec = Dugme("Gözat…", new Point(500, 262), 110, KART);
        sec.Click += (s, e) => { using (var d = new FolderBrowserDialog()) if (d.ShowDialog() == DialogResult.OK) yer.Text = Path.Combine(d.SelectedPath, KLASOR); };
        Controls.Add(sec);
        bar = new ProgressBar { Location = new Point(30, 316), Size = new Size(580, 14), Visible = false }; Controls.Add(bar);
        durum = new Label { Location = new Point(30, 338), Size = new Size(580, 60), ForeColor = SOLUK }; Controls.Add(durum);
        ac = new CheckBox { Text = "Kurulum bitince SarıAiEdit'i aç", Location = new Point(30, 440), AutoSize = true, Checked = true, ForeColor = YAZI }; Controls.Add(ac);
        kur = Dugme("Kur", new Point(460, 432), 150, KIRMIZI); kur.Font = new Font("Segoe UI", 11f, FontStyle.Bold); kur.Click += (s, e) => Baslat(); Controls.Add(kur);
        AcceptButton = kur; Kontrol();
    }
    void Baslik(string t, int y) { Controls.Add(new Label { Text = t, Location = new Point(30, y), AutoSize = true, Font = new Font("Segoe UI", 10f, FontStyle.Bold) }); }
    Button Dugme(string t, Point p, int w, Color c) { var b = new Button { Text = t, Location = p, Size = new Size(w, 40), FlatStyle = FlatStyle.Flat, BackColor = c, ForeColor = Color.White, Cursor = Cursors.Hand }; b.FlatAppearance.BorderSize = 0; return b; }
    static string Varsayilan() {
        try { using (var k = Registry.CurrentUser.OpenSubKey(ANAHTAR)) if (k != null) { var y = k.GetValue("InstallLocation") as string; if (!string.IsNullOrEmpty(y) && Directory.Exists(y)) return y; } } catch {}
        return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", KLASOR);
    }
    void Satir(int i, int hal, string metin) { // 0 tamam, 1 uyarı, 2 engel
        satir[i].Text = (hal == 0 ? "✓  " : hal == 1 ? "!  " : "✗  ") + metin;
        satir[i].ForeColor = hal == 0 ? YESIL : hal == 1 ? SARI : KIRMIZI;
    }
    static string EkranKarti() {
        var adlar = new List<string>();
        try { using (var s = new ManagementObjectSearcher("SELECT Name FROM Win32_VideoController")) foreach (ManagementObject o in s.Get()) adlar.Add(Convert.ToString(o["Name"])); } catch {}
        return string.Join(", ", adlar.ToArray());
    }
    string kart;
    void Kontrol() {
        // OSVersion, bildirim dosyası olmayan exe'ye Windows 8 der; gerçek sürüm kayıt defterinden okunur
        object ana = Registry.GetValue(@"HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Windows NT\CurrentVersion", "CurrentMajorVersionNumber", 0);
        bool win64 = Environment.Is64BitOperatingSystem && ana is int && (int)ana >= 10;
        Satir(0, win64 ? 0 : 2, win64 ? "Windows 10/11 (64 bit)" : "Bu program 64 bit Windows 10 veya 11 ister.");
        bool alan = false;
        try {
            double bos = new DriveInfo(Path.GetPathRoot(Path.GetFullPath(yer.Text))).AvailableFreeSpace / 1073741824.0, gb = gereken / 1073741824.0;
            alan = bos > gb + 0.5;
            Satir(1, alan ? 0 : 2, "Disk alanı: " + bos.ToString("0.0") + " GB boş, " + gb.ToString("0.0") + " GB gerekiyor");
        } catch { Satir(1, 2, "Geçerli bir klasör yazın."); }
        if (kart == null) kart = EkranKarti();
        string k = kart.ToUpperInvariant();
        bool hizli = k.Contains("NVIDIA") || k.Contains("AMD") || k.Contains("RADEON") || k.Contains("INTEL");
        Satir(2, hizli ? 0 : 1, hizli ? "Ekran kartı: " + kart : "Uygun ekran kartı bulunamadı. Program çalışır, dışa aktarma yavaş olur.");
        Satir(3, 0, "Gerekli parçalar (FFmpeg, yapay zekâ dosyaları) kurulumun içinde");
        kur.Enabled = win64 && alan;
    }
    static ZipArchive Ac() {
        var f = new FileStream(Application.ExecutablePath, FileMode.Open, FileAccess.Read, FileShare.Read);
        var son = new byte[16]; f.Seek(-16, SeekOrigin.End); f.Read(son, 0, 16);
        if (Encoding.ASCII.GetString(son, 8, 8) != "SARIZIP1") throw new Exception("Kurulum dosyası bozuk ya da eksik inmiş.");
        long uz = BitConverter.ToInt64(son, 0);
        return new ZipArchive(new SubStream(f, f.Length - 16 - uz, uz), ZipArchiveMode.Read, false, Encoding.UTF8);
    }
    // Dosyaları kopyalar ve listesini tutar (kaldırırken yalnız bunlar silinir)
    static void Cikar(string hedef, Action<int> ilerleme) {
        string kok = hedef.TrimEnd('\\') + "\\";
        var liste = new List<string>();
        using (var z = Ac()) {
            int i = 0, n = z.Entries.Count, son = -1;
            foreach (var e in z.Entries) {
                string yol = Path.GetFullPath(Path.Combine(hedef, e.FullName.Replace('/', '\\')));
                if (!yol.StartsWith(kok, StringComparison.OrdinalIgnoreCase)) continue;
                if (e.FullName.EndsWith("/")) Directory.CreateDirectory(yol);
                else { Directory.CreateDirectory(Path.GetDirectoryName(yol)); e.ExtractToFile(yol, true); liste.Add(yol.Substring(kok.Length)); }
                int y = ++i * 100 / n;
                if (y != son && ilerleme != null) { son = y; ilerleme(y); }
            }
        }
        File.WriteAllLines(Path.Combine(hedef, LISTE), liste.ToArray(), Encoding.UTF8);
    }
    static void KaldiriciYaz(string hedef) { // bu exe'nin ZIP'siz hali
        using (var f = new FileStream(Application.ExecutablePath, FileMode.Open, FileAccess.Read, FileShare.Read)) {
            var son = new byte[16]; f.Seek(-16, SeekOrigin.End); f.Read(son, 0, 16);
            long kalan = f.Length - 16 - BitConverter.ToInt64(son, 0); f.Position = 0;
            using (var o = new FileStream(Path.Combine(hedef, "Kaldir.exe"), FileMode.Create)) {
                var buf = new byte[1 << 16];
                while (kalan > 0) { int r = f.Read(buf, 0, (int)Math.Min(buf.Length, kalan)); if (r <= 0) break; o.Write(buf, 0, r); kalan -= r; }
            }
        }
    }
    static void Kisayol(string lnk, string hedef, string calisma) {
        var tip = Type.GetTypeFromProgID("WScript.Shell"); object sh = Activator.CreateInstance(tip);
        object k = tip.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, sh, new object[] { lnk });
        var kt = k.GetType();
        kt.InvokeMember("TargetPath", BindingFlags.SetProperty, null, k, new object[] { hedef });
        kt.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, k, new object[] { calisma });
        kt.InvokeMember("Save", BindingFlags.InvokeMethod, null, k, null);
    }
    static bool Calisiyor(string klasor) {
        string kok = klasor.TrimEnd('\\') + "\\";
        foreach (var p in Process.GetProcessesByName(KLASOR)) {
            try { if (p.MainModule.FileName.StartsWith(kok, StringComparison.OrdinalIgnoreCase)) return true; } catch {}
        }
        return false;
    }
    void Baslat() {
        string hedef;
        try { hedef = Path.GetFullPath(yer.Text.Trim()).TrimEnd('\\'); } catch { MessageBox.Show("Geçersiz klasör."); return; }
        // Başka dosyaların olduğu bir klasör seçildiyse içine ayrı bir alt klasör aç
        if (Directory.Exists(hedef) && Directory.GetFileSystemEntries(hedef).Length > 0 && !File.Exists(Path.Combine(hedef, KLASOR + ".exe")))
            hedef = Path.Combine(hedef, KLASOR);
        if (Calisiyor(hedef)) { MessageBox.Show("SarıAiEdit şu an açık. Kapatıp tekrar Kur'a basın.", AD); return; }
        yer.Text = hedef;
        kur.Enabled = sec.Enabled = yer.Enabled = false; bar.Visible = true;
        var t = new Thread(() => {
            try {
                Directory.CreateDirectory(hedef);
                Cikar(hedef, y => Invoke((Action)(() => { bar.Value = y; durum.Text = "Dosyalar kopyalanıyor… %" + y; })));
                string exe = Path.Combine(hedef, KLASOR + ".exe");
                string masa = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), AD + ".lnk");
                string menu = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), AD + ".lnk");
                Kisayol(masa, exe, hedef); Kisayol(menu, exe, hedef);
                KaldiriciYaz(hedef);
                using (var k = Registry.CurrentUser.CreateSubKey(ANAHTAR)) {
                    k.SetValue("DisplayName", AD); k.SetValue("DisplayVersion", SURUM); k.SetValue("Publisher", "Sefa Sarı");
                    k.SetValue("DisplayIcon", exe); k.SetValue("InstallLocation", hedef);
                    k.SetValue("UninstallString", "\"" + Path.Combine(hedef, "Kaldir.exe") + "\"");
                    k.SetValue("NoModify", 1); k.SetValue("NoRepair", 1);
                }
                Invoke((Action)(() => {
                    bar.Value = 100; durum.Text = "Kurulum tamamlandı.";
                    if (ac.Checked) Process.Start(new ProcessStartInfo(exe) { WorkingDirectory = hedef });
                    Close();
                }));
            } catch (Exception ex) {
                Invoke((Action)(() => { durum.Text = "Hata: " + ex.Message; durum.ForeColor = KIRMIZI; kur.Enabled = sec.Enabled = yer.Enabled = true; }));
            }
        });
        t.IsBackground = true; t.Start();
    }
    // Yalnız listedeki dosyaları ve boşalan klasörleri siler
    static void DosyalariSil(string klasor) {
        string kok = Path.GetFullPath(klasor).TrimEnd('\\') + "\\";
        string liste = Path.Combine(klasor, LISTE);
        if (!File.Exists(liste)) throw new Exception("Kurulum listesi bulunamadı; hiçbir dosya silinmedi.");
        var klasorler = new SortedSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var s in File.ReadAllLines(liste, Encoding.UTF8)) {
            if (s.Length == 0) continue;
            string yol = Path.GetFullPath(Path.Combine(klasor, s));
            if (!yol.StartsWith(kok, StringComparison.OrdinalIgnoreCase)) continue;
            if (File.Exists(yol)) File.Delete(yol);
            for (var d = Path.GetDirectoryName(yol); d != null && d.StartsWith(kok, StringComparison.OrdinalIgnoreCase); d = Path.GetDirectoryName(d)) klasorler.Add(d);
        }
        File.Delete(liste);
        var sirali = new List<string>(klasorler); sirali.Sort((a, b) => b.Length - a.Length);
        foreach (var d in sirali) if (Directory.Exists(d) && Directory.GetFileSystemEntries(d).Length == 0) Directory.Delete(d);
    }
    static void Kaldir(string[] a) {
        // 1. adım: kurulum klasöründeki Kaldir.exe kendini geçici klasöre kopyalayıp oradan devam eder
        if (a.Length < 2 || a[0] != "/kaldir2") {
            string yer = Path.GetDirectoryName(Application.ExecutablePath);
            if (MessageBox.Show("SarıAiEdit kaldırılsın mı?\n" + yer + "\n\nProjeleriniz ve videolarınız silinmez.", AD, MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return;
            if (Calisiyor(yer)) { MessageBox.Show("SarıAiEdit açık. Önce programı kapatın.", AD); return; }
            string tmp = Path.Combine(Path.GetTempPath(), "SariAiEdit-Kaldir.exe"); File.Copy(Application.ExecutablePath, tmp, true);
            Process.Start(tmp, "/kaldir2 \"" + yer + "\""); return;
        }
        string klasor = a[1];
        Thread.Sleep(1500);
        try {
            DosyalariSil(klasor);
            string k = Path.Combine(klasor, "Kaldir.exe"); if (File.Exists(k)) File.Delete(k);
            if (Directory.GetFileSystemEntries(klasor).Length == 0) Directory.Delete(klasor);
        } catch (Exception ex) { MessageBox.Show("Bazı dosyalar silinemedi: " + ex.Message, AD); return; }
        bool bizim = false;
        using (var key = Registry.CurrentUser.OpenSubKey(ANAHTAR)) bizim = key != null && string.Equals(key.GetValue("InstallLocation") as string, klasor, StringComparison.OrdinalIgnoreCase);
        if (bizim) {
            try { File.Delete(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), AD + ".lnk")); } catch {}
            try { File.Delete(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), AD + ".lnk")); } catch {}
            Registry.CurrentUser.DeleteSubKeyTree(ANAHTAR, false);
        }
        MessageBox.Show("SarıAiEdit kaldırıldı.", AD);
    }
    [STAThread]
    static int Main(string[] a) {
        // Deneme kipleri: kısayol ve kayıt defterine dokunmadan yalnız dosyaları yazar / siler
        if (a.Length == 2 && a[0] == "/test") { try { Directory.CreateDirectory(a[1]); Cikar(a[1], null); KaldiriciYaz(a[1]); return 0; } catch { return 1; } }
        if (a.Length == 2 && a[0] == "/testkaldir") { try { DosyalariSil(a[1]); return 0; } catch { return 1; } }
        Application.EnableVisualStyles();
        string ad = Path.GetFileName(Application.ExecutablePath);
        if (ad.Equals("Kaldir.exe", StringComparison.OrdinalIgnoreCase) || (a.Length > 0 && a[0] == "/kaldir2")) { Kaldir(a); return 0; }
        try {
            var f = new Kurulum();
            // Ekran görüntüsü kipi (deneme için)
            if (a.Length == 2 && a[0] == "/goruntu") { f.Show(); Application.DoEvents(); using (var b = new Bitmap(f.Width, f.Height)) { f.DrawToBitmap(b, new Rectangle(0, 0, f.Width, f.Height)); b.Save(a[1]); } return 0; }
            Application.Run(f); return 0;
        } catch (Exception ex) { MessageBox.Show(ex.Message, AD); return 1; }
    }
}
