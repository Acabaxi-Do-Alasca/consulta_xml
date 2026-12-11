@echo off
rem Atualiza o Visualizador XML Fiscal ja instalado, sem mexer em nada da configuracao
rem (continua padrao para .xml; zoom e tamanho da janela sao mantidos).
rem Uso: extraia o .zip inteiro e de dois cliques neste arquivo.
chcp 65001 >nul
setlocal
title Atualizar Visualizador XML Fiscal

set "ORIGEM=%~dp0app"
set "DESTINO=%LOCALAPPDATA%\Programs\VisualizadorXml"

if not exist "%ORIGEM%\VisualizadorXml.exe" (
    echo Não encontrei a pasta "app" com o VisualizadorXml.exe aqui:
    echo   %~dp0
    echo Extraia o .zip inteiro antes de rodar este arquivo.
    pause
    exit /b 1
)

if not exist "%DESTINO%\VisualizadorXml.exe" (
    echo O Visualizador XML Fiscal ainda não está instalado neste computador.
    echo Fazendo a instalação completa...
    powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0instalar.ps1"
    pause
    exit /b
)

echo Atualizando o Visualizador XML Fiscal...
taskkill /im VisualizadorXml.exe /f >nul 2>&1

rem Espelha a pasta: copia os arquivos novos e apaga os que não fazem mais parte do programa.
rem /R e /W: o Windows pode levar um instante para liberar os arquivos depois de fechar o app.
robocopy "%ORIGEM%" "%DESTINO%" /MIR /R:10 /W:1 /NFL /NDL /NJH /NJS /NP >nul
if errorlevel 8 (
    echo.
    echo Não foi possível substituir os arquivos. Feche o Visualizador e tente de novo.
    pause
    exit /b 1
)

rem A versão antiga (um .exe só) se descompactava aqui; não é mais usada.
if exist "%TEMP%\.net\VisualizadorXml" rd /s /q "%TEMP%\.net\VisualizadorXml" >nul 2>&1

for /f "usebackq delims=" %%v in (`powershell -NoProfile -Command "(Get-Item '%DESTINO%\VisualizadorXml.exe').VersionInfo.FileVersion"`) do set "VERSAO=%%v"
echo.
echo Pronto! Versão instalada: %VERSAO%
start "" "%DESTINO%\VisualizadorXml.exe"
timeout /t 4 >nul
