using System.IO;
using System.Text;
using System.Windows;

namespace VisualizadorXml;

public partial class App : Application
{
    private Mutex? _mutex;

    protected override void OnStartup(StartupEventArgs e)
    {
        base.OnStartup(e);
        Diagnostico.Marcar("--- início (OnStartup)");
        Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);
        DispatcherUnhandledException += (_, ev) =>
        {
            MessageBox.Show(ev.Exception.Message, "Visualizador XML Fiscal", MessageBoxButton.OK, MessageBoxImage.Error);
            ev.Handled = true;
        };

        var args = e.Args;

        if (Tem(args, "--registrar"))
        {
            Associacao.Registrar(forcar: true);
            Shutdown();
            return;
        }
        if (Tem(args, "--remover-registro"))
        {
            Associacao.Remover();
            Shutdown();
            return;
        }

        // Validação pela linha de comando (usada nos testes): VisualizadorXml.exe --validar entrada.xml
        // Escreve o resultado em JSON na saída padrão. Código 0 = válido/sem schema, 1 = inválido.
        var iVal = Array.FindIndex(args, a => a.Equals("--validar", StringComparison.OrdinalIgnoreCase));
        if (iVal >= 0 && iVal + 1 < args.Length)
        {
            var texto = LeitorDocumento.LerTexto(args[iVal + 1]);
            var r = Validador.Validar(texto);
            Console.Out.Write(System.Text.Json.JsonSerializer.Serialize(new
            {
                r.situacao, r.descricao, r.erros, assinatura = Assinatura.Verificar(texto),
            }));
            Console.Out.Flush();
            Shutdown(r.situacao is "invalido" or "malformado" ? 1 : 0);
            return;
        }

        // Modo conversão: VisualizadorXml.exe --pdf saida.pdf entrada.xml
        var iPdf = Array.FindIndex(args, a => a.Equals("--pdf", StringComparison.OrdinalIgnoreCase));
        if (iPdf >= 0)
        {
            var saida = iPdf + 1 < args.Length ? Path.GetFullPath(args[iPdf + 1]) : null;
            var entrada = args.Where((a, i) => i != iPdf && i != iPdf + 1 && !a.StartsWith("--")).Select(Path.GetFullPath).FirstOrDefault();
            if (saida == null || entrada == null)
            {
                Console.Error.WriteLine("Uso: VisualizadorXml.exe --pdf saida.pdf entrada.xml");
                Shutdown(2);
                return;
            }
            var janelaPdf = new MainWindow([entrada], exportarPara: saida);
            MainWindow = janelaPdf;
            janelaPdf.Show();
            return;
        }

        // Depois de uma atualização automática: reabre os XMLs que estavam abertos.
        var iReabrir = Array.FindIndex(args, a => a.Equals("--reabrir", StringComparison.OrdinalIgnoreCase));
        var reabrir = iReabrir >= 0 && iReabrir + 1 < args.Length ? Atualizador.LerReabrir(args[iReabrir + 1]) : [];
        var arquivos = args.Where((a, i) => !a.StartsWith("--") && (iReabrir < 0 || i != iReabrir + 1))
            .Select(Path.GetFullPath).Concat(reabrir).ToArray();
        Atualizador.Limpar();
        Task.Run(ArquivoZip.Limpar);

        _mutex = new Mutex(true, InstanciaUnica.NomeMutex, out var primeira);
        if (!primeira && InstanciaUnica.Enviar(arquivos))
        {
            Shutdown();
            return;
        }

        try { Associacao.Registrar(forcar: false); } catch { /* sem permissão no registro: segue sem associação */ }

        var janela = new MainWindow(arquivos);
        MainWindow = janela;
        janela.Show();
        InstanciaUnica.Escutar(caminhos =>
        {
            try { Dispatcher.Invoke(() => janela.AbrirArquivos(caminhos, trazerParaFrente: true)); }
            catch { /* app encerrando */ }
        });
    }

    protected override void OnExit(ExitEventArgs e)
    {
        _mutex?.Dispose();
        base.OnExit(e);
    }

    private static bool Tem(string[] args, string opcao) =>
        args.Any(a => a.Equals(opcao, StringComparison.OrdinalIgnoreCase));
}
