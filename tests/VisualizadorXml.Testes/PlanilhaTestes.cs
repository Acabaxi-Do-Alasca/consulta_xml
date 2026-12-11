using System.IO.Compression;
using System.Xml.Linq;

namespace VisualizadorXml.Testes;

/// <summary>Excel da aba Pasta: aba Documentos + aba Itens com os produtos das NF-e/NFC-e.</summary>
public class PlanilhaTestes
{
    private static readonly XNamespace Ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";

    [Fact]
    public void Itens_da_nfe_vem_com_dados_da_nota_e_tributos()
    {
        var itens = ItensNota.Ler(Amostras.Caminho("nfe-exemplo.xml"), "Cancelada").ToList();
        var xml = XDocument.Load(Amostras.Caminho("nfe-exemplo.xml"));
        var dets = xml.Descendants().Count(e => e.Name.LocalName == "det");

        Assert.Equal(dets, itens.Count);
        Assert.All(itens, l => Assert.Equal(ItensNota.Colunas.Length, l.Length));
        var col = (string titulo) => Array.FindIndex(ItensNota.Colunas, c => c.titulo == titulo);
        Assert.All(itens, l => Assert.Equal(1234d, l[col("Número")]));
        Assert.All(itens, l => Assert.Equal("Cancelada", l[col("Situação")]));
        Assert.All(itens, l => Assert.Equal("6102", l[col("CFOP")]));
        Assert.Equal(1d, itens[0][col("Item")]);
        // A soma dos itens bate com o total dos produtos da nota.
        var vProd = double.Parse(xml.Descendants().First(e => e.Name.LocalName == "ICMSTot").Elements().First(e => e.Name.LocalName == "vProd").Value,
            System.Globalization.CultureInfo.InvariantCulture);
        Assert.Equal(vProd, itens.Sum(l => (double)l[col("Valor total")]!), 2);
    }

    [Theory]
    [InlineData("nfce-exemplo.xml", true)]
    [InlineData("nfe-reforma-exemplo.xml", true)]
    [InlineData("cte-exemplo.xml", false)]
    [InlineData("evento-cancelamento.xml", false)]
    [InlineData("outro-xml.xml", false)]
    public void So_nfe_e_nfce_tem_itens(string amostra, bool temItens) =>
        Assert.Equal(temItens, ItensNota.Ler(Amostras.Caminho(amostra), null).Any());

    [Fact]
    public void Reforma_traz_ibs_cbs_por_item()
    {
        var itens = ItensNota.Ler(Amostras.Caminho("nfe-reforma-exemplo.xml"), null).ToList();
        var cbs = Array.FindIndex(ItensNota.Colunas, c => c.titulo == "CBS");
        Assert.Contains(itens, l => l[cbs] is double v && v > 0);
    }

    [Fact]
    public void Grava_xlsx_com_duas_abas()
    {
        using var tmp = new Amostras.PastaTemporaria();
        var destino = Path.Combine(tmp.Caminho, "teste.xlsx");
        var itens = ItensNota.Ler(Amostras.Caminho("nfe-exemplo.xml"), "Autorizada").ToList();
        Planilha.Gravar(destino,
        [
            new("Documentos", [new("Tipo", "texto", 10), new("Valor", "moeda", 12)], [["NF-e", 1571.38], ["CT-e", null]]),
            new("Itens", ItensNota.Colunas, itens),
        ]);

        using var zip = ZipFile.OpenRead(destino);
        var wb = XDocument.Load(zip.GetEntry("xl/workbook.xml")!.Open());
        Assert.Equal(["Documentos", "Itens"], wb.Descendants(Ns + "sheet").Select(s => (string)s.Attribute("name")!));
        var linhas = (int n) => XDocument.Load(zip.GetEntry($"xl/worksheets/sheet{n}.xml")!.Open()).Descendants(Ns + "row").Count();
        Assert.Equal(3, linhas(1));
        Assert.Equal(itens.Count + 1, linhas(2));
        Assert.NotNull(zip.GetEntry("xl/styles.xml"));
    }
}
