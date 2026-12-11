# Gera os logotipos do pacote da Microsoft Store em msix\Images (mesmo desenho do app.ico).
Add-Type -AssemblyName System.Drawing
$destino = Join-Path $PSScriptRoot '..\msix\Images'
New-Item -ItemType Directory -Force $destino | Out-Null

function Desenhar-Marca($g, [float]$x, [float]$y, [float]$t) {
    $r = $t * 0.22
    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    $path.AddArc($x, $y, $r, $r, 180, 90)
    $path.AddArc($x + $t - $r, $y, $r, $r, 270, 90)
    $path.AddArc($x + $t - $r, $y + $t - $r, $r, $r, 0, 90)
    $path.AddArc($x, $y + $t - $r, $r, $r, 90, 90)
    $path.CloseFigure()
    $g.FillPath((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(26, 95, 180))), $path)
    $fonte = New-Object System.Drawing.Font 'Consolas', ([float]($t * 0.34)), ([System.Drawing.FontStyle]::Bold), ([System.Drawing.GraphicsUnit]::Pixel)
    $fmt = New-Object System.Drawing.StringFormat
    $fmt.Alignment = 'Center'; $fmt.LineAlignment = 'Center'
    $g.DrawString('</>', $fonte, [System.Drawing.Brushes]::White, (New-Object System.Drawing.RectangleF $x, $y, $t, $t), $fmt)
}

# nome, largura, altura, tamanho da marca (fração da menor medida)
$logos = @(
    @('Square44x44Logo', 44, 44, 0.92),
    @('Square150x150Logo', 150, 150, 0.6),
    @('Wide310x150Logo', 310, 150, 0.6),
    @('StoreLogo', 50, 50, 0.92)
)
foreach ($l in $logos) {
    $w = $l[1]; $h = $l[2]
    $bmp = New-Object System.Drawing.Bitmap $w, $h
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = 'AntiAlias'; $g.TextRenderingHint = 'AntiAliasGridFit'
    $g.Clear([System.Drawing.Color]::Transparent)
    $t = [Math]::Min($w, $h) * $l[3]
    Desenhar-Marca $g (($w - $t) / 2) (($h - $t) / 2) $t
    $g.Dispose()
    $bmp.Save((Join-Path $destino "$($l[0]).png"), [System.Drawing.Imaging.ImageFormat]::Png)
    $bmp.Dispose()
}
Write-Host "Logotipos gerados em $destino"
