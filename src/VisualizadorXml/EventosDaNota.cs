using System.IO;

namespace VisualizadorXml;

/// <summary>
/// Procura, na mesma pasta do documento, os XMLs de evento ligados a ele (cancelamento, carta de correção…).
/// Lê só o texto de cada arquivo e confere a chave antes de interpretar, para ser rápido em pastas grandes.
/// </summary>
internal static class EventosDaNota
{
    private const int MaxArquivos = 20_000;
    private const long MaxTamanho = 2 * 1024 * 1024;

    public record Item(string tp, string desc, string? dh, int seq, string? texto, string? cStat, string? protocolo, string arquivo);

    /// <returns>null quando o arquivo não é NF-e/NFC-e/CT-e com chave.</returns>
    public static (string chave, List<Item> eventos)? Procurar(string caminho, CancellationToken cancelar)
    {
        var pasta = Path.GetDirectoryName(caminho);
        if (pasta == null || !Directory.Exists(pasta)) return null;
        var doc = Pasta.Resumir(caminho, pasta);
        if (doc.chave is not { Length: 44 or 50 } chave || doc.evento != null || doc.tipo is "Outro XML" or "Ilegível") return null;

        var eventos = new List<Item>();
        var opcoes = new EnumerationOptions { IgnoreInaccessible = true, MatchCasing = MatchCasing.CaseInsensitive };
        foreach (var arq in Directory.EnumerateFiles(pasta, "*.xml", opcoes).Take(MaxArquivos))
        {
            if (cancelar.IsCancellationRequested) break;
            if (string.Equals(arq, caminho, StringComparison.OrdinalIgnoreCase)) continue;
            try
            {
                if (new FileInfo(arq).Length > MaxTamanho) continue;
                var texto = File.ReadAllText(arq);
                if (!texto.Contains(chave, StringComparison.Ordinal)
                    || !(texto.Contains("infEvento", StringComparison.Ordinal) || texto.Contains("infPedReg", StringComparison.Ordinal))) continue;
                var l = Pasta.Resumir(arq, pasta);
                if (l.evento is { } ev && ev.chave == chave)
                    eventos.Add(new(ev.tp, ev.desc, l.emissao, ev.seq, ev.texto, ev.cStat, l.protocolo, arq));
            }
            catch { /* arquivo em uso ou ilegível: ignora */ }
        }
        eventos.Sort((a, b) => string.CompareOrdinal(a.dh, b.dh) is var c && c != 0 ? c : a.seq.CompareTo(b.seq));
        return (chave, eventos);
    }
}
