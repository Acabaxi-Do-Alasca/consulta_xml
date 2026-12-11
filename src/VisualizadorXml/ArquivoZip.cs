using System.IO;
using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;

namespace VisualizadorXml;

/// <summary>
/// Abre um .zip de XMLs (como contador e cliente costumam mandar): extrai só os .xml para uma pasta temporária,
/// que o app mostra como uma pasta comum (aba Pasta, eventos da nota, PDFs, Excel, comparação).
/// Os XMLs extraídos ficam em %TEMP%\VisualizadorXml-zip e são apagados depois de alguns dias.
/// </summary>
internal static class ArquivoZip
{
    public record Resultado(string Pasta, int Xmls, int Ignorados, string? Aviso);

    public const int MaxEntradas = Pasta.MaxArquivos;
    private const long MaxPorArquivo = 30L * 1024 * 1024;
    private const long MaxTotal = 2L * 1024 * 1024 * 1024;
    private static readonly TimeSpan Validade = TimeSpan.FromDays(3);

    public static string RaizTemp => Path.Combine(Path.GetTempPath(), "VisualizadorXml-zip");

    public static bool EhZip(string caminho) =>
        caminho.EndsWith(".zip", StringComparison.OrdinalIgnoreCase) && File.Exists(caminho);

    /// <summary>A pasta temporária é de um .zip? Devolve o .zip (para sugerir a pasta dele ao salvar PDFs/Excel).</summary>
    public static string? ZipDaPasta(string pasta)
    {
        try
        {
            var raiz = Path.GetFullPath(RaizTemp) + Path.DirectorySeparatorChar;
            var cheia = Path.GetFullPath(pasta);
            if (!cheia.StartsWith(raiz, StringComparison.OrdinalIgnoreCase)) return null;
            var origem = Path.Combine(raiz, cheia[raiz.Length..].Split(Path.DirectorySeparatorChar)[0], ".origem");
            return File.Exists(origem) ? File.ReadAllText(origem).Trim() : null;
        }
        catch { return null; }
    }

    /// <summary>Extrai os .xml do zip. Se o mesmo zip (mesmo caminho, tamanho e data) já foi extraído, reaproveita.</summary>
    public static Resultado Extrair(string zip)
    {
        var info = new FileInfo(zip);
        var id = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(
            $"{info.FullName.ToLowerInvariant()}|{info.Length}|{info.LastWriteTimeUtc.Ticks}")))[..12];
        var nome = Path.GetFileNameWithoutExtension(zip);
        foreach (var c in Path.GetInvalidFileNameChars()) nome = nome.Replace(c, '_');
        if (nome.Length > 40) nome = nome[..40];
        // Pasta com o nome do zip: é o nome que aparece na aba.
        var pasta = Path.Combine(RaizTemp, id, nome);
        var pronto = Path.Combine(RaizTemp, id, ".pronto");
        if (File.Exists(pronto) && Directory.Exists(pasta))
        {
            Directory.SetLastWriteTime(Path.Combine(RaizTemp, id), DateTime.Now);   // em uso: não é apagada na limpeza
            var p = File.ReadAllText(pronto).Split('|');
            return new Resultado(pasta, int.Parse(p[0]), int.Parse(p[1]), p.Length > 2 && p[2].Length > 0 ? p[2] : null);
        }

        if (Directory.Exists(Path.Combine(RaizTemp, id))) Directory.Delete(Path.Combine(RaizTemp, id), true);
        Directory.CreateDirectory(pasta);
        File.WriteAllText(Path.Combine(RaizTemp, id, ".origem"), info.FullName);

        var raiz = Path.GetFullPath(pasta) + Path.DirectorySeparatorChar;
        int xmls = 0, ignorados = 0;
        long total = 0;
        string? aviso = null;
        using (var arq = ZipFile.OpenRead(zip))
        {
            foreach (var e in arq.Entries)
            {
                if (e.Name.Length == 0) continue;   // pasta
                if (!e.Name.EndsWith(".xml", StringComparison.OrdinalIgnoreCase)) { ignorados++; continue; }
                if (xmls >= MaxEntradas) { aviso = $"O arquivo tem mais de {MaxEntradas:N0} XMLs; só os primeiros foram abertos."; break; }
                if (e.Length > MaxPorArquivo) { ignorados++; continue; }
                if (total + e.Length > MaxTotal) { aviso = "O arquivo descompactado passa de 2 GB; só parte dos XMLs foi aberta."; break; }

                // Nada de gravar fora da pasta (caminhos com ".." ou absolutos dentro do zip).
                var rel = e.FullName.Replace('\\', '/').TrimStart('/');
                var alvo = Path.GetFullPath(Path.Combine(pasta, rel));
                if (!alvo.StartsWith(raiz, StringComparison.OrdinalIgnoreCase)) { ignorados++; continue; }
                if (File.Exists(alvo)) alvo = Path.Combine(Path.GetDirectoryName(alvo)!, $"{Path.GetFileNameWithoutExtension(alvo)} ({xmls}).xml");

                Directory.CreateDirectory(Path.GetDirectoryName(alvo)!);
                // Copia no máximo o tamanho declarado + 1 byte: um zip que mente o tamanho não enche o disco.
                using (var origem = e.Open())
                using (var destino = File.Create(alvo))
                {
                    var copiados = Copiar(origem, destino, e.Length + 1);
                    if (copiados > e.Length) { destino.Close(); File.Delete(alvo); ignorados++; continue; }
                }
                File.SetLastWriteTime(alvo, e.LastWriteTime.DateTime);
                total += e.Length;
                xmls++;
            }
        }
        File.WriteAllText(pronto, $"{xmls}|{ignorados}|{aviso}");
        return new Resultado(pasta, xmls, ignorados, aviso);
    }

    private static long Copiar(Stream origem, Stream destino, long limite)
    {
        var buffer = new byte[81920];
        long total = 0;
        int n;
        while (total < limite && (n = origem.Read(buffer, 0, (int)Math.Min(buffer.Length, limite - total))) > 0)
        {
            destino.Write(buffer, 0, n);
            total += n;
        }
        return total;
    }

    /// <summary>Apaga extrações antigas (chamado ao abrir o app).</summary>
    public static void Limpar()
    {
        try
        {
            if (!Directory.Exists(RaizTemp)) return;
            foreach (var d in Directory.GetDirectories(RaizTemp))
                if (DateTime.Now - Directory.GetLastWriteTime(d) > Validade)
                    try { Directory.Delete(d, true); } catch { }
        }
        catch { }
    }
}
