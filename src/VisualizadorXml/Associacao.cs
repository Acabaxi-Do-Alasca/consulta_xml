using System.IO;
using System.Runtime.InteropServices;
using Microsoft.Win32;

namespace VisualizadorXml;

/// <summary>
/// Registra o app como opção para abrir .xml (HKCU, sem precisar de administrador).
/// O Windows não deixa um programa se tornar padrão sozinho: o usuário confirma
/// uma vez na janela "Abrir com" (ver <see cref="MostrarEscolhaPadrao"/>).
/// </summary>
internal static class Associacao
{
    private const string ProgId = "VisualizadorXml.Documento";
    private const string NomeExe = "VisualizadorXml.exe";

    private static string Exe => Environment.ProcessPath ?? throw new InvalidOperationException("Caminho do executável desconhecido.");
    private static string Comando => $"\"{Exe}\" \"%1\"";

    /// <summary>
    /// Instalado pela Microsoft Store (pacote MSIX): a associação com .xml vem declarada no pacote,
    /// e escrever no registro seria inútil (o Windows isola o registro de apps empacotados).
    /// </summary>
    public static bool Empacotado { get; } = VerificarEmpacotado();

    private static bool VerificarEmpacotado()
    {
        try
        {
            int tamanho = 0;
            return GetCurrentPackageFullName(ref tamanho, null) != 15700; // APPMODEL_ERROR_NO_PACKAGE
        }
        catch { return false; } // Windows antigo sem a API
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetCurrentPackageFullName(ref int packageFullNameLength, char[]? packageFullName);

    public static void Registrar(bool forcar)
    {
        if (Empacotado) return;
        using (var atual = Registry.CurrentUser.OpenSubKey($@"Software\Classes\{ProgId}\shell\open\command"))
        {
            if (!forcar && (atual?.GetValue("") as string) == Comando) return; // já está certo
        }

        using (var k = Registry.CurrentUser.CreateSubKey($@"Software\Classes\{ProgId}"))
        {
            k.SetValue("", "Documento XML");
            using (var icone = k.CreateSubKey("DefaultIcon")) icone.SetValue("", $"\"{Exe}\",0");
            using (var cmd = k.CreateSubKey(@"shell\open\command")) cmd.SetValue("", Comando);
        }

        using (var k = Registry.CurrentUser.CreateSubKey(@"Software\Classes\.xml\OpenWithProgids"))
            k.SetValue(ProgId, Array.Empty<byte>(), RegistryValueKind.None);

        using (var k = Registry.CurrentUser.CreateSubKey($@"Software\Classes\Applications\{NomeExe}"))
        {
            k.SetValue("FriendlyAppName", "Visualizador XML Fiscal");
            using (var tipos = k.CreateSubKey("SupportedTypes")) tipos.SetValue(".xml", "");
            using (var cmd = k.CreateSubKey(@"shell\open\command")) cmd.SetValue("", Comando);
        }

        SHChangeNotify(0x08000000, 0, IntPtr.Zero, IntPtr.Zero); // SHCNE_ASSOCCHANGED
    }

    public static void Remover()
    {
        if (Empacotado) return;
        Registry.CurrentUser.DeleteSubKeyTree($@"Software\Classes\{ProgId}", false);
        Registry.CurrentUser.DeleteSubKeyTree($@"Software\Classes\Applications\{NomeExe}", false);
        using (var k = Registry.CurrentUser.OpenSubKey(@"Software\Classes\.xml\OpenWithProgids", writable: true))
            k?.DeleteValue(ProgId, false);
        SHChangeNotify(0x08000000, 0, IntPtr.Zero, IntPtr.Zero);
    }

    /// <summary>Abre a janela do Windows "Como você deseja abrir arquivos .xml?" já com o app na lista.</summary>
    public static void MostrarEscolhaPadrao(IntPtr janela)
    {
        Registrar(forcar: true);
        var exemplo = Path.Combine(Path.GetTempPath(), "VisualizadorXml-exemplo.xml");
        if (!File.Exists(exemplo)) File.WriteAllText(exemplo, "<?xml version=\"1.0\" encoding=\"UTF-8\"?><exemplo/>");
        var info = new OPENASINFO
        {
            pcszFile = exemplo,
            pcszClass = null,
            oaifInFlags = OAIF_ALLOW_REGISTRATION | OAIF_REGISTER_EXT,
        };
        SHOpenWithDialog(janela, ref info);
    }

    private const int OAIF_ALLOW_REGISTRATION = 0x1;
    private const int OAIF_REGISTER_EXT = 0x2;

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct OPENASINFO
    {
        public string pcszFile;
        public string? pcszClass;
        public int oaifInFlags;
    }

    [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
    private static extern int SHOpenWithDialog(IntPtr hwndParent, ref OPENASINFO oOAI);

    [DllImport("shell32.dll")]
    private static extern void SHChangeNotify(int wEventId, int uFlags, IntPtr dwItem1, IntPtr dwItem2);
}
