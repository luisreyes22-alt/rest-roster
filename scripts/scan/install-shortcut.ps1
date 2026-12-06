# Puts a "DrowsyCraft Scanner" shortcut on the Desktop. Run again if the project folder moves:
#   powershell -ExecutionPolicy Bypass -File scripts\scan\install-shortcut.ps1
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$ico = Join-Path $PSScriptRoot 'scanner.ico'

# Icon file holding several PNG sizes of the app logo
$src = [Drawing.Image]::FromFile((Join-Path $repo 'icon-512.png'))
$sizes = 16, 24, 32, 48, 64, 128, 256
$pngs = foreach ($n in $sizes) {
  $b = New-Object Drawing.Bitmap $n, $n
  $g = [Drawing.Graphics]::FromImage($b); $g.InterpolationMode = 'HighQualityBicubic'; $g.PixelOffsetMode = 'HighQuality'
  $g.DrawImage($src, 0, 0, $n, $n); $g.Dispose()
  $m = New-Object IO.MemoryStream; $b.Save($m, [Drawing.Imaging.ImageFormat]::Png); $b.Dispose()
  , $m.ToArray()
}
$src.Dispose()
$w = New-Object IO.BinaryWriter ([IO.File]::Create($ico))
$w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]$sizes.Count)
$at = 6 + 16 * $sizes.Count
for ($i = 0; $i -lt $sizes.Count; $i++) {
  $d = [byte]($sizes[$i] % 256)
  $w.Write($d); $w.Write($d); $w.Write([byte]0); $w.Write([byte]0); $w.Write([uint16]1); $w.Write([uint16]32)
  $w.Write([uint32]$pngs[$i].Length); $w.Write([uint32]$at); $at += $pngs[$i].Length
}
foreach ($p in $pngs) { $w.Write([byte[]]$p) }
$w.Close()

$lnk = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) 'DrowsyCraft Scanner.lnk'))
$lnk.TargetPath = (Get-Command node.exe).Source
$lnk.Arguments = '"' + (Join-Path $PSScriptRoot 'launch.cjs') + '"'
$lnk.WorkingDirectory = $repo
$lnk.IconLocation = $ico
$lnk.WindowStyle = 7 # Node's console starts minimized
$lnk.Description = 'Scan Pokemon from Phone Link'
$lnk.Save()
'Shortcut created on the Desktop.'
