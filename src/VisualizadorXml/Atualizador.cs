using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace VisualizadorXml;

/// <summary>
/// Atualização automática. De onde vem a versão nova está no arquivo atualizacao.txt ao lado do .exe,
/// gravado por scripts\publicar.ps1:
///   "github"        → último Release do repositório <see cref="RepoGitHub"/> (padrão do publicar.ps1);
///   uma pasta (\\servidor\...) → &lt;pasta&gt;\app\VisualizadorXml.exe (publicar.ps1 -PastaRede).
/// Sem atualizacao.txt (build de desenvolvimento, pacote da Microsoft Store) nada é verificado.
/// </summary>
internal static class Atualizador
{
    /// <param name="PastaApp">Pasta de rede com a versão nova (origem pasta).</param>
    /// <param name="Zip">Endereço do .zip do Release e do seu hash SHA-256 (origem GitHub).</param>
    public record Disponivel(string Versao, string Atual, string? PastaApp, string? Zip = null, string? Sha = null);

    /// <summary>Único repositório de onde o app baixa atualizações (fixo no programa, não vem da configuração).</summary>
    public const string RepoGitHub = "Acabaxi-Do-Alasca/consulta_xml";
    private const string OrigemGitHub = "github";
    private static readonly string PrefixoDownload = $"https://github.com/{RepoGitHub}/releases/download/";

    private const string ArquivoConfig = "atualizacao.txt";
    private static string PastaInstalada => AppContext.BaseDirectory.TrimEnd('\\');
    private static string PastaPreparo => PastaInstalada + ".novo";
    private static string PastaTemp => Path.Combine(Path.GetTempPath(), "VisualizadorXml-atualizacao");

    private static readonly Lazy<HttpClient> Http = new(() =>
    {
        var h = new HttpClient { Timeout = TimeSpan.FromMinutes(10) };
        h.DefaultRequestHeaders.UserAgent.ParseAdd($"VisualizadorXml/{Curta(Ler(typeof(Atualizador).Assembly.GetName().Version?.ToString()))}");
        return h;
    });

    /// <summary>"github", o caminho da pasta de rede, ou null (sem atualização automática).</summary>
    public static string? Origem()
    {
        try
        {
            // Pacote MSIX (Store) é atualizado pela própria Store.
            if (PastaInstalada.Contains(@"\WindowsApps\", StringComparison.OrdinalIgnoreCase)) return null;
            var arq = Path.Combine(PastaInstalada, ArquivoConfig);
            if (!File.Exists(arq)) return null;
            var linha = File.ReadAllLines(arq).Select(l => l.Trim()).FirstOrDefault(l => l.Length > 0 && !l.StartsWith('#'));
            if (string.IsNullOrEmpty(linha)) return null;
            return linha.Equals(OrigemGitHub, StringComparison.OrdinalIgnoreCase) ? OrigemGitHub : Environment.ExpandEnvironmentVariables(linha);
        }
        catch { return null; }
    }

    /// <summary>Há versão mais nova? Pode demorar se a rede não responder: chamar fora da interface.</summary>
    public static Disponivel? Verificar()
    {
        var origem = Origem();
        if (origem == null) return null;
        if (origem == OrigemGitHub) return VerificarGitHub();
        var pasta = origem;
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

    /// <summary>Último Release publicado (não conta rascunhos nem pré-lançamentos). Sem internet: null.</summary>
    private static Disponivel? VerificarGitHub()
    {
        try
        {
            using var resp = Http.Value.GetAsync($"https://api.github.com/repos/{RepoGitHub}/releases/latest").GetAwaiter().GetResult();
            if (!resp.IsSuccessStatusCode) return null;
            using var json = JsonDocument.Parse(resp.Content.ReadAsStringAsync().GetAwaiter().GetResult());
            var r = json.RootElement;
            var remota = Ler(r.GetProperty("tag_name").GetString()?.TrimStart('v', 'V'));
            var atual = Ler(typeof(Atualizador).Assembly.GetName().Version?.ToString());
            if (remota == null || atual == null || remota <= atual) return null;

            string? zip = null, sha = null;
            foreach (var a in r.GetProperty("assets").EnumerateArray())
            {
                var nome = a.GetProperty("name").GetString() ?? "";
                var url = a.GetProperty("browser_download_url").GetString() ?? "";
                if (!url.StartsWith(PrefixoDownload, StringComparison.Ordinal)) continue;
                if (nome.StartsWith("VisualizadorXml-", StringComparison.OrdinalIgnoreCase) && nome.EndsWith(".zip.sha256", StringComparison.OrdinalIgnoreCase)) sha = url;
                else if (nome.StartsWith("VisualizadorXml-", StringComparison.OrdinalIgnoreCase) && nome.EndsWith(".zip", StringComparison.OrdinalIgnoreCase)) zip = url;
            }
            // Sem o hash não dá para conferir o download: não oferece.
            return zip != null && sha != null ? new Disponivel(Curta(remota), Curta(atual), null, zip, sha) : null;
        }
        catch { return null; }
    }

    /// <summary>
    /// Copia (pasta de rede) ou baixa e confere (GitHub) a versão nova numa pasta de preparo, com o app ainda aberto,
    /// e deixa pronto o script que, depois que o app fechar, troca os arquivos e abre de novo com os mesmos XMLs.
    /// </summary>
    public static async Task<string> PrepararAsync(Disponivel d, IReadOnlyCollection<string> reabrir, IProgress<int>? progresso)
    {
        var preparo = PastaPreparo;
        if (d.Zip != null) await BaixarAsync(d, preparo, progresso);
        else await Task.Run(() =>
        {
            if (Directory.Exists(preparo)) Directory.Delete(preparo, true);
            var arquivos = Directory.GetFiles(d.PastaApp!, "*", SearchOption.AllDirectories);
            for (var i = 0; i < arquivos.Length; i++)
            {
                var destino = Path.Combine(preparo, Path.GetRelativePath(d.PastaApp!, arquivos[i]));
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

        var temp = PastaTemp;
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

    /// <summary>Baixa o .zip do Release, confere o SHA-256 publicado junto e extrai a pasta app\ do pacote.</summary>
    private static async Task BaixarAsync(Disponivel d, string preparo, IProgress<int>? progresso)
    {
        var http = Http.Value;
        var esperado = (await http.GetStringAsync(d.Sha)).Trim().Split(' ', '\t', '\r', '\n')[0];
        if (esperado.Length != 64) throw new IOException("O hash da versão nova não veio no formato esperado.");

        Directory.CreateDirectory(PastaTemp);
        var zip = Path.Combine(PastaTemp, "pacote.zip");
        using (var resp = await http.GetAsync(d.Zip, HttpCompletionOption.ResponseHeadersRead))
        {
            resp.EnsureSuccessStatusCode();
            var total = resp.Content.Headers.ContentLength ?? 0;
            await using var origem = await resp.Content.ReadAsStreamAsync();
            await using var destino = File.Create(zip);
            var buffer = new byte[81920];
            long lidos = 0; int n, ultimo = -1;
            while ((n = await origem.ReadAsync(buffer)) > 0)
            {
                await destino.WriteAsync(buffer.AsMemory(0, n));
                lidos += n;
                var pct = total > 0 ? (int)(lidos * 85 / total) : 0;
                if (pct != ultimo) { progresso?.Report(pct); ultimo = pct; }
            }
        }

        await Task.Run(() =>
        {
            string hash;
            using (var f = File.OpenRead(zip)) hash = Convert.ToHexString(SHA256.HashData(f));
            if (!hash.Equals(esperado, StringComparison.OrdinalIgnoreCase))
            {
                File.Delete(zip);
                throw new IOException("O download da versão nova não confere com o publicado (hash diferente). Tente de novo mais tarde.");
            }

            if (Directory.Exists(preparo)) Directory.Delete(preparo, true);
            var raiz = Path.GetFullPath(preparo) + Path.DirectorySeparatorChar;
            using (var arq = ZipFile.OpenRead(zip))
            {
                // O Compress-Archive do Windows PowerShell grava os caminhos com "\".
                var doApp = arq.Entries.Where(e => e.FullName.Replace('\\', '/').StartsWith("app/", StringComparison.OrdinalIgnoreCase) && e.Name.Length > 0).ToList();
                for (var i = 0; i < doApp.Count; i++)
                {
                    var rel = doApp[i].FullName.Replace('\\', '/')["app/".Length..];
                    var alvo = Path.GetFullPath(Path.Combine(preparo, rel));
                    if (!alvo.StartsWith(raiz, StringComparison.OrdinalIgnoreCase)) throw new IOException("Pacote da versão nova inválido.");
                    Directory.CreateDirectory(Path.GetDirectoryName(alvo)!);
                    doApp[i].ExtractToFile(alvo, true);
                    progresso?.Report(85 + (i + 1) * 15 / doApp.Count);
                }
            }
            File.Delete(zip);
        });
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
        try { if (Directory.Exists(PastaPreparo) && Origem() != null) Directory.Delete(PastaPreparo, true); } catch { }
    }

    private static Version? Ler(string? s) => Version.TryParse(s, out var v)
        ? new Version(v.Major, v.Minor, Math.Max(v.Build, 0)) : null;
    private static string Curta(Version? v) => v == null ? "" : $"{v.Major}.{v.Minor}.{v.Build}";
}
