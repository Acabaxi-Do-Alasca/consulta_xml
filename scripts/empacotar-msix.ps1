# Gera o pacote da Microsoft Store (.msix) em .\publicar-store
# Os três parâmetros vêm do Partner Center: Gerenciamento de produto > Identidade do produto.
#   .\empacotar-msix.ps1 -Nome '12345Fulano.VisualizadorXMLFiscal' -Publicador 'CN=XXXXXXXX-...' -NomePublicador 'Fulano de Tal'
# A Store assina o pacote ao publicar. Para testar localmente antes, use -Teste (assina com um certificado próprio).
param(
    [Parameter(Mandatory)] [string]$Nome,
    [Parameter(Mandatory)] [string]$Publicador,
    [Parameter(Mandatory)] [string]$NomePublicador,
    [switch]$Teste
)
$ErrorActionPreference = 'Stop'
$raiz = Split-Path $PSScriptRoot -Parent
$saida = Join-Path $raiz 'publicar-store'
$layout = Join-Path $saida 'layout'
if (Test-Path $saida) { Remove-Item $saida -Recurse -Force }

# Ferramentas do SDK do Windows (makeappx/signtool), vindas do pacote NuGet oficial da Microsoft.
$ferramentas = Get-ChildItem "$env:USERPROFILE\.nuget\packages\microsoft.windows.sdk.buildtools" -Recurse -Filter makeappx.exe -ErrorAction SilentlyContinue |
    Where-Object FullName -match '\\x64\\' | Sort-Object FullName -Descending | Select-Object -First 1
if (-not $ferramentas) { throw 'makeappx.exe não encontrado. Rode: dotnet restore em scripts\ferramentas-msix' }
$bin = $ferramentas.DirectoryName

dotnet publish (Join-Path $raiz 'src\VisualizadorXml') -c Release -r win-x64 --self-contained true `
    -p:PublishReadyToRun=true -p:DebugType=none -o $layout
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
Get-ChildItem $layout -Filter '*.xml' | Remove-Item

$v = (Get-Item (Join-Path $layout 'VisualizadorXml.exe')).VersionInfo
$versao = "$($v.FileMajorPart).$($v.FileMinorPart).$($v.FileBuildPart).0"   # a Store exige o último número 0
Copy-Item (Join-Path $raiz 'msix\Images') (Join-Path $layout 'Images') -Recurse
$manifesto = (Get-Content (Join-Path $raiz 'msix\AppxManifest.xml') -Raw -Encoding UTF8).
    Replace('$(Nome)', $Nome).Replace('$(Publicador)', [Security.SecurityElement]::Escape($Publicador)).
    Replace('$(NomePublicador)', [Security.SecurityElement]::Escape($NomePublicador)).Replace('$(Versao)', $versao)
[IO.File]::WriteAllText((Join-Path $layout 'AppxManifest.xml'), $manifesto, (New-Object Text.UTF8Encoding($false)))

$msix = Join-Path $saida "VisualizadorXml-$versao.msix"
$log = & (Join-Path $bin 'makeappx.exe') pack /d $layout /p $msix /o 2>&1
if ($LASTEXITCODE -ne 0) { $log | Select-String 'error' | ForEach-Object { Write-Host $_ }; throw "makeappx falhou ($LASTEXITCODE)" }

if ($Teste) {
    # Certificado de teste com o mesmo "Publisher" do manifesto (só para instalar nesta máquina).
    $cert = Get-ChildItem Cert:\CurrentUser\My | Where-Object Subject -eq $Publicador | Select-Object -First 1
    if (-not $cert) {
        $cert = New-SelfSignedCertificate -Type Custom -Subject $Publicador -KeyUsage DigitalSignature `
            -CertStoreLocation Cert:\CurrentUser\My -FriendlyName 'Visualizador XML (teste MSIX)' `
            -TextExtension @('2.5.29.37={text}1.3.6.1.5.5.7.3.3', '2.5.29.19={text}')
    }
    & (Join-Path $bin 'signtool.exe') sign /fd SHA256 /sha1 $cert.Thumbprint $msix | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "signtool falhou ($LASTEXITCODE)" }
    Export-Certificate -Cert $cert -FilePath (Join-Path $saida 'teste.cer') | Out-Null
}

$tamanho = [Math]::Round((Get-Item $msix).Length / 1MB, 1)
Write-Host "Pacote: $msix ($tamanho MB, versão $versao)"
