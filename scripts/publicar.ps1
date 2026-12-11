# Gera o pacote para a equipe em .\publicar (não precisa de .NET instalado na máquina):
#   publicar\app\              o programa (VisualizadorXml.exe e as bibliotecas)
#   publicar\instalar.ps1      primeira instalação
#   publicar\atualizar.cmd     atualiza quem já tem instalado
#   publicar\desinstalar.ps1
#   publicar\VisualizadorXml-<versão>.zip   tudo isso num arquivo só, para enviar
#
# Publica em pasta (e não em um .exe único): o .exe único precisava se descompactar na primeira
# vez que abria depois de cada instalação/atualização, o que deixava essa abertura bem mais lenta.
# ReadyToRun deixa o código já compilado para a máquina, o que também acelera a abertura.
#
# Atualização automática: .\publicar.ps1 -PastaRede \\servidor\compartilhado\VisualizadorXml
#   grava o caminho em app\atualizacao.txt (quem instalar este pacote passa a procurar versões novas lá)
#   e copia o pacote para a pasta de rede. Ao abrir, o app compara a versão de <pasta>\app\VisualizadorXml.exe
#   com a sua e oferece "Atualizar agora".
#
# Antes de publicar, roda os testes (tests\VisualizadorXml.Testes); -SemTestes pula essa etapa.
param([string]$PastaRede, [switch]$SemTestes)
$ErrorActionPreference = 'Stop'
$raiz = Split-Path $PSScriptRoot -Parent
$saida = Join-Path $raiz 'publicar'
$app = Join-Path $saida 'app'

if (-not $SemTestes) {
    Write-Host 'Rodando os testes...'
    dotnet test (Join-Path $raiz 'tests\VisualizadorXml.Testes') -nologo -v q
    if ($LASTEXITCODE -ne 0) { throw 'Os testes falharam: nada foi publicado. Corrija ou use -SemTestes.' }
}
if (Test-Path $saida) { Remove-Item $saida -Recurse -Force }
dotnet publish (Join-Path $raiz 'src\VisualizadorXml') -c Release -r win-x64 --self-contained true `
    -p:PublishReadyToRun=true -p:DebugType=none -o $app
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
Get-ChildItem $app -Filter '*.xml' | Remove-Item  # documentação das bibliotecas, não é usada
if ($PastaRede) {
    $PastaRede = $PastaRede.TrimEnd('\')
    [IO.File]::WriteAllText((Join-Path $app 'atualizacao.txt'), "# Pasta de onde o Visualizador XML Fiscal se atualiza
$PastaRede
", (New-Object Text.UTF8Encoding($false)))
}

Copy-Item (Join-Path $PSScriptRoot 'instalar.ps1'), (Join-Path $PSScriptRoot 'desinstalar.ps1'), (Join-Path $PSScriptRoot 'atualizar.cmd') $saida -Force
$versao = (Get-Item (Join-Path $app 'VisualizadorXml.exe')).VersionInfo.FileVersion
$zip = Join-Path $saida "VisualizadorXml-$versao.zip"
Compress-Archive -Path $app, (Join-Path $saida '*.ps1'), (Join-Path $saida '*.cmd') -DestinationPath $zip -Force

$tamanho = [Math]::Round((Get-Item $zip).Length / 1MB, 1)
Write-Host "Versão $versao"

if ($PastaRede) {
    # Copia para app.novo e só então troca de nome: quem verificar no meio da cópia não vê uma versão pela metade.
    New-Item -ItemType Directory -Force $PastaRede | Out-Null
    $novo = Join-Path $PastaRede 'app.novo'; $atual = Join-Path $PastaRede 'app'; $antigo = Join-Path $PastaRede 'app.antigo'
    robocopy $app $novo /MIR /R:3 /W:2 /NFL /NDL /NJH /NJS /NP | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "Falha ao copiar para $novo (robocopy $LASTEXITCODE)." }
    if (Test-Path $antigo) { Remove-Item $antigo -Recurse -Force }
    if (Test-Path $atual) { Rename-Item $atual 'app.antigo' }
    Rename-Item $novo 'app'
    if (Test-Path $antigo) { Remove-Item $antigo -Recurse -Force -ErrorAction SilentlyContinue }
    Copy-Item (Join-Path $saida '*.ps1'), (Join-Path $saida '*.cmd'), $zip $PastaRede -Force
    Write-Host "Publicado em ${PastaRede}: quem tem o app instalado por este pacote recebe o aviso de versão nova ao abrir."
}
Write-Host "`nPronto: $zip ($tamanho MB). Envie o .zip; quem já tem instalado extrai e dá dois cliques em atualizar.cmd."
