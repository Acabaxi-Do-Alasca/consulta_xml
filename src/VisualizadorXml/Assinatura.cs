using System.IO;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Security.Cryptography.Xml;
using System.Text;
using System.Text.RegularExpressions;
using System.Xml;

namespace VisualizadorXml;

/// <summary>
/// Confere a assinatura digital (XMLDSig) de NF-e, CT-e e eventos com o certificado que vem no próprio XML.
/// Não consulta a SEFAZ nem a cadeia ICP-Brasil: diz se o conteúdo é o mesmo que foi assinado e quem assinou.
/// </summary>
internal static class Assinatura
{
    private const string NsDsig = "http://www.w3.org/2000/09/xmldsig#";

    public record Certificado(string titular, string? documento, string emissor, string validoDe, string validoAte,
                              bool vencidoHoje, bool? validoNaEmissao);

    /// <param name="situacao">valida, alterada (conteúdo mudou depois de assinado), invalida, ausente ou ilegivel</param>
    public record Resultado(string situacao, string mensagem, Certificado? certificado, bool? confereProtocolo, string? dataEmissao);

    public static Resultado? Verificar(string texto)
    {
        var doc = new XmlDocument { PreserveWhitespace = true, XmlResolver = null };
        try { doc.LoadXml(texto); }
        catch (XmlException) { return null; }   // mal formado: o validador de schema já avisa

        var ns = new XmlNamespaceManager(doc.NameTable);
        ns.AddNamespace("ds", NsDsig);
        var raiz = doc.DocumentElement!;
        var documento = Documento(raiz);
        if (documento == null) return null;     // não é documento fiscal: nada a dizer

        var assinatura = documento.SelectSingleNode("ds:Signature", ns) as XmlElement;
        var dataEmissao = Texto(documento, "dhEmi") ?? Texto(documento, "dhEvento");
        if (assinatura == null)
            return new("ausente", "O documento não tem assinatura digital.", null, null, dataEmissao);

        X509Certificate2? cert = null;
        var certBase64 = assinatura.SelectSingleNode("ds:KeyInfo/ds:X509Data/ds:X509Certificate", ns)?.InnerText;
        try { if (certBase64 != null) cert = X509CertificateLoader.LoadCertificate(Convert.FromBase64String(Regex.Replace(certBase64, @"\s", ""))); }
        catch { cert = null; }
        if (cert == null)
            return new("ilegivel", "A assinatura não traz um certificado digital legível.", null, null, dataEmissao);

        using var _ = cert;
        var infoCert = Descrever(cert, dataEmissao);

        // Valor do resumo (DigestValue) igual ao digVal do protocolo = este é o XML que a SEFAZ autorizou.
        var digest = assinatura.SelectSingleNode("ds:SignedInfo/ds:Reference/ds:DigestValue", ns)?.InnerText.Trim();
        var digVal = raiz.GetElementsByTagName("digVal").Cast<XmlNode>().FirstOrDefault()?.InnerText.Trim();
        bool? confere = digVal == null || digest == null ? null : digVal == digest;

        bool conteudoOk, assinaturaOk;
        try
        {
            var sx = new SignedXml(documento);
            sx.LoadXml(assinatura);
            conteudoOk = sx.CheckSignature(cert, verifySignatureOnly: true);
            assinaturaOk = conteudoOk || SignedInfoConfere(assinatura, cert);
        }
        catch (Exception ex) when (ex is CryptographicException or XmlException or FormatException)
        {
            return new("invalida", "Não foi possível conferir a assinatura: " + ex.Message, infoCert, confere, dataEmissao);
        }

        if (conteudoOk)
            return new("valida", "O conteúdo é exatamente o que foi assinado.", infoCert, confere, dataEmissao);
        if (assinaturaOk)
            return new("alterada", "O XML foi alterado depois de assinado: a assinatura não vale mais para este conteúdo.", infoCert, confere, dataEmissao);
        return new("invalida", "A assinatura não confere com o certificado.", infoCert, confere, dataEmissao);
    }

    /// <summary>O elemento assinado: NFe, CTe, CTeOS, evento etc. (o filho de nfeProc/cteProc ou a própria raiz).</summary>
    private static XmlElement? Documento(XmlElement raiz)
    {
        string[] nomes = ["NFe", "CTe", "CTeOS", "CTeSimp", "GTVe", "evento", "eventoCTe", "MDFe", "eventoMDFe", "NFSe"];
        if (nomes.Contains(raiz.LocalName)) return raiz;
        return raiz.ChildNodes.OfType<XmlElement>().FirstOrDefault(e => nomes.Contains(e.LocalName));
    }

    private static string? Texto(XmlElement el, string nome) =>
        el.GetElementsByTagName(nome).Cast<XmlNode>().FirstOrDefault()?.InnerText.Trim();

    /// <summary>Confere só a assinatura do SignedInfo (sem os resumos), para separar "alterado" de "assinatura falsa".</summary>
    private static bool SignedInfoConfere(XmlElement assinatura, X509Certificate2 cert)
    {
        var ns = new XmlNamespaceManager(assinatura.OwnerDocument.NameTable);
        ns.AddNamespace("ds", NsDsig);
        var signedInfo = (XmlElement)assinatura.SelectSingleNode("ds:SignedInfo", ns)!;
        var valor = Convert.FromBase64String(Regex.Replace(assinatura.SelectSingleNode("ds:SignatureValue", ns)!.InnerText, @"\s", ""));
        var metodo = signedInfo.SelectSingleNode("ds:SignatureMethod", ns)?.Attributes?["Algorithm"]?.Value ?? "";
        var hash = metodo.EndsWith("rsa-sha256") ? HashAlgorithmName.SHA256 : HashAlgorithmName.SHA1;

        var isolado = new XmlDocument { PreserveWhitespace = true, XmlResolver = null };
        isolado.LoadXml(signedInfo.OuterXml);
        var c14n = new XmlDsigC14NTransform();
        c14n.LoadInput(isolado);
        using var saida = (Stream)c14n.GetOutput(typeof(Stream));
        using var bytes = new MemoryStream();
        saida.CopyTo(bytes);

        using var rsa = cert.GetRSAPublicKey();
        return rsa != null && rsa.VerifyData(bytes.ToArray(), valor, hash, RSASignaturePadding.Pkcs1);
    }

    private static Certificado Descrever(X509Certificate2 cert, string? dataEmissao)
    {
        // Certificado ICP-Brasil: CN = "RAZAO SOCIAL:CNPJ" (e-CNPJ) ou "NOME:CPF" (e-CPF).
        var cn = cert.GetNameInfo(X509NameType.SimpleName, false);
        string titular = cn, documento = "";
        var m = Regex.Match(cn, @"^(.*?)[:\s]+(\d{11}|\d{14})$");
        if (m.Success) { titular = m.Groups[1].Value.Trim(); documento = m.Groups[2].Value; }
        var emissor = cert.GetNameInfo(X509NameType.SimpleName, true);

        bool? naEmissao = null;
        if (DateTimeOffset.TryParse(dataEmissao, out var emissao))
            naEmissao = emissao >= cert.NotBefore && emissao <= cert.NotAfter;

        return new(titular, documento.Length == 0 ? null : Formatar(documento), emissor,
                   cert.NotBefore.ToString("dd/MM/yyyy"), cert.NotAfter.ToString("dd/MM/yyyy"),
                   DateTime.Now > cert.NotAfter, naEmissao);
    }

    private static string Formatar(string doc) => doc.Length == 14
        ? $"{doc[..2]}.{doc[2..5]}.{doc[5..8]}/{doc[8..12]}-{doc[12..]}"
        : $"{doc[..3]}.{doc[3..6]}.{doc[6..9]}-{doc[9..]}";
}
