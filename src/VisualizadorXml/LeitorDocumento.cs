using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using System.Xml.Linq;
using QRCoder;

namespace VisualizadorXml;

internal static class LeitorDocumento
{
    /// <summary>Lê o arquivo respeitando a codificação e prepara a mensagem para a interface.</summary>
    public static object Carregar(string caminho)
    {
        var bytes = File.ReadAllBytes(caminho);
        var texto = Decodificar(bytes);
        return new
        {
            tipo = "documento",
            caminho,
            nome = Path.GetFileName(caminho),
            texto,
            qr = GerarQrDoDocumento(texto),
        };
    }

    public static string LerTexto(string caminho) => Decodificar(File.ReadAllBytes(caminho));

    private static string? GerarQrDoDocumento(string texto)
    {
        try
        {
            var doc = XDocument.Parse(texto);
            var el = doc.Descendants().FirstOrDefault(x => x.Name.LocalName is "qrCode" or "qrCodCTe" or "qrCodMDFe");
            var conteudo = el?.Value.Trim();
            // NFS-e nacional: o XML não traz o QR Code; a NT 008 (DANFSe) manda apontar para a consulta pública com a chave.
            if (string.IsNullOrEmpty(conteudo)
                && doc.Descendants().FirstOrDefault(x => x.Name.LocalName == "infNFSe")?.Attribute("Id")?.Value is { } idNfse)
                conteudo = "https://www.nfse.gov.br/ConsultaPublica/?tpc=1&chave=" + new string(idNfse.Where(char.IsDigit).ToArray());
            if (string.IsNullOrEmpty(conteudo)) return null;
            using var gerador = new QRCodeGenerator();
            using var dados = gerador.CreateQrCode(conteudo, QRCodeGenerator.ECCLevel.M);
            var png = new PngByteQRCode(dados).GetGraphic(6);
            return "data:image/png;base64," + Convert.ToBase64String(png);
        }
        catch
        {
            return null; // XML inválido ou QR impossível: a interface mostra o aviso
        }
    }

    /// <summary>
    /// Grava o texto editado. Usa a codificação que a declaração do XML pede (UTF-8 se não disser nada)
    /// e mantém o BOM só se o arquivo original já tinha.
    /// </summary>
    public static void Gravar(string destino, string texto, string? original)
    {
        var comBom = false;
        if (original != null && File.Exists(original))
        {
            using var f = File.OpenRead(original);
            var ini = new byte[3];
            comBom = f.Read(ini, 0, 3) == 3 && ini[0] == 0xEF && ini[1] == 0xBB && ini[2] == 0xBF;
        }

        Encoding enc = new UTF8Encoding(comBom);
        var m = Regex.Match(texto.Length > 200 ? texto[..200] : texto, "^\\s*<\\?xml[^>]*encoding\\s*=\\s*[\"']([^\"']+)[\"']", RegexOptions.IgnoreCase);
        if (m.Success)
        {
            try
            {
                var pedida = Encoding.GetEncoding(m.Groups[1].Value);
                if (pedida.CodePage != Encoding.UTF8.CodePage) enc = pedida;
            }
            catch (ArgumentException) { /* desconhecida: fica UTF-8 */ }
        }

        // Grava num temporário e troca, para não deixar o arquivo pela metade se algo falhar.
        var temp = destino + ".salvando";
        File.WriteAllText(temp, texto, enc);
        File.Move(temp, destino, overwrite: true);
    }

    private static string Decodificar(byte[] b)
    {
        if (b.Length >= 3 && b[0] == 0xEF && b[1] == 0xBB && b[2] == 0xBF) return Encoding.UTF8.GetString(b, 3, b.Length - 3);
        if (b.Length >= 2 && b[0] == 0xFF && b[1] == 0xFE) return Encoding.Unicode.GetString(b, 2, b.Length - 2);
        if (b.Length >= 2 && b[0] == 0xFE && b[1] == 0xFF) return Encoding.BigEndianUnicode.GetString(b, 2, b.Length - 2);

        var cabecalho = Encoding.ASCII.GetString(b, 0, Math.Min(b.Length, 200));
        var m = Regex.Match(cabecalho, "encoding\\s*=\\s*[\"']([^\"']+)[\"']", RegexOptions.IgnoreCase);
        if (m.Success)
        {
            try
            {
                var enc = Encoding.GetEncoding(m.Groups[1].Value);
                if (enc.CodePage != Encoding.UTF8.CodePage) return enc.GetString(b);
            }
            catch (ArgumentException) { /* codificação desconhecida: tenta UTF-8 */ }
        }

        try { return new UTF8Encoding(false, true).GetString(b); }
        catch (DecoderFallbackException) { return Encoding.GetEncoding(1252).GetString(b); }
    }
}
