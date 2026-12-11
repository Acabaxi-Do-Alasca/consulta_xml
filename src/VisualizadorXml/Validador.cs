using System.Collections.Concurrent;
using System.IO;
using System.Text.RegularExpressions;
using System.Xml;
using System.Xml.Linq;
using System.Xml.Schema;

namespace VisualizadorXml;

/// <summary>
/// Valida NF-e/NFC-e, CT-e e alguns eventos contra os schemas oficiais da SEFAZ (embutidos em schemas\).
/// Só o documento assinado é validado (NFe, CTe, evento...), que é o que a SEFAZ valida ao receber;
/// o envelope de autorização (nfeProc/cteProc/protocolo) não entra.
/// </summary>
internal static class Validador
{
    private const string NsNFe = "http://www.portalfiscal.inf.br/nfe";
    private const string NsCTe = "http://www.portalfiscal.inf.br/cte";
    private const string NsMDFe = "http://www.portalfiscal.inf.br/mdfe";
    private const string NsNFSe = "http://www.sped.fazenda.gov.br/nfse";
    private const int MaxErros = 100;

    public record Erro(int linha, int coluna, string caminho, string mensagem);

    /// <param name="situacao">valido, invalido, semSchema ou malformado</param>
    public record Resultado(string situacao, string descricao, List<Erro> erros);

    // Nomes dos recursos embutidos, normalizados para "schemas/pasta/arquivo.xsd" em minúsculas.
    private static readonly Dictionary<string, string> Recursos = typeof(Validador).Assembly.GetManifestResourceNames()
        .Where(n => n.StartsWith("schemas/", StringComparison.OrdinalIgnoreCase))
        .ToDictionary(n => n.Replace('\\', '/').ToLowerInvariant(), n => n);

    private static readonly ConcurrentDictionary<string, Lazy<XmlSchemaSet>> Conjuntos = new();

    /// <summary>Compila o schema da NF-e em segundo plano, para a primeira validação não demorar.</summary>
    public static void Preaquecer() => Task.Run(() => { try { Conjunto("nfe", "nfe_v4.00.xsd"); } catch { } });

    public static Resultado Validar(string texto)
    {
        XDocument doc;
        try
        {
            doc = XDocument.Parse(texto, LoadOptions.SetLineInfo);
        }
        catch (XmlException ex)
        {
            return new("malformado", "XML mal formado",
                [new(ex.LineNumber, ex.LinePosition, "", TraduzirSintaxe(ex.Message))]);
        }

        var (alvo, pasta, arquivo, descricao) = Escolher(doc);
        if (alvo == null || pasta == null || arquivo == null) return new("semSchema", descricao, []);

        var brutos = new List<(XObject? obj, ValidationEventArgs e)>();
        if (!ValidarContra(alvo, pasta, arquivo, brutos)) return new("semSchema", descricao, []);

        // Partes que o schema principal deixa livres ("any"), validadas com o schema próprio:
        // o modal do MDF-e (rodo, aereo…) e o detalhe dos eventos do MDF-e (evEncMDFe, evCancMDFe…).
        foreach (var (parte, arqParte) in Complementos(alvo, pasta))
            ValidarContra(parte, pasta, arqParte, brutos);

        var erros = brutos.Select(b =>
        {
            var info = b.obj as IXmlLineInfo;
            var temLinha = info?.HasLineInfo() == true;
            return new Erro(temLinha ? info!.LineNumber : b.e.Exception.LineNumber,
                            temLinha ? info!.LinePosition : b.e.Exception.LinePosition,
                            Caminho(b.obj), Traduzir(b.e.Message, TipoDe(b.obj)));
        }).ToList();
        return erros.Count == 0
            ? new("valido", descricao, erros)
            : new("invalido", descricao, erros);
    }

    private static bool ValidarContra(XElement alvo, string pasta, string arquivo, List<(XObject? obj, ValidationEventArgs e)> brutos)
    {
        var conjunto = Conjunto(pasta, arquivo);
        if (conjunto.GlobalElements[new XmlQualifiedName(alvo.Name.LocalName, alvo.Name.NamespaceName)] is not XmlSchemaObject declaracao) return false;
        lock (conjunto)
        {
            // addSchemaInfo: depois da validação cada nó sabe seu tipo no schema (tamanho, valores permitidos).
            alvo.Validate(declaracao, conjunto, (origem, e) =>
            {
                if (e.Severity == XmlSeverityType.Error && brutos.Count < MaxErros) brutos.Add((origem as XObject, e));
            }, addSchemaInfo: true);
        }
        return true;
    }

    private static IEnumerable<(XElement parte, string arquivo)> Complementos(XElement alvo, string pasta)
    {
        if (pasta != "mdfe") yield break;
        var modal = alvo.Descendants(XName.Get("infModal", NsMDFe)).FirstOrDefault()?.Elements().FirstOrDefault();
        var arqModal = modal?.Name.LocalName switch
        {
            "rodo" => "mdfeModalRodoviario_v3.00.xsd", "aereo" => "mdfeModalAereo_v3.00.xsd",
            "aquav" => "mdfeModalAquaviario_v3.00.xsd", "ferrov" => "mdfeModalFerroviario_v3.00.xsd", _ => null,
        };
        if (modal != null && arqModal != null) yield return (modal, arqModal);

        var det = alvo.Descendants(XName.Get("detEvento", NsMDFe)).FirstOrDefault()?.Elements().FirstOrDefault();
        if (det != null && Recursos.ContainsKey($"schemas/mdfe/{det.Name.LocalName}_v3.00.xsd".ToLowerInvariant()))
            yield return (det, $"{det.Name.LocalName}_v3.00.xsd");
    }

    private static (XElement? alvo, string? pasta, string? arquivo, string descricao) Escolher(XDocument doc)
    {
        // NFS-e nacional: v1.00, v1.01 (NT 004/007) e v1.02 (NT 009) convivem; cada XML vai para o schema da sua versão.
        var nfse = doc.Root?.Name == XName.Get("NFSe", NsNFSe) ? doc.Root : doc.Descendants(XName.Get("NFSe", NsNFSe)).FirstOrDefault();
        var eventoNfse = nfse == null ? doc.Descendants(XName.Get("evento", NsNFSe)).FirstOrDefault() : null;
        if ((nfse ?? eventoNfse) is { } raizNfse)
        {
            var versao = raizNfse.Attribute("versao")?.Value;
            var nome = nfse != null ? "NFSe" : "evento";
            var rotulo = nfse != null ? "NFS-e" : "Evento da NFS-e";
            return versao is "1.00" or "1.01" or "1.02"
                ? (raizNfse, $"nfse/{versao}", $"{nome}_v{versao}.xsd", $"{rotulo} {versao} (padrão nacional)")
                : (null, null, null, $"{rotulo} versão {versao}: o app tem os schemas das versões 1.00, 1.01 e 1.02");
        }

        var mdfe = doc.Descendants(XName.Get("MDFe", NsMDFe)).FirstOrDefault();
        if (mdfe != null)
        {
            var versao = mdfe.Element(XName.Get("infMDFe", NsMDFe))?.Attribute("versao")?.Value;
            return versao == "3.00"
                ? (mdfe, "mdfe", "mdfe_v3.00.xsd", "MDF-e 3.00 (NT 2025.001)")
                : (null, null, null, $"MDF-e versão {versao}: o app só tem o schema da versão 3.00");
        }
        var eventoMDFe = doc.Descendants(XName.Get("eventoMDFe", NsMDFe)).FirstOrDefault();
        if (eventoMDFe != null)
            return (eventoMDFe, "mdfe", "eventoMDFe_v3.00.xsd", "Evento do MDF-e 3.00");

        var nfe = doc.Descendants(XName.Get("NFe", NsNFe)).FirstOrDefault();
        if (nfe != null)
        {
            var versao = nfe.Element(XName.Get("infNFe", NsNFe))?.Attribute("versao")?.Value;
            var modelo = nfe.Descendants(XName.Get("mod", NsNFe)).FirstOrDefault()?.Value == "65" ? "NFC-e" : "NF-e";
            return versao == "4.00"
                ? (nfe, "nfe", "nfe_v4.00.xsd", $"{modelo} 4.00 (PL_010i)")
                : (null, null, null, $"{modelo} versão {versao}: o app só tem o schema da versão 4.00");
        }

        foreach (var (nome, arquivo, rotulo) in new[] {
                     ("CTe", "cte_v4.00.xsd", "CT-e"), ("CTeOS", "cteOS_v4.00.xsd", "CT-e OS"),
                     ("CTeSimp", "cteSimp_v4.00.xsd", "CT-e Simplificado"), ("GTVe", "GTVe_v4.00.xsd", "GTV-e") })
        {
            var cte = doc.Descendants(XName.Get(nome, NsCTe)).FirstOrDefault();
            if (cte == null) continue;
            var versao = cte.Elements().FirstOrDefault()?.Attribute("versao")?.Value;
            return versao == "4.00"
                ? (cte, "cte", arquivo, $"{rotulo} 4.00")
                : (null, null, null, $"{rotulo} versão {versao}: o app só tem o schema da versão 4.00");
        }

        var eventoNFe = doc.Descendants(XName.Get("evento", NsNFe)).FirstOrDefault();
        if (eventoNFe != null)
        {
            var tipo = eventoNFe.Descendants(XName.Get("tpEvento", NsNFe)).FirstOrDefault()?.Value;
            return tipo switch
            {
                "110111" => (eventoNFe, "nfe-canc", "eventoCancNFe_v1.00.xsd", "Evento de cancelamento da NF-e"),
                "110110" => (eventoNFe, "nfe-cce", "CCe_v1.00.xsd", "Carta de correção da NF-e"),
                _ => (null, null, null, $"Evento {tipo} da NF-e: o app não tem o schema deste evento"),
            };
        }

        var eventoCTe = doc.Descendants(XName.Get("eventoCTe", NsCTe)).FirstOrDefault();
        if (eventoCTe != null)
            return (eventoCTe, "cte", "eventoCTe_v4.00.xsd", "Evento do CT-e (envelope; o detalhe do evento não é conferido)");

        return (null, null, null, "Não é um documento fiscal com schema conhecido");
    }

    // ---------------- schemas embutidos ----------------

    private static XmlSchemaSet Conjunto(string pasta, string arquivo) =>
        Conjuntos.GetOrAdd($"{pasta}/{arquivo}", chave => new Lazy<XmlSchemaSet>(() =>
        {
            var resolvedor = new ResolvedorRecursos();
            var conjunto = new XmlSchemaSet { XmlResolver = resolvedor };
            var uri = $"res://schemas/{chave}";
            using var leitor = XmlReader.Create(Abrir(uri), new XmlReaderSettings { XmlResolver = resolvedor, DtdProcessing = DtdProcessing.Ignore }, uri);
            conjunto.Add(null, leitor);
            conjunto.Compile();
            return conjunto;
        })).Value;

    private static Stream Abrir(string uri)
    {
        var chave = uri["res://".Length..].ToLowerInvariant();
        if (!Recursos.TryGetValue(chave, out var nome)) throw new FileNotFoundException("Schema não embutido no app: " + chave);
        return typeof(Validador).Assembly.GetManifestResourceStream(nome)!;
    }

    private sealed class ResolvedorRecursos : XmlResolver
    {
        public override object? GetEntity(Uri absoluteUri, string? role, Type? ofObjectToReturn) => Abrir(absoluteUri.ToString());
        public override Uri ResolveUri(Uri? baseUri, string? relativeUri) =>
            baseUri == null ? new Uri(relativeUri!, UriKind.Absolute) : new Uri(baseUri, relativeUri);
    }

    // ---------------- mensagens ----------------

    /// <summary>Ex.: infNFe/det[2]/prod/xProd</summary>
    private static string Caminho(XObject? obj)
    {
        var el = obj as XElement ?? obj?.Parent;
        var partes = new List<string>();
        for (var e = el; e != null; e = e.Parent)
        {
            var nome = e.Name.LocalName;
            var irmaos = e.Parent?.Elements(e.Name).ToList();
            if (irmaos is { Count: > 1 }) nome += $"[{irmaos.IndexOf(e) + 1}]";
            partes.Insert(0, nome);
            if (nome is "NFe" or "CTe" or "CTeOS" or "CTeSimp" or "GTVe" or "evento" or "eventoCTe") break;
        }
        if (obj is XAttribute a) partes.Add("@" + a.Name.LocalName);
        return string.Join("/", partes);
    }

    private static string Nomes(string lista) =>
        string.Join(", ", Regex.Matches(lista, @"(?:^|,\s*)(?:[^,:]*:)?([\w]+)").Select(m => $"<{m.Groups[1].Value}>").Distinct());

    private static XmlSchemaSimpleType? TipoDe(XObject? obj) => obj switch
    {
        XElement el => el.GetSchemaInfo()?.SchemaElement?.ElementSchemaType as XmlSchemaSimpleType
                       ?? el.GetSchemaInfo()?.SchemaType as XmlSchemaSimpleType,
        XAttribute at => at.GetSchemaInfo()?.SchemaAttribute?.AttributeSchemaType,
        _ => null,
    };

    private static string TraduzirSintaxe(string msg)
    {
        var semPosicao = Regex.Replace(msg, @"\s*Line \d+, position \d+\.?$", "");
        Match m;
        m = Regex.Match(semPosicao, @"The '([^']+)' start tag on line (\d+) position (\d+) does not match the end tag of '([^']+)'");
        if (m.Success) return $"A tag <{m.Groups[1].Value}> (linha {m.Groups[2].Value}, col {m.Groups[3].Value}) foi fechada com </{m.Groups[4].Value}>. Abertura e fechamento precisam ter o mesmo nome, com as mesmas maiúsculas.";
        m = Regex.Match(semPosicao, @"The following elements are not closed: (.+?)\.?$");
        if (m.Success) return $"Tags abertas e nunca fechadas: {m.Groups[1].Value}.";
        if (semPosicao.Contains("Unexpected end of file")) return "O arquivo termina no meio do XML (falta fechar tags).";
        if (semPosicao.Contains("multiple root elements")) return "O XML tem mais de uma tag raiz: tudo precisa estar dentro de uma única tag.";
        if (semPosicao.Contains("Data at the root level is invalid")) return "Há texto fora da tag principal (antes ou depois do XML).";
        m = Regex.Match(semPosicao, @"'(.)', hexadecimal value 0x([0-9A-F]+), is an invalid character");
        if (m.Success) return $"Caractere inválido em XML (código 0x{m.Groups[2].Value}).";
        m = Regex.Match(semPosicao, @"Reference to undeclared entity '([^']+)'");
        if (m.Success) return $"&{m.Groups[1].Value}; não existe em XML. Use &amp; para o caractere &.";
        if (semPosicao.Contains("An error occurred while parsing EntityName")) return "Há um & solto no texto. Em XML ele precisa ser escrito como &amp;.";
        m = Regex.Match(semPosicao, @"'([^']+)' is a duplicate attribute name");
        if (m.Success) return $"O atributo {m.Groups[1].Value} aparece duas vezes na mesma tag.";
        return "O arquivo não é um XML válido: " + semPosicao;
    }

    private static string Traduzir(string msg, XmlSchemaSimpleType? tipo = null)
    {
        Match m;
        // 'http://www.portalfiscal.inf.br/nfe:xProd' -> xProd
        string Local(string s) => s.Contains(':') ? s[(s.LastIndexOf(':') + 1)..] : s;

        m = Regex.Match(msg, @"The element '([^']+)' in namespace '[^']*' has invalid child element '([^']+)' in namespace '[^']*'\. List of possible elements expected: '([^']+)'");
        if (m.Success) return $"Em <{m.Groups[1].Value}>, a tag <{m.Groups[2].Value}> não é permitida nesta posição. Esperado: {Nomes(m.Groups[3].Value)}.";
        m = Regex.Match(msg, @"The element '([^']+)' in namespace '[^']*' has invalid child element '([^']+)' in namespace '[^']*'\.");
        if (m.Success) return $"Em <{m.Groups[1].Value}>, a tag <{m.Groups[2].Value}> não é permitida.";
        m = Regex.Match(msg, @"The element '([^']+)' in namespace '[^']*' has incomplete content\. List of possible elements expected: '([^']+)'");
        if (m.Success)
        {
            var esperadas = Nomes(m.Groups[2].Value);
            return esperadas.Contains(',')
                ? $"Em <{m.Groups[1].Value}>, falta uma tag obrigatória. Esperado a seguir: {esperadas}."
                : $"Em <{m.Groups[1].Value}>, falta a tag {esperadas}.";
        }
        m = Regex.Match(msg, @"The element '([^']+)' in namespace '[^']*' cannot contain text");
        if (m.Success) return $"<{m.Groups[1].Value}> não pode ter texto, só outras tags.";
        m = Regex.Match(msg, @"The required attribute '([^']+)' is missing");
        if (m.Success) return $"Falta o atributo {Local(m.Groups[1].Value)}.";
        m = Regex.Match(msg, @"The '([^']+)' attribute is not declared");
        if (m.Success) return $"O atributo {Local(m.Groups[1].Value)} não existe no leiaute.";
        m = Regex.Match(msg, @"The '([^']+)' element is not declared");
        if (m.Success) return $"A tag <{Local(m.Groups[1].Value)}> não existe no leiaute.";

        m = Regex.Match(msg, @"The '([^']+)' (element|attribute) is invalid - The value '([^']*)' is invalid according to its datatype '[^']*' - (.*)$", RegexOptions.Singleline);
        if (m.Success)
        {
            var nome = Local(m.Groups[1].Value);
            var alvo = m.Groups[2].Value == "element" ? $"<{nome}>" : $"O atributo {nome}";
            var valor = m.Groups[3].Value;
            var motivo = m.Groups[4].Value;
            var restricao = Restricoes(tipo);
            var detalhe = motivo switch
            {
                _ when motivo.Contains("Pattern constraint") => "não está no formato exigido" + (valor.Length == 0 ? " (está vazio)" : valor != valor.Trim() ? " (tem espaço no começo ou no fim)" : ""),
                _ when motivo.Contains("greater than the MaxLength") => "é maior que o permitido",
                _ when motivo.Contains("less than the MinLength") => "é menor que o mínimo",
                _ when motivo.Contains("Length constraint") => "não tem o tamanho exigido",
                _ when motivo.Contains("Enumeration constraint") => "não é um dos valores permitidos",
                _ => "é inválido",
            };
            var exibido = valor.Length > 60 ? valor[..60] + "…" : valor;
            return $"{alvo}: o valor '{exibido}' {detalhe}{restricao}.";
        }
        return msg;
    }

    /// <summary>Descreve as restrições do tipo (tamanho, valores permitidos), quando o .NET informa qual é.</summary>
    private static string Restricoes(XmlSchemaSimpleType? tipo)
    {
        var minimo = (int?)null; var maximo = (int?)null; var exato = (int?)null;
        var valores = new List<string>();
        for (var t = tipo; t != null; t = t.BaseXmlSchemaType as XmlSchemaSimpleType)
        {
            if (t.Content is not XmlSchemaSimpleTypeRestriction r) continue;
            foreach (var f in r.Facets.OfType<XmlSchemaFacet>())
            {
                switch (f)
                {
                    case XmlSchemaMaxLengthFacet when maximo == null: maximo = int.Parse(f.Value!); break;
                    case XmlSchemaMinLengthFacet when minimo == null: minimo = int.Parse(f.Value!); break;
                    case XmlSchemaLengthFacet when exato == null: exato = int.Parse(f.Value!); break;
                    case XmlSchemaEnumerationFacet: valores.Add(f.Value!); break;
                }
            }
            if (valores.Count > 0) break; // enumeração do tipo mais específico
        }
        if (valores.Count > 0)
            return $" (permitidos: {string.Join(", ", valores.Take(30))}{(valores.Count > 30 ? $" e mais {valores.Count - 30}" : "")})";
        if (exato != null) return $" (deve ter {exato} caracteres)";
        if (minimo != null && maximo != null) return $" (de {minimo} a {maximo} caracteres)";
        if (maximo != null) return $" (máximo {maximo} caracteres)";
        return "";
    }
}
