using System.IO;

namespace VisualizadorXml.Testes;

/// <summary>Acesso aos XMLs de exemplo da pasta amostras\ do repositório.</summary>
internal static class Amostras
{
    public static readonly string Pasta = Achar();

    private static string Achar()
    {
        for (var d = new DirectoryInfo(AppContext.BaseDirectory); d != null; d = d.Parent)
        {
            var p = Path.Combine(d.FullName, "amostras");
            if (File.Exists(Path.Combine(p, "nfe-exemplo.xml"))) return p;
        }
        throw new DirectoryNotFoundException("Pasta amostras\\ não encontrada acima de " + AppContext.BaseDirectory);
    }

    public static string Caminho(string nome) => Path.Combine(Pasta, nome);
    public static string Texto(string nome) => LeitorDocumento.LerTexto(Caminho(nome));

    /// <summary>Documentos fiscais de exemplo (os que viram DANFE/DACTE/DAMDFE/DANFSe ou página de evento).</summary>
    public static IEnumerable<object[]> Fiscais() =>
    [
        ["nfe-exemplo.xml"], ["nfe-reforma-exemplo.xml"], ["nfce-exemplo.xml"], ["cte-exemplo.xml"], ["cteos-exemplo.xml"],
        ["mdfe-exemplo.xml"], ["nfse-exemplo.xml"], ["nfse-abrasf-exemplo.xml"], ["evento-cancelamento.xml"], ["nfse-evento-cancelamento.xml"],
    ];

    /// <summary>Pasta temporária com cópias de alguns exemplos (apagada no Dispose).</summary>
    public sealed class PastaTemporaria : IDisposable
    {
        public string Caminho { get; } = Directory.CreateTempSubdirectory("visualizador-testes-").FullName;

        public PastaTemporaria(params string[] amostras)
        {
            foreach (var a in amostras) File.Copy(Amostras.Caminho(a), Path.Combine(Caminho, a));
        }

        public string Gravar(string nome, string texto)
        {
            var p = Path.Combine(Caminho, nome);
            File.WriteAllText(p, texto);
            return p;
        }

        public void Dispose()
        {
            try { Directory.Delete(Caminho, true); } catch { /* arquivo preso por antivírus etc.: fica no %TEMP% */ }
        }
    }
}
