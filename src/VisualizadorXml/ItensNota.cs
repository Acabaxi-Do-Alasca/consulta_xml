using System.Globalization;
using System.IO;
using System.Xml;
using System.Xml.Linq;

namespace VisualizadorXml;

/// <summary>
/// Aba "Itens" do Excel da aba Pasta: uma linha por item (det) de cada NF-e/NFC-e, com os dados da nota e os tributos do item.
/// </summary>
internal static class ItensNota
{
    private const long MaxTamanho = 30 * 1024 * 1024;

    public static readonly Planilha.Coluna[] Colunas =
    [
        new("Modelo", "texto", 8), new("Série", "numero", 7), new("Número", "numero", 11), new("Emissão", "data", 17),
        new("CNPJ/CPF emitente", "texto", 20), new("Emitente", "texto", 32), new("CNPJ/CPF destinatário", "texto", 20),
        new("Destinatário", "texto", 32), new("Situação", "texto", 13),
        new("Item", "numero", 6), new("Código", "texto", 14), new("Descrição", "texto", 44), new("NCM", "texto", 10),
        new("CEST", "texto", 9), new("CFOP", "texto", 7), new("Unidade", "texto", 8), new("Quantidade", "decimal", 12),
        new("Valor unitário", "decimal", 14), new("Valor total", "moeda", 14), new("Desconto", "moeda", 11),
        new("Frete", "moeda", 11), new("Outras despesas", "moeda", 11),
        new("Origem", "texto", 7), new("CST/CSOSN ICMS", "texto", 9), new("BC ICMS", "moeda", 12), new("Alíq. ICMS %", "decimal", 9),
        new("ICMS", "moeda", 12), new("BC ICMS ST", "moeda", 12), new("ICMS ST", "moeda", 11), new("FCP", "moeda", 10),
        new("CST IPI", "texto", 7), new("Alíq. IPI %", "decimal", 9), new("IPI", "moeda", 11),
        new("CST PIS", "texto", 7), new("PIS", "moeda", 11), new("CST COFINS", "texto", 8), new("COFINS", "moeda", 11),
        new("CST IBS/CBS", "texto", 8), new("cClassTrib", "texto", 10), new("BC IBS/CBS", "moeda", 12),
        new("IBS UF", "moeda", 11), new("IBS Mun", "moeda", 11), new("CBS", "moeda", 11), new("IS", "moeda", 11),
        new("Tributos aprox. (Lei 12.741)", "moeda", 14), new("Chave de acesso", "texto", 48), new("Arquivo", "texto", 50),
    ];

    /// <summary>Linhas dos itens de uma NF-e/NFC-e (vazio se o arquivo não for uma).</summary>
    public static IEnumerable<object?[]> Ler(string arquivo, string? situacao)
    {
        XElement raiz;
        try
        {
            if (new FileInfo(arquivo).Length > MaxTamanho) yield break;
            using var leitor = XmlReader.Create(arquivo, new XmlReaderSettings { DtdProcessing = DtdProcessing.Ignore, XmlResolver = null });
            raiz = XDocument.Load(leitor).Root!;
        }
        catch { yield break; }

        var inf = D(raiz, "infNFe");
        if (inf == null) yield break;
        var ide = F(inf, "ide");
        var emit = F(inf, "emit");
        var dest = F(inf, "dest");
        var chave = (inf.Attribute("Id")?.Value ?? "").Replace("NFe", "");
        object?[] nota =
        [
            T(F(ide, "mod")), N(F(ide, "serie")), N(F(ide, "nNF")), T(F(ide, "dhEmi")) ?? T(F(ide, "dEmi")),
            Doc(T(F(emit, "CNPJ")) ?? T(F(emit, "CPF"))), T(F(emit, "xNome")),
            Doc(T(F(dest, "CNPJ")) ?? T(F(dest, "CPF")) ?? T(F(dest, "idEstrangeiro"))), T(F(dest, "xNome")), situacao,
        ];

        foreach (var det in inf.Elements().Where(e => e.Name.LocalName == "det"))
        {
            var prod = F(det, "prod");
            var imp = F(det, "imposto");
            var icms = F(F(imp, "ICMS"), null);          // ICMS00, ICMS20, ICMSSN102…
            var ipi = F(F(imp, "IPI"), "IPITrib") ?? F(F(imp, "IPI"), "IPINT");
            var pis = F(F(imp, "PIS"), null);
            var cofins = F(F(imp, "COFINS"), null);
            var ibscbs = F(imp, "IBSCBS");
            var g = F(ibscbs, "gIBSCBS");
            var isel = F(imp, "IS");
            object?[] item =
            [
                N(det.Attribute("nItem")?.Value), T(F(prod, "cProd")), T(F(prod, "xProd")), T(F(prod, "NCM")), T(F(prod, "CEST")),
                T(F(prod, "CFOP")), T(F(prod, "uCom")), N(F(prod, "qCom")), N(F(prod, "vUnCom")), N(F(prod, "vProd")),
                N(F(prod, "vDesc")), N(F(prod, "vFrete")), N(F(prod, "vOutro")),
                T(F(icms, "orig")), T(F(icms, "CST")) ?? T(F(icms, "CSOSN")), N(F(icms, "vBC")), N(F(icms, "pICMS")),
                N(F(icms, "vICMS")), N(F(icms, "vBCST")), N(F(icms, "vICMSST")), N(F(icms, "vFCP")),
                T(F(ipi, "CST")), N(F(ipi, "pIPI")), N(F(ipi, "vIPI")),
                T(F(pis, "CST")), N(F(pis, "vPIS")), T(F(cofins, "CST")), N(F(cofins, "vCOFINS")),
                T(F(ibscbs, "CST")), T(F(ibscbs, "cClassTrib")), N(F(g, "vBC")),
                N(F(F(g, "gIBSUF"), "vIBSUF")), N(F(F(g, "gIBSMun"), "vIBSMun")), N(F(F(g, "gCBS"), "vCBS")), N(F(isel, "vIS")),
                N(F(imp, "vTotTrib")), chave.Length == 44 ? chave : null, arquivo,
            ];
            yield return [.. nota, .. item];
        }
    }

    private static XElement? D(XElement? el, string nome) => el?.DescendantsAndSelf().FirstOrDefault(e => e.Name.LocalName == nome);
    /// <summary>Filho com esse nome; com nome null, o primeiro filho (grupo de nome variável, como ICMS00/ICMSSN102).</summary>
    private static XElement? F(XElement? el, string? nome) =>
        el?.Elements().FirstOrDefault(e => nome == null || e.Name.LocalName == nome);
    private static string? T(XElement? el) => string.IsNullOrWhiteSpace(el?.Value) ? null : el.Value.Trim();
    private static double? N(XElement? el) => N(T(el));
    private static double? N(string? s) => double.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out var v) ? v : null;

    private static string? Doc(string? d) => d?.Length switch
    {
        14 => $"{d[..2]}.{d[2..5]}.{d[5..8]}/{d[8..12]}-{d[12..]}",
        11 => $"{d[..3]}.{d[3..6]}.{d[6..9]}-{d[9..]}",
        _ => d,
    };
}
