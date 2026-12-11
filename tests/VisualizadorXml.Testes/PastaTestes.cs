namespace VisualizadorXml.Testes;

/// <summary>Resumo de cada XML na aba "Pasta" (tipo, número, situação…).</summary>
public class PastaTestes
{
    [Theory]
    [InlineData("TRANSPORTADORA exemplo", "cte-exemplo.xml")]       // vários termos, sem diferenciar maiúsculas
    [InlineData("44.555.666/0001-77", "cte-exemplo.xml")]           // CNPJ com pontuação acha o CNPJ só com dígitos
    [InlineData("cte-exemplo", "cte-exemplo.xml")]                  // nome do arquivo
    public void Busca_nos_nao_carregados_acha_o_arquivo(string busca, string esperado)
    {
        using var tmp = new Amostras.PastaTemporaria("cte-exemplo.xml", "mdfe-exemplo.xml", "outro-xml.xml", "nfse-exemplo.xml");
        var achados = Pasta.Buscar(Directory.GetFiles(tmp.Caminho), tmp.Caminho, busca, 100, CancellationToken.None);
        Assert.Contains(achados, a => Path.GetFileName(a) == esperado);
        Assert.DoesNotContain(achados, a => Path.GetFileName(a) == "outro-xml.xml");
    }

    [Fact]
    public void Busca_sem_resultado_e_com_limite()
    {
        using var tmp = new Amostras.PastaTemporaria("cte-exemplo.xml", "mdfe-exemplo.xml", "nfse-exemplo.xml");
        var arquivos = Directory.GetFiles(tmp.Caminho);
        Assert.Empty(Pasta.Buscar(arquivos, tmp.Caminho, "palavra-que-nao-existe", 100, CancellationToken.None));
        Assert.Single(Pasta.Buscar(arquivos, tmp.Caminho, "exemplo", 1, CancellationToken.None));
    }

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
    [InlineData("cteos-exemplo.xml", "CT-e OS", "910")]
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
    public void Nfse_abrasf_2_04_e_reconhecida()
    {
        var l = Pasta.Resumir(Amostras.Caminho("nfse-abrasf-exemplo.xml"), Amostras.Pasta);
        Assert.Null(l.erro);
        Assert.Equal("NFS-e", l.tipo);
        Assert.Equal("318", l.numero);
        Assert.Equal("CONSULTORIA EXEMPLO SISTEMAS LTDA", l.emitNome);
        Assert.Equal("33444555000166", l.emitDoc);
        Assert.Equal("EMPRESA EXEMPLO DISTRIBUIDORA LTDA", l.destNome);
        Assert.Equal("MG", l.uf);
        Assert.Equal(3500.00m, l.valor);
        Assert.Equal("Autorizada", l.situacao);
        Assert.Equal("A", l.serie);
    }

    [Fact]
    public void Lista_abrasf_1_0_mostra_a_primeira_nota_cancelada()
    {
        var l = Pasta.Resumir(Amostras.Caminho("nfse-abrasf-lista-exemplo.xml"), Amostras.Pasta);
        Assert.Equal("NFS-e", l.tipo);
        Assert.Equal("2024000000000077", l.numero);
        Assert.Equal("55666777000188", l.emitDoc);
        Assert.Equal("11222333000181", l.destDoc);
        Assert.Equal(1250.00m, l.valor);
        Assert.Equal("Cancelada", l.situacao);
        Assert.StartsWith("Arquivo com 2 NFS-e", l.natOp);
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
