namespace VisualizadorXml.Testes;

/// <summary>Eventos (cancelamento, CC-e…) achados na mesma pasta da nota.</summary>
public class EventosDaNotaTestes
{
    [Fact]
    public void Cancelamento_da_nfse_e_ligado_a_nota()
    {
        using var pasta = new Amostras.PastaTemporaria("nfse-exemplo.xml", "nfse-evento-cancelamento.xml", "nfe-exemplo.xml");

        var r = EventosDaNota.Procurar(Path.Combine(pasta.Caminho, "nfse-exemplo.xml"), CancellationToken.None);

        Assert.NotNull(r);
        Assert.Equal(50, r.Value.chave.Length);
        var ev = Assert.Single(r.Value.eventos);
        Assert.Equal("101101", ev.tp);
        Assert.EndsWith("nfse-evento-cancelamento.xml", ev.arquivo);
    }

    [Fact]
    public void Cancelamento_da_nfe_e_ligado_a_nota()
    {
        using var pasta = new Amostras.PastaTemporaria("nfe-exemplo.xml", "evento-cancelamento.xml", "nfse-evento-cancelamento.xml");

        var r = EventosDaNota.Procurar(Path.Combine(pasta.Caminho, "nfe-exemplo.xml"), CancellationToken.None);

        Assert.NotNull(r);
        var ev = Assert.Single(r.Value.eventos);
        Assert.Equal("110111", ev.tp);
    }

    [Fact]
    public void Nota_sem_eventos_na_pasta()
    {
        using var pasta = new Amostras.PastaTemporaria("mdfe-exemplo.xml", "nfe-exemplo.xml");

        var r = EventosDaNota.Procurar(Path.Combine(pasta.Caminho, "mdfe-exemplo.xml"), CancellationToken.None);

        Assert.True(r == null || r.Value.eventos.Count == 0);
    }
}
