namespace VisualizadorXml.Testes;

/// <summary>Validação pelos schemas oficiais embutidos.</summary>
public class ValidadorTestes
{
    private const string FaltaAssinatura = "falta a tag <Signature>";

    [Theory]
    [InlineData("nfe-exemplo.xml", "NF-e 4.00")]
    [InlineData("nfe-reforma-exemplo.xml", "NF-e 4.00")]
    [InlineData("nfce-exemplo.xml", "NFC-e 4.00")]
    [InlineData("cte-exemplo.xml", "CT-e 4.00")]
    [InlineData("cteos-exemplo.xml", "CT-e OS 4.00")]
    [InlineData("mdfe-exemplo.xml", "MDF-e 3.00")]
    [InlineData("evento-cancelamento.xml", "Evento de cancelamento da NF-e")]
    [InlineData("nfse-exemplo.xml", "NFS-e 1.01")]
    [InlineData("nfse-evento-cancelamento.xml", "Evento da NFS-e 1.01")]
    public void Amostras_so_podem_falhar_por_falta_de_assinatura(string amostra, string schemaEsperado)
    {
        var r = Validador.Validar(Amostras.Texto(amostra));

        Assert.Contains(schemaEsperado, r.descricao);
        // As amostras são fictícias: algumas não têm assinatura. Qualquer outro erro é problema no exemplo ou no schema.
        Assert.DoesNotContain(r.erros, e => !e.mensagem.Contains(FaltaAssinatura));
        Assert.Equal(r.erros.Count == 0 ? "valido" : "invalido", r.situacao);
    }

    [Theory]
    [InlineData("nfse-abrasf-exemplo.xml")]
    [InlineData("nfse-abrasf-lista-exemplo.xml")]
    public void Nfse_abrasf_fica_sem_schema(string amostra)
    {
        // Cada prefeitura/provedor publica o próprio XSD ABRASF: o app não valida, e não pode acusar erro.
        var r = Validador.Validar(Amostras.Texto(amostra));
        Assert.Equal("semSchema", r.situacao);
    }

    [Fact]
    public void Xml_que_nao_e_fiscal_fica_sem_schema()
    {
        var r = Validador.Validar(Amostras.Texto("outro-xml.xml"));
        Assert.Equal("semSchema", r.situacao);
    }

    [Fact]
    public void Xml_quebrado_e_malformado()
    {
        var r = Validador.Validar("<NFe xmlns=\"http://www.portalfiscal.inf.br/nfe\"><infNFe>");
        Assert.Equal("malformado", r.situacao);
    }

    [Theory]
    // NF-e: CFOP fora do padrão
    [InlineData("nfe-exemplo.xml", "<CFOP>6102</CFOP>", "<CFOP>9102</CFOP>", "CFOP")]
    // NFS-e: código de tributação com pontos e retenção do ISSQN fora da lista
    [InlineData("nfse-exemplo.xml", "<cTribNac>010101</cTribNac>", "<cTribNac>1.01.01</cTribNac>", "cTribNac")]
    [InlineData("nfse-exemplo.xml", "<tpRetISSQN>1</tpRetISSQN>", "<tpRetISSQN>7</tpRetISSQN>", "tpRetISSQN")]
    // MDF-e: a placa fica no modal rodoviário (xs:any no schema principal), conferido numa segunda passada
    [InlineData("mdfe-exemplo.xml", "<placa>", "<placa>!", "placa")]
    public void Erro_de_preenchimento_e_apontado_no_campo(string amostra, string de, string para, string campo)
    {
        var original = Amostras.Texto(amostra);
        Assert.Contains(de, original);   // garante que o teste mexe em algo que existe no exemplo
        var r = Validador.Validar(ReplaceFirst(original, de, para));

        Assert.Equal("invalido", r.situacao);
        Assert.Contains(r.erros, e => e.caminho.EndsWith(campo) || e.caminho.Contains("/" + campo + "/"));
    }

    [Fact]
    public void Nfse_e_conferida_pelo_schema_da_sua_versao()
    {
        var v102 = Amostras.Texto("nfse-exemplo.xml").Replace("versao=\"1.01\"", "versao=\"1.02\"");
        var r = Validador.Validar(v102);
        Assert.Contains("NFS-e 1.02", r.descricao);
    }

    private static string ReplaceFirst(string texto, string de, string para)
    {
        var i = texto.IndexOf(de, StringComparison.Ordinal);
        return texto[..i] + para + texto[(i + de.Length)..];
    }
}
