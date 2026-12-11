# Remove o Visualizador XML Fiscal do usuário atual.
$destino = Join-Path $env:LOCALAPPDATA 'Programs\VisualizadorXml'
$exe = Join-Path $destino 'VisualizadorXml.exe'
Get-Process VisualizadorXml -ErrorAction SilentlyContinue | Stop-Process -Force
if (Test-Path $exe) { Start-Process $exe -ArgumentList '--remover-registro' -Wait }
Remove-Item (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Visualizador XML Fiscal.lnk') -ErrorAction SilentlyContinue
Remove-Item $destino -Recurse -Force -ErrorAction SilentlyContinue
Remove-Item (Join-Path $env:LOCALAPPDATA 'VisualizadorXml') -Recurse -Force -ErrorAction SilentlyContinue
Write-Host 'Visualizador XML Fiscal removido.'
