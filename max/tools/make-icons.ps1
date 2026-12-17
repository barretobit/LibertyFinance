# Makes Max's app icons from the Liberty Finance logo (logo.png at the repository root).
#   powershell -NoProfile -File max/tools/make-icons.ps1
#
# The logo is a rounded green square with transparent corners. App icons must be full squares:
# iOS wants opaque touch icons, and Android crops "maskable" icons to its own shape (circle,
# squircle...). So each icon is the logo's square stretched to the edges, painted over the
# same top-to-bottom gradient, which fills the corners. The dollar sign stays inside the
# maskable safe zone (a centered circle of 80% of the width).

Add-Type -AssemblyName System.Drawing

$maxFolder = Split-Path -Parent $PSScriptRoot
$logoPath = Join-Path (Split-Path -Parent $maxFolder) 'logo.png'
$iconsFolder = Join-Path $maxFolder 'icons'
New-Item -ItemType Directory -Force $iconsFolder | Out-Null

$logo = New-Object System.Drawing.Bitmap $logoPath

# Bounds of the logo's square: every pixel that is not fully transparent.
$left = $logo.Width; $top = $logo.Height; $right = 0; $bottom = 0
for ($y = 0; $y -lt $logo.Height; $y++) {
  for ($x = 0; $x -lt $logo.Width; $x++) {
    if ($logo.GetPixel($x, $y).A -gt 0) {
      if ($x -lt $left) { $left = $x }
      if ($x -gt $right) { $right = $x }
      if ($y -lt $top) { $top = $y }
      if ($y -gt $bottom) { $bottom = $y }
    }
  }
}
$square = New-Object System.Drawing.Rectangle $left, $top, ($right - $left + 1), ($bottom - $top + 1)

# The gradient's color on each row of the square: the first fully opaque pixel from the left,
# a few pixels further in (past the anti-aliased edge, still left of the dollar sign).
$rowColors = @()
for ($y = $top; $y -le $bottom; $y++) {
  $x = $left
  while ($x -lt $right -and $logo.GetPixel($x, $y).A -lt 255) { $x++ }
  $pixel = $logo.GetPixel([Math]::Min($x + 4, $right), $y)
  $rowColors += [System.Drawing.Color]::FromArgb(255, $pixel.R, $pixel.G, $pixel.B)
}

# One opaque full-size square first: the gradient row by row, the logo on top at 1:1. Scaling
# only this opaque image keeps a light fringe away from the rounded edges (scaling the logo
# itself blends its transparent corners into the edge).
$opaque = New-Object System.Drawing.Bitmap $square.Width, $square.Height, ([System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
$opaqueGraphics = [System.Drawing.Graphics]::FromImage($opaque)
for ($row = 0; $row -lt $square.Height; $row++) {
  $brush = New-Object System.Drawing.SolidBrush $rowColors[$row]
  $opaqueGraphics.FillRectangle($brush, 0, $row, $square.Width, 1)
  $brush.Dispose()
}
$opaqueGraphics.DrawImage($logo, (New-Object System.Drawing.Rectangle 0, 0, $square.Width, $square.Height), $square, [System.Drawing.GraphicsUnit]::Pixel)
$opaqueGraphics.Dispose()

# Mirrored edges: the scaler reads past the border, so it must not find transparent pixels there.
$edgeMode = New-Object System.Drawing.Imaging.ImageAttributes
$edgeMode.SetWrapMode([System.Drawing.Drawing2D.WrapMode]::TileFlipXY)

foreach ($size in 180, 192, 512) {
  $icon = New-Object System.Drawing.Bitmap $size, $size, ([System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
  $graphics = [System.Drawing.Graphics]::FromImage($icon)
  $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $graphics.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
  $canvas = New-Object System.Drawing.Rectangle 0, 0, $size, $size
  $graphics.DrawImage($opaque, $canvas, 0, 0, $square.Width, $square.Height, [System.Drawing.GraphicsUnit]::Pixel, $edgeMode)

  $iconPath = Join-Path $iconsFolder "icon-$size.png"
  $icon.Save($iconPath, [System.Drawing.Imaging.ImageFormat]::Png)
  $graphics.Dispose(); $icon.Dispose()
  Write-Output ("icons/icon-$size.png  " + (Get-Item $iconPath).Length + ' bytes')
}

$edgeMode.Dispose(); $opaque.Dispose(); $logo.Dispose()
