# Reads the mirrored phone screen (Phone Link window ONLY) and prints one JSON line
# per OCR read. View-only: never sends clicks or keys. Started by scan.cjs.
#   -Replay <dir>  reads *.jpg frames from a folder instead (used for testing)
param([Parameter(Mandatory)][string]$Out, [string]$Replay = '')
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Runtime.WindowsRuntime
Add-Type -ReferencedAssemblies System.Drawing @"
using System; using System.Drawing; using System.Drawing.Imaging; using System.Drawing.Drawing2D; using System.Runtime.InteropServices;
public static class Scan {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc p, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [StructLayout(LayoutKind.Sequential)] public struct R { public int L, T, Rt, B; }
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out R r);
  [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr h, IntPtr dc, uint f);
  // Largest visible window owned by the given (Phone Link) processes.
  public static IntPtr Find(uint[] pids) {
    IntPtr best = IntPtr.Zero; long area = 300 * 500;
    EnumWindows((h, l) => {
      uint p; GetWindowThreadProcessId(h, out p);
      if (Array.IndexOf(pids, p) >= 0 && IsWindowVisible(h) && !IsIconic(h)) {
        R r; GetWindowRect(h, out r); long a = (long)(r.Rt - r.L) * (r.B - r.T);
        if (a > area) { area = a; best = h; }
      }
      return true;
    }, IntPtr.Zero);
    return best;
  }
  public static Bitmap Shot(IntPtr h) {
    R r; GetWindowRect(h, out r);
    var b = new Bitmap(Math.Max(1, r.Rt - r.L), Math.Max(1, r.B - r.T));
    using (var g = Graphics.FromImage(b)) { IntPtr dc = g.GetHdc(); PrintWindow(h, dc, 2); g.ReleaseHdc(dc); }
    return b;
  }
  static bool Coral(byte[] p, int i) { return p[i + 2] > 220 && p[i + 1] > 85 && p[i + 1] < 135 && p[i] > 65 && p[i] < 115; }
  // The Pokemon page's coral bottom bar spans the full phone width, so it locates
  // the phone inside the window. Empty rectangle = not on a Pokemon page.
  public static Rectangle Phone(Bitmap b) {
    int w = b.Width, h = b.Height;
    var d = b.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
    var p = new byte[d.Stride * h]; Marshal.Copy(d.Scan0, p, 0, p.Length); b.UnlockBits(d);
    for (int y = h - 1; y > h * 2 / 3; y--) {
      int a = -1, z = -1, n = 0;
      for (int x = 0; x < w; x++) if (Coral(p, y * d.Stride + x * 4)) { if (a < 0) a = x; z = x; n++; }
      if (n < 250 || n < (z - a) * 0.9) continue;
      int pw = z - a + 1, ph = (int)Math.Round(pw * 2340.0 / 1080), top = Math.Max(0, y + 1 - ph);
      return new Rectangle(a, top, pw, y + 1 - top);
    }
    return Rectangle.Empty;
  }
  // 1080-wide copy of the phone area; y=0 is always the phone's top edge.
  public static Bitmap Normal(Bitmap b, Rectangle r) {
    var o = new Bitmap(1080, 2340);
    int h = (int)Math.Round(r.Height * 1080.0 / r.Width);
    using (var g = Graphics.FromImage(o)) { g.Clear(Color.White); g.InterpolationMode = InterpolationMode.HighQualityBicubic;
      g.DrawImage(b, new Rectangle(0, 2340 - h, 1080, h), r, GraphicsUnit.Pixel); }
    return o;
  }
  // Header card (RP / level / name) enlarged using only the red channel, which turns
  // the pale green level text dark enough for OCR.
  public static Bitmap Header(Bitmap n) {
    var m = new ColorMatrix(new float[][] { new float[]{1,1,1,0,0}, new float[]{0,0,0,0,0}, new float[]{0,0,0,0,0}, new float[]{0,0,0,1,0}, new float[]{0,0,0,0,1} });
    var o = new Bitmap(1280, 600);
    using (var ia = new ImageAttributes()) using (var g = Graphics.FromImage(o)) {
      ia.SetColorMatrix(m); g.Clear(Color.White); g.InterpolationMode = InterpolationMode.HighQualityBicubic;
      g.DrawImage(n, new Rectangle(60, 60, 1140, 480), 225, 152, 380, 160, GraphicsUnit.Pixel, ia);
    }
    return o;
  }
  // The colors of the Lv. 30 and Lv. 60 ingredient bubbles, as scanreader.js (ingredientAt, findBars)
  // measures them: 90 numbers each, named later by its nameOf. null = the green bars aren't in view.
  public static double[][] Ingredients(Bitmap n) {
    int w = n.Width, h = n.Height, from = -1; double main = -1;
    var d = n.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
    var p = new byte[d.Stride * h]; Marshal.Copy(d.Scan0, p, 0, p.Length); n.UnlockBits(d);
    var bars = new System.Collections.Generic.List<double>();
    for (int y = 300; y <= h; y++) {
      int all = 0, hit = 0;
      if (y < h) for (int x = 620; x < 980; x += 12) { int i = y * d.Stride + x * 4; all++; if (p[i + 1] > 190 && p[i + 2] < 140 && p[i] < 190 && p[i + 1] - p[i + 2] > 80) hit++; }
      bool on = all > 0 && hit > all * 0.9;
      if (on && from < 0) from = y;
      if (!on && from >= 0) { if (y - from > 35 && y - from < 90) bars.Add((from + y) / 2.0); from = -1; }
    }
    foreach (var a in bars) foreach (var b in bars) if (main < 0 && b - a > 850 && b - a < 1400) main = a;
    int top = (int)Math.Floor(main - 496 + 0.5) - 43;
    if (main < 0 || top < 0 || top + 85 > 700) return null;
    var o = new double[2][];
    for (int k = 0; k < 2; k++) {
      o[k] = new double[90];
      int left = (k == 0 ? 712 : 890) - 55;
      for (int r = 0; r < 5; r++) for (int c = 0; c < 6; c++) {
        double s0 = 0, s1 = 0, s2 = 0; int m = 0;
        for (int y = 0; y < 17; y += 2) for (int x = 0; x < 18; x += 2) {
          int i = (top + r * 17 + y) * d.Stride + (left + c * 18 + x) * 4; m++;
          s0 += 254 - p[i + 2]; s1 += 251 - p[i + 1]; s2 += 226 - p[i];
        }
        int at = (r * 6 + c) * 3; o[k][at] = Math.Round(s0 / m, 2); o[k][at + 1] = Math.Round(s1 / m, 2); o[k][at + 2] = Math.Round(s2 / m, 2);
      }
    }
    return o;
  }
  public static byte[] Sig(Bitmap n) {
    using (var t = new Bitmap(54, 117)) {
      using (var g = Graphics.FromImage(t)) { g.InterpolationMode = InterpolationMode.HighQualityBilinear; g.DrawImage(n, 0, 0, 54, 117); }
      var o = new byte[54 * 117];
      for (int y = 0; y < 117; y++) for (int x = 0; x < 54; x++) { var c = t.GetPixel(x, y); o[y * 54 + x] = (byte)((c.R + c.G + c.B) / 3); }
      return o;
    }
  }
  public static double Diff(byte[] a, byte[] b) { if (a == null || b == null) return 999; double s = 0; for (int i = 0; i < a.Length; i++) s += Math.Abs(a[i] - b[i]); return s / a.Length; }
}
"@
[void][Scan]::SetProcessDPIAware()
$null = [Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime]
$null = [Windows.Storage.Streams.IRandomAccessStream,Windows.Storage.Streams,ContentType=WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder,Windows.Graphics.Imaging,ContentType=WindowsRuntime]
$null = [Windows.Globalization.Language,Windows.Globalization,ContentType=WindowsRuntime]
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Wait-Op($op, $type) { $t = $asTask.MakeGenericMethod($type).Invoke($null, @($op)); [void]$t.Wait(); $t.Result }
$eng = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage((New-Object Windows.Globalization.Language 'en-US'))
if (-not $eng) { throw 'English OCR is not installed in Windows.' }
function Read-Text([string]$path) {
  $file = Wait-Op ([Windows.Storage.StorageFile]::GetFileFromPathAsync($path)) ([Windows.Storage.StorageFile])
  $st = Wait-Op ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
  try {
    $dec = Wait-Op ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($st)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $bmp = Wait-Op ($dec.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
    $r = Wait-Op ($eng.RecognizeAsync($bmp)) ([Windows.Media.Ocr.OcrResult])
    foreach ($l in $r.Lines) { $b = @($l.Words)[0].BoundingRect; @{ t = $l.Text; x = [int]$b.X; y = [int]($b.Y + $b.Height / 2) } }
  } finally { $st.Dispose() }
}
function Send($o) { [Console]::Out.WriteLine((ConvertTo-Json -InputObject $o -Depth 4 -Compress)); [Console]::Out.Flush() }
New-Item -ItemType Directory -Force $Out | Out-Null
$Out = (Resolve-Path $Out).Path
$session = (Get-Process -Id $PID).SessionId
$replayFiles = @(); if ($Replay) { $replayFiles = @(Get-ChildItem $Replay -Filter *.jpg | Sort-Object Name) }
$i = 0; $n = 0; $prev = $null; $reads = 0; $since = Get-Date; $status = ''
while ($true) {
  $bmp = $null; $norm = $null; $new = ''
  try {
    if ($Replay) {
      if ($i -ge $replayFiles.Count) { Send @{ type = 'end' }; break }
      $bmp = New-Object Drawing.Bitmap $replayFiles[$i++].FullName
    } else {
      $pids = [uint32[]]@(Get-Process YourPhoneAppProxyHost, PhoneExperienceHost -ErrorAction Ignore | Where-Object SessionId -eq $session | ForEach-Object Id)
      $h = [Scan]::Find($pids)
      if ($h -eq [IntPtr]::Zero) { $new = 'nowindow' } else { $bmp = [Scan]::Shot($h) }
    }
    if ($bmp) {
      $rect = [Scan]::Phone($bmp)
      if ($rect.IsEmpty) { $new = 'nopage'; $prev = $null } else {
        $new = 'ok'
        $norm = [Scan]::Normal($bmp, $rect)
        $sig = [Scan]::Sig($norm)
        if ([Scan]::Diff($sig, $prev) -gt 1.2) { $reads = 0; $since = Get-Date; if ($Replay) { $reads = -1 } }
        $prev = $sig
        $age = ((Get-Date) - $since).TotalSeconds
        # Read a still screen up to 3 times: mirrored video sharpens shortly after motion.
        $due = if ($Replay) { $reads -ge 0 } else { ($reads -eq 0 -and $age -ge 0.2) -or ($reads -eq 1 -and $age -ge 0.7) -or ($reads -eq 2 -and $age -ge 1.6) }
        if ($reads -lt 0) { $reads = 0 }
        if ($due) {
          $reads++; $n++
          $frame = Join-Path $Out ('{0:00000}.jpg' -f $n); $hp = Join-Path $Out 'header.png'
          $norm.Save($frame, [Drawing.Imaging.ImageFormat]::Jpeg)
          $hb = [Scan]::Header($norm); $hb.Save($hp, [Drawing.Imaging.ImageFormat]::Png); $hb.Dispose()
          $ing = [Scan]::Ingredients($norm); $ing30 = $null; $ing60 = $null; if ($ing) { $ing30 = $ing[0]; $ing60 = $ing[1] }
          Send @{ type = 'read'; ing30 = $ing30; ing60 = $ing60; frame = [IO.Path]::GetFileName($frame); lines = @(Read-Text $frame); header = @(Read-Text $hp) }
        }
      }
    }
  } catch { $new = 'error: ' + $_.Exception.Message }
  finally { if ($norm) { $norm.Dispose() }; if ($bmp) { $bmp.Dispose() } }
  if ($new -ne $status) { $status = $new; Send @{ type = 'status'; status = $new } }
  if (-not $Replay) { Start-Sleep -Milliseconds 120 }
}
