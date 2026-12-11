using System.Diagnostics;
using System.IO;

namespace VisualizadorXml;

/// <summary>
/// Marcas de tempo da inicialização, para investigar lentidão.
/// Só grava quando a variável de ambiente VISUALIZADOR_LOG=1 (em %LOCALAPPDATA%\VisualizadorXml\inicio.log).
/// </summary>
internal static class Diagnostico
{
    private static readonly bool Ativo = Environment.GetEnvironmentVariable("VISUALIZADOR_LOG") == "1";
    private static readonly DateTime Inicio = Process.GetCurrentProcess().StartTime;
    private static readonly string Arquivo = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "VisualizadorXml", "inicio.log");

    public static void Marcar(string etapa)
    {
        if (!Ativo) return;
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(Arquivo)!);
            File.AppendAllText(Arquivo, $"{(DateTime.Now - Inicio).TotalMilliseconds,7:F0} ms  {etapa}{Environment.NewLine}");
        }
        catch { /* diagnóstico nunca atrapalha o app */ }
    }
}
