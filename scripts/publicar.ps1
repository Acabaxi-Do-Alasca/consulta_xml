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
# Atualização automática (gravada em app\atualizacao.txt; quem instalar este pacote passa a procurar versões novas):
#   padrão: nos Releases do GitHub (Acabaxi-Do-Alasca/consulta_xml). Com -Release, este script também cria o
#     Release v<versão> com o .zip e o .zip.sha256 (precisa do gh logado numa conta com acesso ao repositório e
#     do código já enviado com git push). Ao abrir, o app vê o último Release e oferece "Atualizar agora".
#   -PastaRede \\servidor\compartilhado\VisualizadorXml: usa a pasta de rede no lugar do GitHub e copia o pacote para lá.
#
# Antes de publicar, roda os testes (tests\VisualizadorXml.Testes); -SemTestes pula essa etapa.
param([string]$PastaRede, [switch]$Release, [switch]$SemTestes)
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
if ($PastaRede) { $PastaRede = $PastaRede.TrimEnd('\') }
$origem = if ($PastaRede) { $PastaRede } else { 'github' }
[IO.File]::WriteAllText((Join-Path $app 'atualizacao.txt'), "# De onde o Visualizador XML Fiscal se atualiza: github (Releases) ou uma pasta de rede
$origem
", (New-Object Text.UTF8Encoding($false)))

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
$hash = (Get-FileHash $zip -Algorithm SHA256).Hash.ToLower()
[IO.File]::WriteAllText("$zip.sha256", "$hash  $(Split-Path $zip -Leaf)`n", (New-Object Text.UTF8Encoding($false)))

if ($Release) {
    $partes = $versao.Split('.'); $tag = "v$($partes[0]).$($partes[1]).$($partes[2])"
    Push-Location $raiz
    try {
        if (git status --porcelain) { throw 'Há alterações não commitadas: faça o commit e o push antes de criar o Release.' }
        git fetch -q origin
        if ((git rev-parse HEAD) -ne (git rev-parse '@{u}')) { throw 'O commit atual não está no GitHub: rode git push antes de criar o Release.' }
        $notas = "Instalação: baixe o .zip, extraia e rode instalar.ps1 (ou atualizar.cmd, se já tiver o app).`nQuem já tem uma versão com atualização automática recebe o aviso ao abrir o app."
        gh release create $tag $zip "$zip.sha256" --repo Acabaxi-Do-Alasca/consulta_xml --title "Visualizador XML Fiscal $tag" --notes $notas --target (git rev-parse HEAD)
        if ($LASTEXITCODE -ne 0) { throw 'Falha ao criar o Release no GitHub.' }
        Write-Host "Release $tag publicado: quem tem o app com atualização pelo GitHub recebe o aviso ao abrir."
    } finally { Pop-Location }
}
Write-Host "`nPronto: $zip ($tamanho MB). Envie o .zip; quem já tem instalado extrai e dá dois cliques em atualizar.cmd."
