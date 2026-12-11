# Instala o Visualizador XML Fiscal só para o usuário atual (não precisa de administrador).
# Uso: extraia o .zip e clique com o botão direito em instalar.ps1 > "Executar com o PowerShell".
$ErrorActionPreference = 'Stop'
$origem = Join-Path $PSScriptRoot 'app'
if (-not (Test-Path (Join-Path $origem 'VisualizadorXml.exe'))) { throw "Pasta 'app' com o VisualizadorXml.exe não encontrada em $PSScriptRoot. Extraia o .zip inteiro." }

$destino = Join-Path $env:LOCALAPPDATA 'Programs\VisualizadorXml'
New-Item -ItemType Directory -Force $destino | Out-Null
Get-Process VisualizadorXml -ErrorAction SilentlyContinue | Stop-Process -Force
# Espelha a pasta (remove arquivos de versões antigas que não fazem mais parte do programa).
robocopy $origem $destino /MIR /R:10 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null
if ($LASTEXITCODE -ge 8) { throw "Não foi possível copiar os arquivos para $destino (robocopy $LASTEXITCODE)." }
$exe = Join-Path $destino 'VisualizadorXml.exe'

# Atalho no menu Iniciar
$menu = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Visualizador XML Fiscal.lnk'
$ws = New-Object -ComObject WScript.Shell
$atalho = $ws.CreateShortcut($menu)
$atalho.TargetPath = $exe
$atalho.IconLocation = "$exe,0"
$atalho.Description = 'Visualizar NF-e, NFC-e, CT-e como DANFE/DACTE ou XML'
$atalho.Save()

# Registra como opção para .xml
Start-Process $exe -ArgumentList '--registrar' -Wait

Write-Host "Instalado em $exe"
Write-Host "Para abrir XMLs com dois cliques: abra o app e clique em 'Tornar padrão' (ou clique com o botão direito num .xml > Abrir com > Escolher outro aplicativo > Visualizador XML Fiscal > Sempre)."
Start-Process $exe
