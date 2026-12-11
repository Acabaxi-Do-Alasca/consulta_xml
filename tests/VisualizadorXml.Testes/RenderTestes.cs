using System.Diagnostics;
using System.Text;
using System.Text.RegularExpressions;

namespace VisualizadorXml.Testes;

/// <summary>
/// Monta cada exemplo de verdade (WebView2 + documentos.js) e gera o PDF pela linha de comando
/// (VisualizadorXml.exe --pdf saida.pdf entrada.xml). Pega erro de JavaScript na montagem do DANFE/DACTE/
/// DAMDFE/DANFSe (o app sai com código 5) e documento que deveria caber numa folha e passou para duas.
/// Mais lentos que os outros (~2 s cada): rode só os outros com  dotnet test --filter Categoria!=Render
/// </summary>
[Trait("Categoria", "Render")]
public class RenderTestes
{
    private static readonly string Exe = Path.Combine(AppContext.BaseDirectory, "VisualizadorXml.exe");

    [Theory]
    [MemberData(nameof(Amostras.Fiscais), MemberType = typeof(Amostras))]
    public void Exemplo_vira_pdf_de_uma_pagina(string amostra)
    {
        using var pasta = new Amostras.PastaTemporaria();
        var pdf = Path.Combine(pasta.Caminho, Path.ChangeExtension(amostra, ".pdf"));

        var (codigo, erro) = Rodar("--pdf", pdf, Amostras.Caminho(amostra));

        Assert.True(codigo == 0, $"Código {codigo}: {erro}");
        Assert.True(File.Exists(pdf), "PDF não foi gerado");
        Assert.Equal(1, Paginas(pdf));
    }

    [Fact]
    public void Xml_comum_tambem_gera_pdf()
    {
        using var pasta = new Amostras.PastaTemporaria();
        var pdf = Path.Combine(pasta.Caminho, "outro.pdf");
        var (codigo, erro) = Rodar("--pdf", pdf, Amostras.Caminho("outro-xml.xml"));
        Assert.True(codigo == 0, $"Código {codigo}: {erro}");
        Assert.True(Paginas(pdf) >= 1);
    }

    private static (int codigo, string erro) Rodar(params string[] args)
    {
        var psi = new ProcessStartInfo(Exe) { RedirectStandardError = true, UseShellExecute = false };
        foreach (var a in args) psi.ArgumentList.Add(a);
        using var p = Process.Start(psi)!;
        var erro = p.StandardError.ReadToEndAsync();
        if (!p.WaitForExit(TimeSpan.FromSeconds(60)))
        {
            p.Kill(true);
            return (-1, "passou de 60 s");
        }
        return (p.ExitCode, erro.Result);
    }

    // O PDF do Chromium não usa object streams: cada página é um objeto "/Type /Page" visível.
    private static int Paginas(string pdf) =>
        Regex.Matches(Encoding.Latin1.GetString(File.ReadAllBytes(pdf)), @"/Type\s*/Page(?!s)").Count;
}
