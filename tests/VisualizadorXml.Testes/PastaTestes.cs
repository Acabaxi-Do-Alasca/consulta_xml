namespace VisualizadorXml.Testes;

/// <summary>Resumo de cada XML na aba "Pasta" (tipo, número, situação…).</summary>
public class PastaTestes
{
    [Fact]
    public void Procura_so_os_eventos_entre_os_nao_carregados()
    {
        using var tmp = new Amostras.PastaTemporaria("nfe-exemplo.xml", "cte-exemplo.xml", "outro-xml.xml",
            "evento-cancelamento.xml", "nfse-evento-cancelamento.xml");
        var arquivos = Directory.GetFiles(tmp.Caminho);
        var achados = new List<Pasta.Linha>();

        var n = Pasta.ProcurarEventos(arquivos, tmp.Caminho, lote => { lock (achados) achados.AddRange(lote); }, CancellationToken.None);

        Assert.Equal(2, n);
        Assert.Equal(2, achados.Count);
        Assert.All(achados, l => Assert.NotNull(l.evento?.chave));
        Assert.Contains(achados, l => l.evento!.tp == "110111");
        Assert.Contains(achados, l => l.evento!.tp == "101101");
    }

    [Theory]
    [InlineData("nfe-exemplo.xml", "NF-e", "1234")]
    [InlineData("nfe-reforma-exemplo.xml", "NF-e", "1234")]
    [InlineData("nfce-exemplo.xml", "NFC-e", "456")]
    [InlineData("cte-exemplo.xml", "CT-e", null)]
    [InlineData("mdfe-exemplo.xml", "MDF-e", "321")]
    [InlineData("nfse-exemplo.xml", "NFS-e", "57")]
    public void Documento_fiscal_e_reconhecido(string amostra, string tipo, string? numero)
    {
        var l = Pasta.Resumir(Amostras.Caminho(amostra), Amostras.Pasta);

        Assert.Null(l.erro);
        Assert.Equal(tipo, l.tipo);
        if (numero != null) Assert.Equal(numero, l.numero?.TrimStart('0'));
        Assert.False(string.IsNullOrEmpty(l.chave));
        Assert.Equal(l.tipo == "NFS-e" ? 50 : 44, l.chave!.Length);
        Assert.False(string.IsNullOrEmpty(l.emitNome));
    }

    [Fact]
    public void Nfse_de_homologacao_autorizada()
    {
        var l = Pasta.Resumir(Amostras.Caminho("nfse-exemplo.xml"), Amostras.Pasta);
        Assert.Equal("Autorizada", l.situacao);
        Assert.True(l.homologacao);
        Assert.Equal("SP", l.uf);
        Assert.Equal(4800.00m, l.valor);
    }

    [Theory]
    [InlineData("evento-cancelamento.xml", "110111")]
    [InlineData("nfse-evento-cancelamento.xml", "101101")]
    public void Evento_traz_o_tipo_e_a_chave_da_nota(string amostra, string tpEvento)
    {
        var l = Pasta.Resumir(Amostras.Caminho(amostra), Amostras.Pasta);
        Assert.NotNull(l.evento);
        Assert.Equal(tpEvento, l.evento!.tp);
        Assert.False(string.IsNullOrEmpty(l.evento.chave));
    }

    [Fact]
    public void Xml_comum_nao_quebra_a_lista()
    {
        var l = Pasta.Resumir(Amostras.Caminho("outro-xml.xml"), Amostras.Pasta);
        Assert.NotNull(l);
    }
}
