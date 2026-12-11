using System.IO.Compression;
using System.Text;

namespace VisualizadorXml.Testes;

public class ArquivoZipTestes
{
    private static string CriarZip(string pasta, string nome, params (string caminho, string conteudo)[] entradas)
    {
        var zip = Path.Combine(pasta, nome);
        using var arq = ZipFile.Open(zip, ZipArchiveMode.Create);
        foreach (var (caminho, conteudo) in entradas)
        {
            using var w = new StreamWriter(arq.CreateEntry(caminho).Open(), new UTF8Encoding(false));
            w.Write(conteudo);
        }
        return zip;
    }

    [Fact]
    public void Extrai_so_os_xmls_e_mantem_as_subpastas()
    {
        using var tmp = new Amostras.PastaTemporaria();
        var zip = CriarZip(tmp.Caminho, "notas de março.zip",
            ("nfe-exemplo.xml", Amostras.Texto("nfe-exemplo.xml")),
            ("canc/evento-cancelamento.xml", Amostras.Texto("evento-cancelamento.xml")),
            ("leia-me.txt", "não é XML"),
            ("danfe.PDF", "%PDF"));

        var r = ArquivoZip.Extrair(zip);

        Assert.Equal(2, r.Xmls);
        Assert.Equal(2, r.Ignorados);
        Assert.Null(r.Aviso);
        Assert.Equal("notas de março", Path.GetFileName(r.Pasta));
        Assert.True(File.Exists(Path.Combine(r.Pasta, "nfe-exemplo.xml")));
        Assert.True(File.Exists(Path.Combine(r.Pasta, "canc", "evento-cancelamento.xml")));
        Assert.Equal(Amostras.Texto("nfe-exemplo.xml"), File.ReadAllText(Path.Combine(r.Pasta, "nfe-exemplo.xml")));
        // A aba Pasta lê a extração como qualquer pasta, e o cancelamento continua ligado à nota.
        var linhas = Pasta.Arquivos(r.Pasta, true).Select(a => Pasta.Resumir(a, r.Pasta)).ToList();
        Assert.Contains(linhas, l => l.tipo == "NF-e");
        Assert.Contains(linhas, l => l.evento?.tp == "110111");
    }

    [Fact]
    public void Nao_grava_fora_da_pasta_com_caminhos_maliciosos()
    {
        using var tmp = new Amostras.PastaTemporaria();
        var nomeFora = $"fora-{Guid.NewGuid():N}.xml";
        var zip = CriarZip(tmp.Caminho, "malicioso.zip",
            ($"../../{nomeFora}", "<a/>"),
            ($"..\\..\\..\\{nomeFora}", "<a/>"),
            ("ok.xml", "<a/>"));

        var r = ArquivoZip.Extrair(zip);

        Assert.Equal(1, r.Xmls);
        Assert.Equal(2, r.Ignorados);
        var raizTemp = ArquivoZip.RaizTemp;
        Assert.Empty(Directory.GetFiles(raizTemp, nomeFora, SearchOption.AllDirectories));
        Assert.False(File.Exists(Path.Combine(Path.GetTempPath(), nomeFora)));
    }

    [Fact]
    public void Lembra_o_zip_de_origem_e_reaproveita_a_extracao()
    {
        using var tmp = new Amostras.PastaTemporaria();
        var zip = CriarZip(tmp.Caminho, "lote.zip", ("a.xml", "<a/>"), ("b.xml", "<b/>"));

        var r1 = ArquivoZip.Extrair(zip);
        File.WriteAllText(Path.Combine(r1.Pasta, "marcador.txt"), "");
        var r2 = ArquivoZip.Extrair(zip);

        Assert.Equal(r1.Pasta, r2.Pasta);
        Assert.True(File.Exists(Path.Combine(r2.Pasta, "marcador.txt")), "deveria reaproveitar a extração");
        Assert.Equal(Path.GetFullPath(zip), ArquivoZip.ZipDaPasta(r1.Pasta));
        Assert.Null(ArquivoZip.ZipDaPasta(tmp.Caminho));
    }

    [Fact]
    public void Zip_corrompido_da_erro_claro()
    {
        using var tmp = new Amostras.PastaTemporaria();
        var zip = Path.Combine(tmp.Caminho, "quebrado.zip");
        File.WriteAllText(zip, "isto não é um zip");
        Assert.Throws<InvalidDataException>(() => ArquivoZip.Extrair(zip));
    }
}
