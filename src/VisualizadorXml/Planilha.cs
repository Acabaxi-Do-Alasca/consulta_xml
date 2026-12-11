using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Text;
using System.Text.Json;
using System.Xml;

namespace VisualizadorXml;

/// <summary>
/// Grava uma planilha .xlsx simples (uma ou mais abas, cabeçalho congelado e com filtro), sem depender de biblioteca.
/// </summary>
internal static class Planilha
{
    /// <param name="tipo">texto, numero, decimal (até 4 casas), moeda ou data (texto ISO 8601)</param>
    public record Coluna(string titulo, string tipo, double largura);

    private const string NsMain = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
    private const string NsRel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
    private const string NsPkg = "http://schemas.openxmlformats.org/package/2006/relationships";

    /// <summary>Uma aba da planilha. Valores: string, double/decimal/int, DateTime, DateTimeOffset, JsonElement ou null.</summary>
    public record Aba(string nome, IReadOnlyList<Coluna> colunas, IEnumerable<object?[]> linhas);

    public static void Gravar(string destino, string nomeAba, IReadOnlyList<Coluna> colunas, IEnumerable<JsonElement[]> linhas) =>
        Gravar(destino, [new Aba(nomeAba, colunas, linhas.Select(l => l.Select(v => (object?)v).ToArray()))]);

    public static void Gravar(string destino, IReadOnlyList<Aba> abas)
    {
        var temp = destino + ".tmp";
        using (var arquivo = File.Create(temp))
        using (var zip = new ZipArchive(arquivo, ZipArchiveMode.Create))
        {
            Parte(zip, "[Content_Types].xml", w =>
            {
                w.WriteStartElement("Types", "http://schemas.openxmlformats.org/package/2006/content-types");
                Padrao(w, "rels", "application/vnd.openxmlformats-package.relationships+xml");
                Padrao(w, "xml", "application/xml");
                Sobrepor(w, "/xl/workbook.xml", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml");
                for (var i = 1; i <= abas.Count; i++)
                    Sobrepor(w, $"/xl/worksheets/sheet{i}.xml", "application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml");
                Sobrepor(w, "/xl/styles.xml", "application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml");
                w.WriteEndElement();
            });
            Parte(zip, "_rels/.rels", w =>
            {
                w.WriteStartElement("Relationships", NsPkg);
                Relacao(w, "rId1", NsRel + "/officeDocument", "xl/workbook.xml");
                w.WriteEndElement();
            });
            Parte(zip, "xl/_rels/workbook.xml.rels", w =>
            {
                w.WriteStartElement("Relationships", NsPkg);
                for (var i = 1; i <= abas.Count; i++) Relacao(w, $"rId{i}", NsRel + "/worksheet", $"worksheets/sheet{i}.xml");
                Relacao(w, $"rId{abas.Count + 1}", NsRel + "/styles", "styles.xml");
                w.WriteEndElement();
            });

            var totais = new int[abas.Count];
            for (var a = 0; a < abas.Count; a++)
            {
                var aba = abas[a];
                var colunas = aba.colunas;
                var ultimaColuna = Letra(colunas.Count - 1);
                var indice = a;
                Parte(zip, $"xl/worksheets/sheet{a + 1}.xml", w =>
                {
                    var total = 1;
                    w.WriteStartElement("worksheet", NsMain);
                    w.WriteStartElement("sheetViews"); w.WriteStartElement("sheetView"); w.WriteAttributeString("workbookViewId", "0");
                    if (indice == 0) w.WriteAttributeString("tabSelected", "1");
                    w.WriteStartElement("pane");
                    w.WriteAttributeString("ySplit", "1"); w.WriteAttributeString("topLeftCell", "A2");
                    w.WriteAttributeString("activePane", "bottomLeft"); w.WriteAttributeString("state", "frozen");
                    w.WriteEndElement(); w.WriteEndElement(); w.WriteEndElement();

                    w.WriteStartElement("cols");
                    for (var i = 0; i < colunas.Count; i++)
                    {
                        w.WriteStartElement("col");
                        w.WriteAttributeString("min", (i + 1).ToString()); w.WriteAttributeString("max", (i + 1).ToString());
                        w.WriteAttributeString("width", colunas[i].largura.ToString(CultureInfo.InvariantCulture));
                        w.WriteAttributeString("customWidth", "1");
                        w.WriteEndElement();
                    }
                    w.WriteEndElement();

                    w.WriteStartElement("sheetData");
                    Linha(w, 1, [], colunas, cabecalho: true);
                    foreach (var l in aba.linhas)
                    {
                        total++;
                        Linha(w, total, l, colunas, cabecalho: false);
                    }
                    w.WriteEndElement();

                    w.WriteStartElement("autoFilter"); w.WriteAttributeString("ref", $"A1:{ultimaColuna}{total}"); w.WriteEndElement();
                    w.WriteEndElement();
                    totais[indice] = total;
                });
            }

            Parte(zip, "xl/workbook.xml", w =>
            {
                w.WriteStartElement("workbook", NsMain);
                w.WriteAttributeString("xmlns", "r", null, NsRel);
                w.WriteStartElement("sheets");
                for (var a = 0; a < abas.Count; a++)
                {
                    w.WriteStartElement("sheet");
                    w.WriteAttributeString("name", abas[a].nome); w.WriteAttributeString("sheetId", (a + 1).ToString());
                    w.WriteAttributeString("id", NsRel, $"rId{a + 1}");
                    w.WriteEndElement();
                }
                w.WriteEndElement();
                w.WriteStartElement("definedNames");
                for (var a = 0; a < abas.Count; a++)
                {
                    w.WriteStartElement("definedName");
                    w.WriteAttributeString("name", "_xlnm._FilterDatabase"); w.WriteAttributeString("localSheetId", a.ToString());
                    w.WriteAttributeString("hidden", "1");
                    w.WriteString($"'{abas[a].nome}'!$A$1:${Letra(abas[a].colunas.Count - 1)}${totais[a]}");
                    w.WriteEndElement();
                }
                w.WriteEndElement();
                w.WriteEndElement();
            });

            Parte(zip, "xl/styles.xml", Estilos);
        }
        File.Move(temp, destino, overwrite: true);
    }

    // Estilos: 0 padrão, 1 cabeçalho, 2 data/hora, 3 moeda, 4 número inteiro, 5 decimal (até 4 casas)
    private static void Estilos(XmlWriter w)
    {
        w.WriteStartElement("styleSheet", NsMain);
        w.WriteStartElement("numFmts"); w.WriteAttributeString("count", "3");
        Formato(w, 164, "dd/mm/yyyy hh:mm"); Formato(w, 165, "#,##0.00"); Formato(w, 166, "#,##0.00##");
        w.WriteEndElement();
        w.WriteStartElement("fonts"); w.WriteAttributeString("count", "2");
        Fonte(w, false); Fonte(w, true);
        w.WriteEndElement();
        w.WriteStartElement("fills"); w.WriteAttributeString("count", "3");
        Preenchimento(w, "none", null); Preenchimento(w, "gray125", null); Preenchimento(w, "solid", "FFE8EDF3");
        w.WriteEndElement();
        w.WriteStartElement("borders"); w.WriteAttributeString("count", "1");
        w.WriteStartElement("border"); foreach (var b in new[] { "left", "right", "top", "bottom", "diagonal" }) { w.WriteStartElement(b); w.WriteEndElement(); }
        w.WriteEndElement(); w.WriteEndElement();
        w.WriteStartElement("cellStyleXfs"); w.WriteAttributeString("count", "1"); Xf(w, 0, 0, 0, false); w.WriteEndElement();
        w.WriteStartElement("cellXfs"); w.WriteAttributeString("count", "6");
        Xf(w, 0, 0, 0, true); Xf(w, 0, 1, 2, true); Xf(w, 164, 0, 0, true); Xf(w, 165, 0, 0, true); Xf(w, 1, 0, 0, true); Xf(w, 166, 0, 0, true);
        w.WriteEndElement();
        w.WriteStartElement("cellStyles"); w.WriteAttributeString("count", "1");
        w.WriteStartElement("cellStyle"); w.WriteAttributeString("name", "Normal"); w.WriteAttributeString("xfId", "0");
        w.WriteAttributeString("builtinId", "0"); w.WriteEndElement();
        w.WriteEndElement();
        w.WriteEndElement();
    }

    private static void Formato(XmlWriter w, int id, string codigo)
    {
        w.WriteStartElement("numFmt"); w.WriteAttributeString("numFmtId", id.ToString()); w.WriteAttributeString("formatCode", codigo); w.WriteEndElement();
    }

    private static void Fonte(XmlWriter w, bool negrito)
    {
        w.WriteStartElement("font");
        if (negrito) { w.WriteStartElement("b"); w.WriteEndElement(); }
        w.WriteStartElement("sz"); w.WriteAttributeString("val", "11"); w.WriteEndElement();
        w.WriteStartElement("name"); w.WriteAttributeString("val", "Calibri"); w.WriteEndElement();
        w.WriteEndElement();
    }

    private static void Preenchimento(XmlWriter w, string padrao, string? cor)
    {
        w.WriteStartElement("fill"); w.WriteStartElement("patternFill"); w.WriteAttributeString("patternType", padrao);
        if (cor != null) { w.WriteStartElement("fgColor"); w.WriteAttributeString("rgb", cor); w.WriteEndElement(); }
        w.WriteEndElement(); w.WriteEndElement();
    }

    private static void Xf(XmlWriter w, int numFmt, int fonte, int preenchimento, bool celula)
    {
        w.WriteStartElement("xf");
        w.WriteAttributeString("numFmtId", numFmt.ToString()); w.WriteAttributeString("fontId", fonte.ToString());
        w.WriteAttributeString("fillId", preenchimento.ToString()); w.WriteAttributeString("borderId", "0");
        if (celula)
        {
            w.WriteAttributeString("xfId", "0");
            if (numFmt != 0) w.WriteAttributeString("applyNumberFormat", "1");
            if (fonte != 0) w.WriteAttributeString("applyFont", "1");
            if (preenchimento != 0) w.WriteAttributeString("applyFill", "1");
        }
        w.WriteEndElement();
    }

    private static void Linha(XmlWriter w, int n, object?[] valores, IReadOnlyList<Coluna> colunas, bool cabecalho)
    {
        w.WriteStartElement("row"); w.WriteAttributeString("r", n.ToString());
        for (var i = 0; i < colunas.Count; i++)
        {
            var refCel = Letra(i) + n;
            if (cabecalho) { Texto(w, refCel, colunas[i].titulo, 1); continue; }
            var v = i < valores.Length ? valores[i] : null;
            if (v is JsonElement je) v = je.ValueKind switch
            {
                JsonValueKind.Null or JsonValueKind.Undefined => null,
                JsonValueKind.Number => je.GetDouble(),
                JsonValueKind.String => je.GetString(),
                _ => je.ToString(),
            };
            if (v == null) continue;
            var tipo = colunas[i].tipo;
            double? numero = v switch { double d => d, decimal m => (double)m, int k => k, long k => k, _ => null };
            if ((tipo is "numero" or "moeda") && numero is { } x)
                Numero(w, refCel, x, tipo == "moeda" ? 3 : tipo == "decimal" ? 5 : 4);
            else if (tipo == "decimal" && numero is { } y)
                Numero(w, refCel, y, 5);
            else if (tipo == "data" && v is string s && DateTimeOffset.TryParse(s, CultureInfo.InvariantCulture, DateTimeStyles.None, out var dto))
                Numero(w, refCel, dto.DateTime.ToOADate(), 2);   // hora local do documento, como aparece no DANFE
            else
                Texto(w, refCel, Convert.ToString(v, CultureInfo.InvariantCulture) ?? "", 0);
        }
        w.WriteEndElement();
    }

    private static void Texto(XmlWriter w, string refCel, string texto, int estilo)
    {
        w.WriteStartElement("c"); w.WriteAttributeString("r", refCel); w.WriteAttributeString("t", "inlineStr");
        if (estilo != 0) w.WriteAttributeString("s", estilo.ToString());
        w.WriteStartElement("is"); w.WriteStartElement("t");
        w.WriteAttributeString("xml", "space", null, "preserve");
        w.WriteString(Limpar(texto));
        w.WriteEndElement(); w.WriteEndElement(); w.WriteEndElement();
    }

    private static void Numero(XmlWriter w, string refCel, double valor, int estilo)
    {
        w.WriteStartElement("c"); w.WriteAttributeString("r", refCel); w.WriteAttributeString("s", estilo.ToString());
        w.WriteElementString("v", NsMain, valor.ToString("R", CultureInfo.InvariantCulture));
        w.WriteEndElement();
    }

    // Excel limita a célula a 32.767 caracteres; caracteres de controle não são válidos em XML.
    private static string Limpar(string s)
    {
        var sb = new StringBuilder(Math.Min(s.Length, 32767));
        foreach (var c in s)
        {
            if (sb.Length >= 32767) break;
            if (c == '\t' || c == '\n' || c == '\r' || c >= ' ' && !char.IsSurrogate(c) && c != '￾' && c != '￿') sb.Append(c);
            else if (char.IsSurrogate(c)) sb.Append(c);
        }
        return sb.ToString();
    }

    private static string Letra(int i)
    {
        var s = "";
        for (i++; i > 0; i = (i - 1) / 26) s = (char)('A' + (i - 1) % 26) + s;
        return s;
    }

    private static void Parte(ZipArchive zip, string nome, Action<XmlWriter> escrever)
    {
        using var fluxo = zip.CreateEntry(nome, CompressionLevel.Optimal).Open();
        using var w = XmlWriter.Create(fluxo, new XmlWriterSettings { Encoding = new UTF8Encoding(false) });
        w.WriteStartDocument(true);
        escrever(w);
        w.WriteEndDocument();
    }

    private static void Padrao(XmlWriter w, string ext, string tipo)
    {
        w.WriteStartElement("Default"); w.WriteAttributeString("Extension", ext); w.WriteAttributeString("ContentType", tipo); w.WriteEndElement();
    }

    private static void Sobrepor(XmlWriter w, string parte, string tipo)
    {
        w.WriteStartElement("Override"); w.WriteAttributeString("PartName", parte); w.WriteAttributeString("ContentType", tipo); w.WriteEndElement();
    }

    private static void Relacao(XmlWriter w, string id, string tipo, string alvo)
    {
        w.WriteStartElement("Relationship"); w.WriteAttributeString("Id", id); w.WriteAttributeString("Type", tipo);
        w.WriteAttributeString("Target", alvo); w.WriteEndElement();
    }
}
