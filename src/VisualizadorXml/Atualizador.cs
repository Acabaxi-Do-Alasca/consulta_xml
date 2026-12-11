using System.Diagnostics;
using System.IO;
using System.Text;

namespace VisualizadorXml;

/// <summary>
/// Atualização automática a partir de uma pasta de rede.
/// A pasta vem do arquivo atualizacao.txt ao lado do .exe, gravado por scripts\publicar.ps1 -PastaRede.
/// Na pasta de rede fica a mesma estrutura do pacote: &lt;pasta&gt;\app\VisualizadorXml.exe (+ bibliotecas).
/// Sem atualizacao.txt (build de desenvolvimento, pacote da Microsoft Store) nada é verificado.
/// </summary>
internal static class Atualizador
{
    public record Disponivel(string Versao, string Atual, string PastaApp);

    private const string ArquivoConfig = "atualizacao.txt";
    private static string PastaInstalada => AppContext.BaseDirectory.TrimEnd('\\');
    private static string PastaPreparo => PastaInstalada + ".novo";

    public static string? PastaRede()
    {
        try
        {
            // Pacote MSIX (Store) é atualizado pela própria Store.
            if (PastaInstalada.Contains(@"\WindowsApps\", StringComparison.OrdinalIgnoreCase)) return null;
            var arq = Path.Combine(PastaInstalada, ArquivoConfig);
            if (!File.Exists(arq)) return null;
            var linha = File.ReadAllLines(arq).Select(l => l.Trim()).FirstOrDefault(l => l.Length > 0 && !l.StartsWith('#'));
            return string.IsNullOrEmpty(linha) ? null : Environment.ExpandEnvironmentVariables(linha);
        }
        catch { return null; }
    }

    /// <summary>Há versão mais nova na pasta de rede? Pode demorar se a rede não responder: chamar fora da interface.</summary>
    public static Disponivel? Verificar()
    {
        var pasta = PastaRede();
        if (pasta == null) return null;
        try
        {
            var exe = Path.Combine(pasta, "app", "VisualizadorXml.exe");
            if (!File.Exists(exe)) return null;
            var remota = Ler(FileVersionInfo.GetVersionInfo(exe).FileVersion);
            var atual = Ler(typeof(Atualizador).Assembly.GetName().Version?.ToString());
            if (remota == null || atual == null || remota <= atual) return null;
            return new Disponivel(Curta(remota), Curta(atual), Path.GetDirectoryName(exe)!);
        }
        catch { return null; }
    }

    /// <summary>
    /// Copia a versão nova para uma pasta de preparo (o app segue aberto) e deixa pronto o script que,
    /// depois que o app fechar, troca os arquivos e abre de novo com os mesmos XMLs.
    /// </summary>
    public static async Task<string> PrepararAsync(Disponivel d, IReadOnlyCollection<string> reabrir, IProgress<int>? progresso)
    {
        var preparo = PastaPreparo;
        await Task.Run(() =>
        {
            if (Directory.Exists(preparo)) Directory.Delete(preparo, true);
            var arquivos = Directory.GetFiles(d.PastaApp, "*", SearchOption.AllDirectories);
            for (var i = 0; i < arquivos.Length; i++)
            {
                var destino = Path.Combine(preparo, Path.GetRelativePath(d.PastaApp, arquivos[i]));
                Directory.CreateDirectory(Path.GetDirectoryName(destino)!);
                File.Copy(arquivos[i], destino, true);
                progresso?.Report((i + 1) * 100 / arquivos.Length);
            }
        });

        // Confere a cópia antes de mexer na instalação.
        var exeNovo = Path.Combine(preparo, "VisualizadorXml.exe");
        if (!File.Exists(exeNovo) || Curta(Ler(FileVersionInfo.GetVersionInfo(exeNovo).FileVersion)) != d.Versao)
            throw new IOException("A cópia da versão nova ficou incompleta. Tente de novo.");
        // Quem instalou pela pasta de rede continua apontando para ela.
        if (!File.Exists(Path.Combine(preparo, ArquivoConfig)))
            File.Copy(Path.Combine(PastaInstalada, ArquivoConfig), Path.Combine(preparo, ArquivoConfig));

        var temp = Path.Combine(Path.GetTempPath(), "VisualizadorXml-atualizacao");
        Directory.CreateDirectory(temp);
        var lista = Path.Combine(temp, "reabrir.txt");
        File.WriteAllLines(lista, reabrir, new UTF8Encoding(false));

        var script = Path.Combine(temp, "trocar.cmd");
        var pid = Environment.ProcessId;
        var exe = Path.Combine(PastaInstalada, "VisualizadorXml.exe");
        // robocopy /MIR: a instalação fica igual à versão nova (remove o que não faz mais parte do programa).
        File.WriteAllText(script, $"""
            @echo off
            chcp 65001 >nul
            set /a n=0
            :espera
            tasklist /fi "PID eq {pid}" /nh | find "{pid}" >nul || goto trocar
            set /a n+=1
            if %n% geq 60 goto abrir
            timeout /t 1 /nobreak >nul
            goto espera
            :trocar
            robocopy "{preparo}" "{PastaInstalada}" /MIR /R:10 /W:1 /NFL /NDL /NJH /NJS /NP >nul
            if errorlevel 8 goto abrir
            rd /s /q "{preparo}" >nul 2>&1
            :abrir
            start "" "{exe}" --reabrir "{lista}"
            del "%~f0"
            """, new UTF8Encoding(false));
        return script;
    }

    /// <summary>Roda o script de troca, escondido; o app deve fechar logo em seguida.</summary>
    public static void Trocar(string script) =>
        Process.Start(new ProcessStartInfo("cmd.exe", $"/c \"{script}\"") { CreateNoWindow = true, UseShellExecute = false });

    /// <summary>Lista de XMLs que estavam abertos antes da atualização (e apaga a lista).</summary>
    public static string[] LerReabrir(string lista)
    {
        try
        {
            var linhas = File.ReadAllLines(lista).Where(l => l.Length > 0 && File.Exists(l)).ToArray();
            File.Delete(lista);
            return linhas;
        }
        catch { return []; }
    }

    /// <summary>Sobra de uma atualização que não terminou.</summary>
    public static void Limpar()
    {
        try { if (Directory.Exists(PastaPreparo) && PastaRede() != null) Directory.Delete(PastaPreparo, true); } catch { }
    }

    private static Version? Ler(string? s) => Version.TryParse(s, out var v)
        ? new Version(v.Major, v.Minor, Math.Max(v.Build, 0)) : null;
    private static string Curta(Version? v) => v == null ? "" : $"{v.Major}.{v.Minor}.{v.Build}";
}
