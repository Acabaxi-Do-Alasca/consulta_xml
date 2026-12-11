using System.Collections.Concurrent;
using System.Globalization;
using System.IO;
using System.Xml;
using System.Xml.Linq;

namespace VisualizadorXml;

/// <summary>
/// Lê todos os XMLs de uma pasta (e subpastas) e extrai um resumo de cada um para a tabela da aba "Pasta".
/// </summary>
internal static class Pasta
{
    public const int MaxArquivos = 50_000;
    /// <summary>Quantos XMLs são lidos ao abrir a pasta; o resto fica para "Carregar mais".</summary>
    public const int PrimeiroLote = 100;
    private const long MaxTamanho = 30 * 1024 * 1024;

    public record Evento(string tp, string desc, string? chave, int seq, string? texto, string? cStat);

    public record Linha(
        string arquivo, string rel, string tipo, string sigla, string? mod, string? serie, string? numero, string? chave,
        string? emissao, string? emitDoc, string? emitNome, string? uf, string? destDoc, string? destNome, string? ufDest,
        decimal? valor, string? natOp, string? situacao, string? cStat, string? protocolo, bool homologacao,
        string? operacao, Evento? evento, string? erro);

    public static IEnumerable<string> Arquivos(string pasta, bool subpastas)
    {
        var opcoes = new EnumerationOptions
        {
            RecurseSubdirectories = subpastas, IgnoreInaccessible = true, MatchCasing = MatchCasing.CaseInsensitive,
            AttributesToSkip = FileAttributes.System,
        };
        return Directory.EnumerateFiles(pasta, "*.xml", opcoes);
    }

    /// <summary>Lê em paralelo e entrega em lotes (na thread que chamou o callback).</summary>
    public static void Ler(IReadOnlyList<string> arquivos, string raiz, Action<List<Linha>> lote, CancellationToken cancelar)
    {
        var fila = new BlockingCollection<Linha>();
        var produtor = Task.Run(() =>
        {
            try
            {
                Parallel.ForEach(arquivos, new ParallelOptions { MaxDegreeOfParallelism = Math.Min(4, Environment.ProcessorCount), CancellationToken = cancelar },
                    arq => fila.Add(Resumir(arq, raiz)));
            }
            catch (OperationCanceledException) { }
            finally { fila.CompleteAdding(); }
        });

        var atual = new List<Linha>();
        var ultimo = Environment.TickCount64;
        foreach (var l in fila.GetConsumingEnumerable())
        {
            atual.Add(l);
            if (atual.Count >= 500 || (Environment.TickCount64 - ultimo > 250 && atual.Count > 0))
            {
                lote(atual);
                atual = [];
                ultimo = Environment.TickCount64;
            }
        }
        if (atual.Count > 0) lote(atual);
        produtor.Wait();
    }

    /// <summary>
    /// Só os eventos (cancelamento, CC-e, encerramento…) entre os arquivos ainda não carregados na aba Pasta, para a nota
    /// carregada já mostrar a situação certa. Lê o texto e só interpreta o que parece evento: bem mais rápido que ler tudo.
    /// </summary>
    public static int ProcurarEventos(IReadOnlyList<string> arquivos, string raiz, Action<List<Linha>> lote, CancellationToken cancelar)
    {
        var achados = new List<Linha>();
        var total = 0;
        var ultimo = Environment.TickCount64;
        void Entregar()
        {
            List<Linha> agora;
            lock (achados) { if (achados.Count == 0) return; agora = [.. achados]; achados.Clear(); }
            lote(agora);
        }
        try
        {
            Parallel.ForEach(arquivos, new ParallelOptions { MaxDegreeOfParallelism = Math.Min(4, Environment.ProcessorCount), CancellationToken = cancelar }, arq =>
            {
                try
                {
                    if (new FileInfo(arq).Length > 2 * 1024 * 1024) return;   // evento é pequeno
                    var texto = File.ReadAllText(arq);
                    if (!texto.Contains("infEvento", StringComparison.Ordinal) && !texto.Contains("infPedReg", StringComparison.Ordinal)) return;
                    var l = Resumir(arq, raiz);
                    if (l.evento?.chave == null) return;
                    lock (achados) { achados.Add(l); total++; }
                }
                catch { /* em uso ou ilegível: ignora */ }
                if (Environment.TickCount64 - Interlocked.Read(ref ultimo) > 400) { Interlocked.Exchange(ref ultimo, Environment.TickCount64); Entregar(); }
            });
        }
        catch (OperationCanceledException) { }
        Entregar();
        return total;
    }

    public const int MaxAchadosBusca = 5_000;

    /// <summary>
    /// Arquivos cujo texto (ou nome) tem todos os termos da busca, como na busca da aba Pasta: sem diferenciar
    /// maiúsculas, e termo com pontuação de CNPJ/CPF/chave também casa só pelos dígitos. Pode trazer alguns a mais
    /// (o termo pode estar em outro campo); a página filtra de novo.
    /// </summary>
    public static List<string> Buscar(IReadOnlyList<string> arquivos, string raiz, string texto, int max, CancellationToken cancelar)
    {
        var termos = texto.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries)
            .Select(t => (t, digitos: new string(t.Where(char.IsAsciiDigit).ToArray()),
                          pontuado: t.IndexOfAny(['.', '-', '/']) >= 0))
            .ToList();
        var achados = new System.Collections.Concurrent.ConcurrentBag<(int i, string arq)>();
        try
        {
            Parallel.For(0, arquivos.Count, new ParallelOptions { MaxDegreeOfParallelism = Math.Min(4, Environment.ProcessorCount), CancellationToken = cancelar }, (i, estado) =>
            {
                if (achados.Count >= max) { estado.Stop(); return; }
                var arq = arquivos[i];
                try
                {
                    if (new FileInfo(arq).Length > MaxTamanho) return;
                    var conteudo = File.ReadAllText(arq);
                    var rel = Path.GetRelativePath(raiz, arq);
                    if (termos.All(t => conteudo.Contains(t.t, StringComparison.OrdinalIgnoreCase) || rel.Contains(t.t, StringComparison.OrdinalIgnoreCase)
                                        || (t.pontuado && t.digitos.Length >= 3 && conteudo.Contains(t.digitos, StringComparison.Ordinal))))
                        achados.Add((i, arq));
                }
                catch { /* em uso ou ilegível: ignora */ }
            });
        }
        catch (OperationCanceledException) { }
        return [.. achados.OrderBy(a => a.i).Select(a => a.arq).Take(max)];
    }

    public static Linha Resumir(string arquivo, string raiz)
    {
        var rel = Path.GetRelativePath(raiz, arquivo);
        try
        {
            var info = new FileInfo(arquivo);
            if (info.Length > MaxTamanho) return Outro(arquivo, rel, "Arquivo grande demais");
            XDocument doc;
            using (var leitor = XmlReader.Create(arquivo, new XmlReaderSettings { DtdProcessing = DtdProcessing.Ignore, XmlResolver = null }))
                doc = XDocument.Load(leitor);
            return Extrair(doc.Root!, arquivo, rel);
        }
        catch (XmlException)
        {
            return Outro(arquivo, rel, "XML mal formado");
        }
        catch (Exception ex)
        {
            return Outro(arquivo, rel, ex.Message);
        }
    }

    private static Linha Outro(string arquivo, string rel, string? erro) =>
        new(arquivo, rel, erro == null ? "Outro XML" : "Ilegível", "XML", null, null, null, null, null, null, null, null, null, null, null,
            null, null, null, null, null, false, null, null, erro);

    // ---------------- extração ----------------

    private static XElement? D(XElement? el, string nome) => el?.Descendants().FirstOrDefault(e => e.Name.LocalName == nome);
    private static XElement? F(XElement? el, string nome) => el?.Elements().FirstOrDefault(e => e.Name.LocalName == nome);
    private static string? T(XElement? el) { var v = el?.Value.Trim(); return string.IsNullOrEmpty(v) ? null : v; }
    private static string? Doc(XElement? el) => T(F(el, "CNPJ")) ?? T(F(el, "CPF")) ?? T(F(el, "idEstrangeiro"));

    private static decimal? Valor(XElement? el) =>
        decimal.TryParse(T(el), NumberStyles.Number, CultureInfo.InvariantCulture, out var v) ? v : null;

    private static string? ChaveDoId(XElement? inf) =>
        inf?.Attribute("Id")?.Value is { Length: >= 44 } id ? id[^44..] : null;

    private static Linha Extrair(XElement raiz, string arquivo, string rel)
    {
        // MDF-e e CT-e primeiro: eles também têm <infNFe> (as notas transportadas, em infDoc).
        var infNFSe = D(raiz, "infNFSe");
        if (infNFSe != null) return Servico(infNFSe, arquivo, rel);
        var infAbrasf = raiz.DescendantsAndSelf().Where(e => e.Name.LocalName == "InfNfse" && e.Parent?.Name.LocalName == "Nfse").ToList();
        if (infAbrasf.Count > 0) return ServicoAbrasf(infAbrasf, arquivo, rel);
        // Evento da NFS-e nacional: evento/infEvento/pedRegEvento/infPedReg/e101101…
        var infPedReg = D(raiz, "infPedReg");
        if (infPedReg != null && T(F(infPedReg, "chNFSe")) != null) return EvtNFSe(raiz, infPedReg, arquivo, rel);
        var infMDFe = D(raiz, "infMDFe");
        if (infMDFe != null) return Manifesto(raiz, infMDFe, arquivo, rel);
        var infCte = D(raiz, "infCte");
        if (infCte != null) return Conhecimento(raiz, infCte, arquivo, rel);
        var infNFe = D(raiz, "infNFe");
        if (infNFe != null) return Nota(raiz, infNFe, arquivo, rel);
        var infEvento = D(raiz, "infEvento");
        if (infEvento != null && D(raiz, "tpEvento") != null) return Evt(raiz, infEvento, arquivo, rel);
        return Outro(arquivo, rel, null);
    }

    private static (string? situacao, string? cStat, string? protocolo) Protocolo(XElement raiz, string nomeProt)
    {
        var infProt = D(F(raiz, nomeProt) ?? D(raiz, nomeProt), "infProt");
        if (infProt == null) return ("Sem protocolo", null, null);
        var cStat = T(F(infProt, "cStat"));
        var sit = cStat switch
        {
            "100" or "150" => "Autorizada",
            "101" or "151" or "135" or "155" => "Cancelada",
            "110" or "205" or "301" or "302" or "303" => "Denegada",
            _ => "Rejeitada",
        };
        return (sit, cStat, T(F(infProt, "nProt")));
    }

    private static Linha Nota(XElement raiz, XElement inf, string arquivo, string rel)
    {
        var ide = F(inf, "ide");
        var emit = F(inf, "emit");
        var dest = F(inf, "dest");
        var mod = T(F(ide, "mod"));
        var (sit, cStat, prot) = Protocolo(raiz, "protNFe");
        var tipo = mod == "65" ? "NFC-e" : "NF-e";
        return new(arquivo, rel, tipo, tipo, mod, T(F(ide, "serie")), T(F(ide, "nNF")), ChaveDoId(inf),
            T(F(ide, "dhEmi")) ?? T(F(ide, "dEmi")), Doc(emit), T(F(emit, "xNome")), T(D(F(emit, "enderEmit"), "UF")),
            Doc(dest), T(F(dest, "xNome")), T(D(F(dest, "enderDest"), "UF")), Valor(D(F(inf, "total"), "vNF")), T(F(ide, "natOp")), sit, cStat, prot,
            T(F(ide, "tpAmb")) == "2", T(F(ide, "tpNF")) switch { "0" => "Entrada", "1" => "Saída", _ => null }, null, null);
    }

    private static Linha Conhecimento(XElement raiz, XElement inf, string arquivo, string rel)
    {
        var ide = F(inf, "ide");
        var emit = F(inf, "emit");
        // Destinatário do CT-e; no CT-e OS não há destinatário, usa o tomador.
        var dest = F(inf, "dest") ?? F(inf, "toma");
        var mod = T(F(ide, "mod"));
        var (sit, cStat, prot) = Protocolo(raiz, "protCTe");
        var tipo = mod == "67" ? "CT-e OS" : "CT-e";
        return new(arquivo, rel, tipo, tipo, mod, T(F(ide, "serie")), T(F(ide, "nCT")), ChaveDoId(inf),
            T(F(ide, "dhEmi")), Doc(emit), T(F(emit, "xNome")), T(D(F(emit, "enderEmit"), "UF")),
            Doc(dest), T(F(dest, "xNome")), T(F(ide, "UFFim")), Valor(D(F(inf, "vPrest"), "vTPrest")), T(F(ide, "natOp")), sit, cStat, prot,
            T(F(ide, "tpAmb")) == "2", null, null, null);
    }

    private static Linha Servico(XElement inf, string arquivo, string rel)
    {
        var dps = D(inf, "infDPS");
        var prest = F(dps, "prest");
        var toma = F(dps, "toma");
        var emit = F(inf, "emit");
        var chave = inf.Attribute("Id")?.Value is { } id ? new string(id.Where(char.IsDigit).ToArray()) : null;
        // cStat da NFS-e: 100 gerada, 101 de substituição, 102 decisão judicial, 103 avulsa.
        var cStat = T(F(inf, "cStat"));
        var sit = cStat is "100" or "101" or "102" or "103" ? "Autorizada" : cStat == null ? "Sem protocolo" : "Rejeitada";
        var ufPrest = UfDoIbge(T(F(emit, "enderNac") is { } en ? F(en, "cMun") : null) ?? T(D(prest, "cMun")));
        var ufToma = UfDoIbge(T(D(toma, "cMun")));
        var descServ = T(D(F(dps, "serv"), "xDescServ"));
        if (descServ is { Length: > 80 }) descServ = descServ[..80] + "…";
        return new(arquivo, rel, "NFS-e", "NFS-e", null, T(F(dps, "serie")), T(F(inf, "nNFSe")), chave,
            T(F(inf, "dhProc")) ?? T(F(dps, "dhEmi")), Doc(emit) ?? Doc(prest), T(F(emit, "xNome")) ?? T(F(prest, "xNome")), ufPrest,
            Doc(toma), T(F(toma, "xNome")), ufToma, Valor(D(F(dps, "valores"), "vServ")), descServ,
            sit, cStat, T(F(inf, "nDFSe")), T(F(dps, "tpAmb")) == "2", null, null, null);
    }

    /// <summary>
    /// NFS-e municipal no padrão ABRASF (1.0 e 2.0x). Não tem chave de acesso; o cancelamento vem no próprio
    /// CompNfse (NfseCancelamento). Um arquivo pode ter várias notas (resposta de consulta): a linha mostra a 1ª.
    /// </summary>
    private static Linha ServicoAbrasf(List<XElement> notas, string arquivo, string rel)
    {
        var inf = notas[0];
        var decl = D(inf, "InfDeclaracaoPrestacaoServico") ?? inf;
        var serv = F(decl, "Servico");
        var val = F(serv, "Valores");
        var ps = F(inf, "PrestadorServico");
        var tm = F(decl, "TomadorServico") ?? F(decl, "Tomador") ?? F(inf, "TomadorServico");
        var comp = inf.Ancestors().FirstOrDefault(a => a.Name.LocalName == "CompNfse");
        static string? DocAbrasf(XElement? el) =>
            T(D(el, "Cnpj")) ?? T(D(el, "Cpf"));
        var sit = F(comp, "NfseCancelamento") != null ? "Cancelada" : F(comp, "NfseSubstituicao") != null ? "Substituída" : "Autorizada";
        var ufPrest = T(D(F(ps, "Endereco"), "Uf")) ?? T(D(F(inf, "OrgaoGerador"), "Uf"));
        var desc = T(F(serv, "Discriminacao"));
        if (desc is { Length: > 80 }) desc = desc[..80] + "…";
        if (notas.Count > 1) desc = $"Arquivo com {notas.Count} NFS-e (linha mostra a 1ª)" + (desc != null ? $" · {desc}" : "");
        return new(arquivo, rel, "NFS-e", "NFS-e", null, T(D(F(decl, "Rps") ?? F(inf, "IdentificacaoRps"), "Serie")), T(F(inf, "Numero")), null,
            T(F(inf, "DataEmissao")), DocAbrasf(F(decl, "Prestador")) ?? DocAbrasf(F(ps, "IdentificacaoPrestador")), T(F(ps, "RazaoSocial")), ufPrest,
            DocAbrasf(F(tm, "IdentificacaoTomador")), T(F(tm, "RazaoSocial")), T(D(F(tm, "Endereco"), "Uf")),
            Valor(F(val, "ValorServicos")), desc, sit, null, T(F(inf, "CodigoVerificacao")), false, null, null, null);
    }

    private static Linha EvtNFSe(XElement raiz, XElement ped, string arquivo, string rel)
    {
        var chave = T(F(ped, "chNFSe"));
        var det = ped.Elements().FirstOrDefault(e => System.Text.RegularExpressions.Regex.IsMatch(e.Name.LocalName, @"^e\d{6}$"));
        var tp = det?.Name.LocalName[1..] ?? "";
        var desc = T(F(det, "xDesc")) ?? tp;
        var texto = T(F(det, "xMotivo"));
        // O XML do evento já processado (evento/infEvento com dhProc/nDFSe) é o registro feito pelo Sistema Nacional.
        var infEv = D(raiz, "infEvento");
        var nDFSe = T(F(infEv, "nDFSe"));
        var registrado = T(F(infEv, "dhProc")) != null || nDFSe != null;
        var seq = int.TryParse(T(F(infEv, "nSeqEvento")) ?? T(F(ped, "nPedRegEvento")), out var s) ? s : 1;
        var cStat = registrado ? "135" : null;   // equivalente a "evento registrado" para o restante do app
        return new(arquivo, rel, "Evento NFS-e", "Evento", null, null, null, chave,
            T(F(ped, "dhEvento")), T(F(ped, "CNPJAutor")) ?? T(F(ped, "CPFAutor")), null, null, null, null, null, null, desc,
            registrado ? "Registrado" : "Sem retorno", cStat, nDFSe, T(F(ped, "tpAmb")) == "2", null,
            new Evento(tp, desc, chave, seq, texto, cStat), null);
    }

    private static readonly Dictionary<string, string> UfIbge = new()
    {
        ["11"] = "RO", ["12"] = "AC", ["13"] = "AM", ["14"] = "RR", ["15"] = "PA", ["16"] = "AP", ["17"] = "TO",
        ["21"] = "MA", ["22"] = "PI", ["23"] = "CE", ["24"] = "RN", ["25"] = "PB", ["26"] = "PE", ["27"] = "AL", ["28"] = "SE", ["29"] = "BA",
        ["31"] = "MG", ["32"] = "ES", ["33"] = "RJ", ["35"] = "SP", ["41"] = "PR", ["42"] = "SC", ["43"] = "RS",
        ["50"] = "MS", ["51"] = "MT", ["52"] = "GO", ["53"] = "DF",
    };
    private static string? UfDoIbge(string? cMun) => cMun is { Length: >= 2 } && UfIbge.TryGetValue(cMun[..2], out var uf) ? uf : null;

    private static Linha Manifesto(XElement raiz, XElement inf, string arquivo, string rel)
    {
        var ide = F(inf, "ide");
        var emit = F(inf, "emit");
        var (sit, cStat, prot) = Protocolo(raiz, "protMDFe");
        // Na coluna "destinatário": os municípios de descarregamento.
        var descargas = F(inf, "infDoc")?.Elements().Where(e => e.Name.LocalName == "infMunDescarga")
            .Select(e => T(F(e, "xMunDescarga"))).Where(m => m != null).Distinct().ToList() ?? [];
        var destino = descargas.Count == 0 ? null : "Descarga: " + string.Join(", ", descargas.Take(3)) + (descargas.Count > 3 ? $" e mais {descargas.Count - 3}" : "");
        var placa = T(D(F(inf, "infModal"), "placa"));
        return new(arquivo, rel, "MDF-e", "MDF-e", T(F(ide, "mod")), T(F(ide, "serie")), T(F(ide, "nMDF")), ChaveDoId(inf),
            T(F(ide, "dhEmi")), Doc(emit), T(F(emit, "xNome")), T(F(ide, "UFIni")),
            null, destino, T(F(ide, "UFFim")), Valor(F(F(inf, "tot"), "vCarga")), placa != null ? $"Placa {placa}" : null, sit, cStat, prot,
            T(F(ide, "tpAmb")) == "2", null, null, null);
    }

    private static Linha Evt(XElement raiz, XElement inf, string arquivo, string rel)
    {
        var tp = T(F(inf, "tpEvento")) ?? "";
        var det = F(inf, "detEvento");
        var chave = T(F(inf, "chNFe")) ?? T(F(inf, "chCTe")) ?? T(F(inf, "chMDFe"));
        var desc = T(D(det, "descEvento")) ?? tp;
        var texto = T(D(det, "xCorrecao")) ?? T(D(det, "xJust"));
        // Retorno da SEFAZ (retEvento/retEventoCTe): 135/136/155 = evento registrado.
        var ret = raiz.Descendants().FirstOrDefault(e => e.Name.LocalName is "retEvento" or "retEventoCTe" or "retEventoMDFe");
        var cStat = T(D(ret, "cStat"));
        var nProt = T(D(ret, "nProt"));
        var origem = T(F(inf, "chCTe")) != null ? "CT-e" : T(F(inf, "chMDFe")) != null ? "MDF-e" : "NF-e";
        if (origem == "MDF-e" && tp == "110112" && desc == tp) desc = "Encerramento";
        var sit = cStat switch
        {
            null => "Sem retorno",
            "135" or "136" or "155" => "Registrado",
            _ => "Rejeitado",
        };
        var seq = int.TryParse(T(F(inf, "nSeqEvento")), out var s) ? s : 1;
        return new(arquivo, rel, "Evento " + origem, "Evento", null, null, null, chave,
            T(F(inf, "dhEvento")), T(F(inf, "CNPJ")) ?? T(F(inf, "CPF")), null, null, null, null, null, null, desc, sit, cStat, nProt,
            T(F(inf, "tpAmb")) == "2", null, new Evento(tp, desc, chave, seq, texto, cStat), null);
    }
}
