using System.Diagnostics;
using System.IO;
using System.Text.Json;
using System.Windows;
using System.Windows.Interop;
using Microsoft.Web.WebView2.Core;
using Microsoft.Win32;

namespace VisualizadorXml;

public partial class MainWindow : Window
{
    // Não usar ".local": o Windows tenta resolver esse nome na rede (mDNS) e a página demorava ~2 s para abrir.
    // ".example" é reservado (RFC 2606) e é o sufixo que a documentação do WebView2 recomenda.
    private const string Origem = "https://visualizador.example/";
    private readonly List<string> _pendentes = new();
    private readonly string? _exportarPara;
    private bool _pronto;

    public MainWindow(IEnumerable<string> arquivos, string? exportarPara = null)
    {
        InitializeComponent();
        _pendentes.AddRange(arquivos);
        _exportarPara = exportarPara;
        if (_exportarPara != null)
        {
            // Conversão por linha de comando: janela fora da tela, sem aparecer na barra.
            ShowInTaskbar = false;
            WindowStartupLocation = WindowStartupLocation.Manual;
            Left = -20000;
            Top = -20000;
        }
        else
        {
            AjustarATela();
            Closing += AoFechar;
            StateChanged += (_, _) => { AjustarMargem(); AvisarEstadoJanela(); };
            Activated += (_, _) => Enviar(new { tipo = "foco", ativo = true });
            Deactivated += (_, _) => Enviar(new { tipo = "foco", ativo = false });
            SourceInitialized += (_, _) => { CantosArredondados(); AjustarMargem(); };
        }
        Loaded += async (_, _) => await IniciarAsync();
    }

    // ---------------- janela sem barra de título ----------------

    private int _abasAlteradas;

    private void AoFechar(object? sender, System.ComponentModel.CancelEventArgs e)
    {
        if (_abasAlteradas > 0)
        {
            var r = MessageBox.Show(this,
                _abasAlteradas == 1
                    ? "Há um XML editado e não salvo. Fechar assim mesmo e descartar a alteração?"
                    : $"Há {_abasAlteradas} XMLs editados e não salvos. Fechar assim mesmo e descartar as alterações?",
                "Visualizador XML Fiscal", MessageBoxButton.YesNo, MessageBoxImage.Warning, MessageBoxResult.No);
            if (r != MessageBoxResult.Yes) { e.Cancel = true; return; }
        }
        SalvarJanela();
    }

    /// <summary>
    /// Maximizada, a janela sem moldura passa um pouco das bordas do monitor; o recuo compensa isso.
    /// Normal, deixa 4 px em volta do WebView para o mouse conseguir redimensionar.
    /// </summary>
    private void AjustarMargem()
    {
        if (WindowState != WindowState.Maximized)
        {
            Raiz.Margin = new Thickness(4);
            return;
        }
        var hwnd = new WindowInteropHelper(this).Handle;
        if (hwnd == IntPtr.Zero || !Nativo.GetWindowRect(hwnd, out var janela)) return;
        var info = new Nativo.MONITORINFO { cbSize = System.Runtime.InteropServices.Marshal.SizeOf<Nativo.MONITORINFO>() };
        if (!Nativo.GetMonitorInfo(Nativo.MonitorFromWindow(hwnd, 2), ref info)) return;
        var escala = PresentationSource.FromVisual(this)?.CompositionTarget?.TransformFromDevice.M11 ?? 1.0;
        var area = info.rcWork;
        Raiz.Margin = new Thickness(
            Math.Max(0, area.Left - janela.Left) * escala,
            Math.Max(0, area.Top - janela.Top) * escala,
            Math.Max(0, janela.Right - area.Right) * escala,
            Math.Max(0, janela.Bottom - area.Bottom) * escala);
    }

    private void CantosArredondados()
    {
        // Windows 11: mantém os cantos arredondados mesmo sem a moldura padrão (no Windows 10 é ignorado).
        var hwnd = new WindowInteropHelper(this).Handle;
        int preferencia = 2; // DWMWCP_ROUND
        try { Nativo.DwmSetWindowAttribute(hwnd, 33, ref preferencia, sizeof(int)); } catch { }
    }

    private void AvisarEstadoJanela() =>
        Enviar(new { tipo = "janela", maximizada = WindowState == WindowState.Maximized });

    private void Arrastar()
    {
        // Maximizada, o próprio Windows restaura a janela quando o mouse começa a arrastar.
        var hwnd = new WindowInteropHelper(this).Handle;
        Nativo.ReleaseCapture();
        Nativo.SendMessage(hwnd, 0xA1 /* WM_NCLBUTTONDOWN */, (IntPtr)2 /* HTCAPTION */, IntPtr.Zero);
    }

    private void AlternarMaximizar() =>
        WindowState = WindowState == WindowState.Maximized ? WindowState.Normal : WindowState.Maximized;

    private static readonly string ArquivoJanela = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "VisualizadorXml", "janela.json");

    private record EstadoJanela(double Left, double Top, double Width, double Height, bool Maximizada);

    /// <summary>Abre do tamanho da área útil da tela (sem barra de tarefas), lembrando o último tamanho usado.</summary>
    private void AjustarATela()
    {
        var area = SystemParameters.WorkArea;
        EstadoJanela? salvo = null;
        try { if (File.Exists(ArquivoJanela)) salvo = JsonSerializer.Deserialize<EstadoJanela>(File.ReadAllText(ArquivoJanela)); }
        catch { /* arquivo corrompido: usa o padrão */ }

        if (salvo is { Width: > 0, Height: > 0 })
        {
            Width = Math.Min(salvo.Width, area.Width);
            Height = Math.Min(salvo.Height, area.Height);
            // Só reaproveita a posição se a janela continuar inteira na tela (monitor pode ter mudado).
            if (salvo.Left >= area.Left && salvo.Top >= area.Top &&
                salvo.Left + Width <= area.Right && salvo.Top + Height <= area.Bottom)
            {
                WindowStartupLocation = WindowStartupLocation.Manual;
                Left = salvo.Left;
                Top = salvo.Top;
            }
            if (salvo.Maximizada) WindowState = WindowState.Maximized;
            return;
        }

        // Primeira vez: telas pequenas (notebook) abrem maximizado; nas demais, 90% da área útil.
        if (area.Width < 1300 || area.Height < 850)
        {
            WindowState = WindowState.Maximized;
        }
        else
        {
            Width = Math.Min(1280, area.Width * 0.9);
            Height = area.Height * 0.9;
        }
    }

    private void SalvarJanela()
    {
        try
        {
            var r = WindowState == WindowState.Normal ? new Rect(Left, Top, Width, Height) : RestoreBounds;
            Directory.CreateDirectory(Path.GetDirectoryName(ArquivoJanela)!);
            File.WriteAllText(ArquivoJanela, JsonSerializer.Serialize(
                new EstadoJanela(r.Left, r.Top, r.Width, r.Height, WindowState == WindowState.Maximized)));
        }
        catch { /* não impede de fechar */ }
    }

    private async Task IniciarAsync()
    {
        Diagnostico.Marcar("janela carregada");
        try
        {
            var dados = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "VisualizadorXml", "WebView2");
            var ambiente = await CoreWebView2Environment.CreateAsync(null, dados);
            Diagnostico.Marcar("ambiente WebView2 criado");
            await Web.EnsureCoreWebView2Async(ambiente);
            Diagnostico.Marcar("WebView2 pronto");
        }
        catch (WebView2RuntimeNotFoundException)
        {
            MessageBox.Show(
                "Este aplicativo precisa do Microsoft Edge WebView2 Runtime.\n\nBaixe em: https://developer.microsoft.com/microsoft-edge/webview2/",
                "Visualizador XML Fiscal", MessageBoxButton.OK, MessageBoxImage.Error);
            Close();
            return;
        }

        var cw = Web.CoreWebView2;
        cw.Settings.AreDevToolsEnabled = Environment.GetEnvironmentVariable("VISUALIZADOR_DEVTOOLS") == "1";
        cw.Settings.IsStatusBarEnabled = false;
        // O zoom é feito pela página (só no documento/XML, não nas barras de ferramentas).
        cw.Settings.IsZoomControlEnabled = false;
        // confirm()/alert() da página viram caixas do Windows com o nome do app (e não "visualizador.example diz").
        cw.Settings.AreDefaultScriptDialogsEnabled = false;
        cw.ScriptDialogOpening += (_, e) =>
        {
            var botoes = e.Kind == CoreWebView2ScriptDialogKind.Confirm ? MessageBoxButton.YesNo : MessageBoxButton.OK;
            var icone = e.Kind == CoreWebView2ScriptDialogKind.Confirm ? MessageBoxImage.Warning : MessageBoxImage.Information;
            var r = MessageBox.Show(this, e.Message, "Visualizador XML Fiscal", botoes, icone,
                botoes == MessageBoxButton.YesNo ? MessageBoxResult.No : MessageBoxResult.OK);
            if (r is MessageBoxResult.Yes or MessageBoxResult.OK) e.Accept();
        };

        cw.AddWebResourceRequestedFilter(Origem + "*", CoreWebView2WebResourceContext.All);
        cw.WebResourceRequested += ServirRecurso;
        cw.WebMessageReceived += MensagemRecebida;
        cw.NewWindowRequested += (_, e) => { e.Handled = true; AbrirLinkExterno(e.Uri); };
        cw.NavigationStarting += (_, e) =>
        {
            if (e.Uri.StartsWith(Origem, StringComparison.OrdinalIgnoreCase)) return;
            e.Cancel = true;
            // Arquivo solto na janela que escapou do tratamento da página.
            if (Uri.TryCreate(e.Uri, UriKind.Absolute, out var uri) && uri.IsFile) AbrirArquivos([uri.LocalPath]);
            else AbrirLinkExterno(e.Uri);
        };

        // Atalhos (Ctrl+E etc.) só chegam à página se o WebView tiver o foco do teclado.
        cw.NavigationCompleted += (_, _) =>
        {
            Web.Visibility = Visibility.Visible;
            Carregando.Visibility = Visibility.Collapsed;
            Web.Focus();
        };
        Activated += (_, _) => Web.Focus();

        cw.Navigate(Origem + "index.html");
    }

    private void ServirRecurso(object? sender, CoreWebView2WebResourceRequestedEventArgs e)
    {
        var nome = new Uri(e.Request.Uri).AbsolutePath.TrimStart('/');
        if (nome.Length == 0) nome = "index.html";
        var fluxo = typeof(MainWindow).Assembly.GetManifestResourceStream("wwwroot." + nome);
        var ambiente = Web.CoreWebView2.Environment;
        if (fluxo == null)
        {
            e.Response = ambiente.CreateWebResourceResponse(null, 404, "Not Found", "");
            return;
        }
        var tipo = Path.GetExtension(nome).ToLowerInvariant() switch
        {
            ".html" => "text/html; charset=utf-8",
            ".js" => "text/javascript; charset=utf-8",
            ".css" => "text/css; charset=utf-8",
            ".svg" => "image/svg+xml",
            ".png" => "image/png",
            _ => "application/octet-stream",
        };
        e.Response = ambiente.CreateWebResourceResponse(fluxo, 200, "OK", $"Content-Type: {tipo}\nCache-Control: no-store");
    }

    private async void MensagemRecebida(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        try
        {
            using var json = JsonDocument.Parse(e.WebMessageAsJson);
            var m = json.RootElement;
            var tipoMsg = Texto(m, "tipo");
            if (tipoMsg != "log") Diagnostico.Marcar("mensagem: " + tipoMsg);
            switch (tipoMsg)
            {
                case "pronto":
                    Diagnostico.Marcar("página pronta");
                    _pronto = true;
                    var v = typeof(MainWindow).Assembly.GetName().Version;
                    Enviar(new { tipo = "versao", texto = v == null ? "" : $"{v.Major}.{v.Minor}.{v.Build}" });
                    AvisarEstadoJanela();
                    Enviar(new { tipo = "foco", ativo = IsActive });
                    var pendentes = _pendentes.ToArray();
                    _pendentes.Clear();
                    AbrirArquivos(pendentes);
                    if (_exportarPara == null)
                    {
                        Validador.Preaquecer();
                        _ = VerificarAtualizacaoAsync();
                    }
                    break;

                case "atualizar":
                    await AtualizarAsync(m);
                    break;

                case "exportarFalhou":
                    if (_exportarPara != null) Encerrar(5, Texto(m, "texto") ?? "Não foi possível montar o documento.");
                    break;

                case "validar":
                    // Validação do texto em edição (a interface manda o rascunho).
                    var abaValidar = m.TryGetProperty("aba", out var av) && av.TryGetInt32(out var idv) ? idv : 0;
                    // A assinatura é conferida no texto como será gravado (compacto), para "Formatar" não parecer alteração.
                    ValidarEmSegundoPlano(Texto(m, "texto") ?? "", aba: abaValidar, pedido: Texto(m, "pedido"),
                                          textoAssinatura: Texto(m, "textoAssinatura"));
                    break;

                case "abrirDialogo":
                    AbrirDialogo();
                    break;

                case "abrirPasta":
                    if (Texto(m, "caminho") is { } pastaRecarregar) AbrirPasta(pastaRecarregar, m.TryGetProperty("subpastas", out var sp) && sp.ValueKind == JsonValueKind.True);
                    else AbrirDialogoPasta();
                    break;

                case "pastaMais":
                    var quantos = m.TryGetProperty("quantos", out var qt) && qt.ValueKind == JsonValueKind.Number ? qt.GetInt32() : int.MaxValue;
                    if (m.TryGetProperty("id", out var idMais) && idMais.ValueKind == JsonValueKind.Number) LerMaisDaPasta(idMais.GetInt32(), quantos);
                    break;

                case "pastaBuscar":
                    if (m.TryGetProperty("id", out var idBusca) && idBusca.ValueKind == JsonValueKind.Number)
                        BuscarNaPasta(idBusca.GetInt32(), Texto(m, "texto") ?? "");
                    break;

                case "cancelarPasta":
                    _leituraPasta?.Cancel();
                    _eventosPasta?.Cancel();
                    break;

                case "abrirDaLista":
                    // Só abre XMLs listados por uma leitura de pasta (a página não abre caminhos arbitrários).
                    var daLista = Texto(m, "caminho");
                    if (daLista != null && _arquivosListados.Contains(daLista) && File.Exists(daLista)) AbrirArquivos([daLista]);
                    break;

                case "exportarPlanilha":
                    ExportarPlanilha(m);
                    break;

                case "pdfLote":
                    await GerarPdfsAsync(m);
                    break;

                case "pdfUnico":
                    await GerarPdfUnicoAsync(m);
                    break;

                case "loteRenderizado":
                    _loteEspera?.TrySetResult(m.TryGetProperty("ok", out var okR) && okR.ValueKind == JsonValueKind.True);
                    break;

                case "cancelarLote":
                    _lote?.Cancel();
                    _loteEspera?.TrySetResult(false);
                    break;

                case "abrirArquivos":
                    var soltos = e.AdditionalObjects?.OfType<CoreWebView2File>().Select(f => f.Path).ToArray() ?? [];
                    AbrirArquivos(soltos);
                    break;

                case "pdf":
                    await SalvarPdfAsync(Texto(m, "nome"), Texto(m, "caminhoXml"));
                    break;

                case "definirPadrao":
                    Associacao.MostrarEscolhaPadrao(new WindowInteropHelper(this).Handle);
                    break;

                case "abrirExterno":
                    var pdf = Texto(m, "caminho");
                    if (pdf != null && (pdf.EndsWith(".pdf", StringComparison.OrdinalIgnoreCase) || pdf.EndsWith(".xlsx", StringComparison.OrdinalIgnoreCase)) && File.Exists(pdf))
                        Process.Start(new ProcessStartInfo(pdf) { UseShellExecute = true });
                    break;

                case "abrirPastaExplorer":
                    var pastaExp = Texto(m, "caminho");
                    if (pastaExp != null && Directory.Exists(pastaExp)) Process.Start("explorer.exe", $"\"{pastaExp}\"");
                    break;

                case "mostrarNaPasta":
                    var arq = Texto(m, "caminho");
                    if (arq != null && File.Exists(arq))
                        Process.Start("explorer.exe", $"/select,\"{arq}\"");
                    break;

                case "log":
                    Diagnostico.Marcar(Texto(m, "texto") ?? "");
                    break;

                case "minimizar":
                    WindowState = WindowState.Minimized;
                    break;

                case "maximizar":
                    AlternarMaximizar();
                    break;

                case "fechar":
                    Close();
                    break;

                case "arrastar":
                    Arrastar();
                    break;

                case "alteradas":
                    _abasAlteradas = m.TryGetProperty("quantidade", out var q) && q.TryGetInt32(out var n) ? n : 0;
                    break;

                case "salvarXml":
                    SalvarXml(m);
                    break;

                case "titulo":
                    if (_exportarPara == null) Title = Texto(m, "texto") ?? "Visualizador XML Fiscal";
                    break;
            }
        }
        catch (Exception ex)
        {
            Enviar(new { tipo = "erro", texto = ex.Message });
        }
    }

    // ---------------- atualização automática (pasta de rede) ----------------

    private Atualizador.Disponivel? _atualizacao;
    private bool _atualizando;

    private async Task VerificarAtualizacaoAsync()
    {
        if (Atualizador.Origem() == null) return;
        await Task.Delay(4000);   // depois da abertura, para não disputar a rede/disco com o primeiro XML
        _atualizacao = await Task.Run(Atualizador.Verificar);
        Diagnostico.Marcar("atualização: " + (_atualizacao?.Versao ?? "nenhuma"));
        if (_atualizacao != null)
            Enviar(new { tipo = "atualizacaoDisponivel", versao = _atualizacao.Versao, atual = _atualizacao.Atual });
    }

    private async Task AtualizarAsync(JsonElement m)
    {
        if (_atualizacao == null || _atualizando) return;
        _atualizando = true;
        try
        {
            // A página já confirmou o descarte de edições não salvas; só reabre arquivos que existem no disco.
            var abertos = m.TryGetProperty("arquivos", out var a) && a.ValueKind == JsonValueKind.Array
                ? a.EnumerateArray().Select(x => x.GetString()).OfType<string>().Where(File.Exists).Distinct().ToArray()
                : [];
            var progresso = new Progress<int>(p => Enviar(new { tipo = "atualizacaoProgresso", pct = p }));
            var script = await Atualizador.PrepararAsync(_atualizacao, abertos, progresso);
            Atualizador.Trocar(script);
            _abasAlteradas = 0;
            Close();
        }
        catch (Exception ex)
        {
            _atualizando = false;
            Enviar(new { tipo = "atualizacaoErro", texto = ex.Message });
        }
    }

    public void AbrirArquivos(IEnumerable<string> caminhos, bool trazerParaFrente = false)
    {
        if (trazerParaFrente) TrazerParaFrente();
        if (!_pronto)
        {
            _pendentes.AddRange(caminhos);
            return;
        }
        foreach (var caminho in caminhos)
        {
            if (_exportarPara == null && Directory.Exists(caminho)) { AbrirPasta(caminho, subpastas: true); continue; }
            if (_exportarPara == null && ArquivoZip.EhZip(caminho)) { AbrirZip(caminho); continue; }
            try
            {
                var msg = LeitorDocumento.Carregar(caminho);
                Enviar(_exportarPara != null ? new { tipo = "exportar", documento = msg } : msg);
                if (_exportarPara == null)
                {
                    ValidarEmSegundoPlano(LeitorDocumento.LerTexto(caminho), caminho: caminho);
                    ProcurarEventosEmSegundoPlano(caminho);
                }
            }
            catch (Exception ex)
            {
                if (_exportarPara != null) { Encerrar(3, ex.Message); return; }
                Enviar(new { tipo = "erro", texto = $"Não foi possível abrir {Path.GetFileName(caminho)}: {ex.Message}" });
            }
        }
    }

    /// <summary>
    /// Salvar (grava por cima) ou Salvar como (pergunta o destino, sugerindo o mesmo nome e pasta).
    /// Sem texto editado, o Salvar como copia o arquivo original byte a byte.
    /// </summary>
    private void SalvarXml(JsonElement m)
    {
        var idAba = m.TryGetProperty("aba", out var a) && a.TryGetInt32(out var id) ? id : 0;
        var original = Texto(m, "caminho");
        var texto = Texto(m, "texto");
        var comoNovo = m.TryGetProperty("comoNovo", out var c) && c.ValueKind == JsonValueKind.True;
        var nome = Texto(m, "nome") ?? "documento.xml";
        var ignorarSchema = m.TryGetProperty("ignorarSchema", out var ig) && ig.ValueKind == JsonValueKind.True;

        // Antes de gravar um XML editado, confere o schema: a interface pergunta se salva mesmo assim.
        if (texto != null && !ignorarSchema)
        {
            var r = Validador.Validar(texto);
            if (r.situacao is "invalido" or "malformado")
            {
                Enviar(new { tipo = "schemaAoSalvar", aba = idAba, comoNovo, resultado = r });
                return;
            }
        }

        string destino;
        if (!comoNovo && original != null)
        {
            destino = original;
        }
        else
        {
            var dlg = new SaveFileDialog
            {
                Filter = "Arquivos XML (*.xml)|*.xml|Todos os arquivos (*.*)|*.*",
                FileName = Path.GetFileName(original) is { Length: > 0 } n ? n : nome,
                DefaultExt = ".xml",
                AddExtension = true,
                Title = "Salvar XML como",
            };
            var pasta = original != null ? Path.GetDirectoryName(original) : null;
            if (pasta != null && Directory.Exists(pasta)) dlg.InitialDirectory = pasta;
            if (dlg.ShowDialog(this) != true) return;
            destino = dlg.FileName;
        }

        try
        {
            if (texto != null)
                LeitorDocumento.Gravar(destino, texto, original);
            else if (original != null && !string.Equals(Path.GetFullPath(original), Path.GetFullPath(destino), StringComparison.OrdinalIgnoreCase))
                File.Copy(original, destino, overwrite: true);
        }
        catch (Exception ex)
        {
            Enviar(new { tipo = "erro", texto = $"Não foi possível salvar {Path.GetFileName(destino)}: {ex.Message}" });
            return;
        }

        Enviar(new { tipo = "xmlSalvo", aba = idAba, documento = LeitorDocumento.Carregar(destino) });
        ValidarEmSegundoPlano(LeitorDocumento.LerTexto(destino), caminho: destino);
    }

    /// <summary>Valida fora da thread da janela e manda o resultado para a aba (por caminho ou por id).</summary>
    private void ValidarEmSegundoPlano(string texto, string? caminho = null, int aba = 0, string? pedido = null,
                                       string? textoAssinatura = null)
    {
        Task.Run(() =>
        {
            Validador.Resultado r;
            try { r = Validador.Validar(texto); }
            catch (Exception ex) { r = new("semSchema", "Não foi possível validar: " + ex.Message, []); }
            Assinatura.Resultado? a;
            try { a = Assinatura.Verificar(textoAssinatura ?? texto); }
            catch (Exception ex) { a = new("invalida", "Não foi possível conferir a assinatura: " + ex.Message, null, null, null); }
            Dispatcher.InvokeAsync(() => Enviar(new { tipo = "validacao", caminho, aba, pedido, resultado = r, assinatura = a }));
        });
    }

    /// <summary>.zip com XMLs: extrai e abre como pasta (ou direto o XML, se houver um só).</summary>
    private void AbrirZip(string zip)
    {
        var nome = Path.GetFileName(zip);
        Task.Run(() =>
        {
            try
            {
                var r = ArquivoZip.Extrair(zip);
                Dispatcher.InvokeAsync(() =>
                {
                    if (r.Xmls == 0)
                    {
                        Enviar(new { tipo = "erro", texto = $"{nome} não tem nenhum arquivo XML." });
                        return;
                    }
                    if (r.Aviso != null) Enviar(new { tipo = "erro", texto = $"{nome}: {r.Aviso}" });
                    if (r.Xmls == 1)
                    {
                        var unico = Directory.EnumerateFiles(r.Pasta, "*.xml", SearchOption.AllDirectories).FirstOrDefault();
                        if (unico != null) { AbrirArquivos([unico]); return; }
                    }
                    AbrirPasta(r.Pasta, subpastas: true);
                });
            }
            catch (Exception ex)
            {
                var texto = ex is InvalidDataException ? "o arquivo .zip está corrompido ou não é um .zip" : ex.Message;
                Dispatcher.InvokeAsync(() => Enviar(new { tipo = "erro", texto = $"Não foi possível abrir {nome}: {texto}" }));
            }
        });
    }

    /// <summary>Pasta a sugerir ao salvar PDFs/Excel: a do .zip, quando a lista veio de um .zip.</summary>
    private static string? PastaSugerida(string? pasta) =>
        pasta == null ? null : ArquivoZip.ZipDaPasta(pasta) is { } zip ? Path.GetDirectoryName(zip) : pasta;

    private void AbrirDialogo()
    {
        var dlg = new OpenFileDialog
        {
            Filter = "XML ou ZIP com XMLs (*.xml;*.zip)|*.xml;*.zip|Arquivos XML (*.xml)|*.xml|Arquivos ZIP (*.zip)|*.zip|Todos os arquivos (*.*)|*.*",
            Multiselect = true,
            Title = "Abrir XML",
        };
        if (dlg.ShowDialog(this) == true) AbrirArquivos(dlg.FileNames);
    }

    // ---------------- eventos da nota (cancelamento, CC-e) na mesma pasta ----------------
    private void ProcurarEventosEmSegundoPlano(string caminho)
    {
        Task.Run(() =>
        {
            var r = EventosDaNota.Procurar(caminho, CancellationToken.None);
            if (r is not { } achado) return;
            Dispatcher.InvokeAsync(() =>
            {
                foreach (var ev in achado.eventos) _arquivosListados.Add(ev.arquivo);   // "Abrir evento" pode abrir
                Enviar(new { tipo = "eventosDaNota", caminho, achado.chave, achado.eventos });
            });
        });
    }

    // ---------------- pasta como tabela ----------------
    private CancellationTokenSource? _leituraPasta;
    private int _seqPasta;
    private readonly HashSet<string> _arquivosListados = new(StringComparer.OrdinalIgnoreCase);

    private void AbrirDialogoPasta()
    {
        var dlg = new OpenFolderDialog { Title = "Abrir pasta de XMLs" };
        if (dlg.ShowDialog(this) == true) AbrirPasta(dlg.FolderName, subpastas: true);
    }

    // Arquivos da pasta aberta que ainda não foram lidos ("Carregar mais" na aba Pasta).
    private (int id, string pasta, List<string> arquivos, bool limitado)? _pendentesPasta;

    private void AbrirPasta(string pasta, bool subpastas)
    {
        _leituraPasta?.Cancel();
        _eventosPasta?.Cancel();
        _pendentesPasta = null;
        var cancelar = _leituraPasta = new CancellationTokenSource();
        var id = ++_seqPasta;
        Enviar(new { tipo = "pastaInicio", id, pasta, nome = Path.GetFileName(Path.TrimEndingDirectorySeparator(pasta)) is { Length: > 0 } n ? n : pasta, subpastas });

        Task.Run(() =>
        {
            List<string> arquivos;
            try
            {
                // Listar os nomes é rápido; o que demora é abrir cada XML, por isso só os primeiros são lidos já.
                arquivos = Pasta.Arquivos(pasta, subpastas).Take(Pasta.MaxArquivos + 1).ToList();
            }
            catch (Exception ex)
            {
                Dispatcher.InvokeAsync(() => Enviar(new { tipo = "pastaFim", id, erro = $"Não foi possível ler a pasta: {ex.Message}" }));
                return;
            }
            var limitado = arquivos.Count > Pasta.MaxArquivos;
            if (limitado) arquivos.RemoveAt(arquivos.Count - 1);
            arquivos.Sort(StringComparer.CurrentCultureIgnoreCase);
            Dispatcher.InvokeAsync(() =>
            {
                if (id != _seqPasta) return;
                foreach (var a in arquivos) _arquivosListados.Add(a);
                _pendentesPasta = (id, pasta, arquivos, limitado);
                Enviar(new { tipo = "pastaTotal", id, total = arquivos.Count });
                var naoCarregados = arquivos.Skip(Pasta.PrimeiroLote).ToList();
                LerMaisDaPasta(id, Pasta.PrimeiroLote);
                if (naoCarregados.Count > 0) ProcurarEventosDaPasta(id, pasta, naoCarregados);
            });
        });
    }

    private CancellationTokenSource? _eventosPasta;

    /// <summary>Eventos entre os XMLs não carregados: a página os liga às notas sem mostrá-los como linhas.</summary>
    private void ProcurarEventosDaPasta(int id, string pasta, List<string> arquivos)
    {
        _eventosPasta?.Cancel();
        var cancelar = _eventosPasta = new CancellationTokenSource();
        Enviar(new { tipo = "pastaEventosInicio", id, arquivos = arquivos.Count });
        Task.Run(() =>
        {
            var inicio = Environment.TickCount64;
            var n = Pasta.ProcurarEventos(arquivos, pasta,
                lote => Dispatcher.InvokeAsync(() => { if (!cancelar.IsCancellationRequested) Enviar(new { tipo = "pastaEventosLote", id, linhas = lote }); }),
                cancelar.Token);
            Dispatcher.InvokeAsync(() =>
            {
                if (cancelar.IsCancellationRequested) return;
                Enviar(new { tipo = "pastaEventosFim", id, eventos = n, ms = Environment.TickCount64 - inicio });
            });
        });
    }

    /// <summary>
    /// Busca da aba Pasta nos XMLs ainda não carregados: os que têm o texto são carregados (e aparecem na tabela já filtrada).
    /// </summary>
    private void BuscarNaPasta(int id, string texto)
    {
        if (_pendentesPasta is not { } p || p.id != id || p.arquivos.Count == 0 || string.IsNullOrWhiteSpace(texto)) return;
        var candidatos = p.arquivos.ToList();
        _leituraPasta?.Cancel();
        var cancelar = _leituraPasta = new CancellationTokenSource();
        Enviar(new { tipo = "pastaBuscando", id, arquivos = candidatos.Count });
        Task.Run(() =>
        {
            var achados = Pasta.Buscar(candidatos, p.pasta, texto, Pasta.MaxAchadosBusca + 1, cancelar.Token);
            Dispatcher.InvokeAsync(() =>
            {
                if (cancelar.IsCancellationRequested || _pendentesPasta?.id != id) return;
                var limitado = achados.Count > Pasta.MaxAchadosBusca;
                if (limitado) achados.RemoveAt(achados.Count - 1);
                Enviar(new { tipo = "pastaBuscaFim", id, texto, achados = achados.Count, limitado });
                if (achados.Count > 0) LerDaPasta(id, achados);
                else Enviar(new { tipo = "pastaFim", id, restantes = p.arquivos.Count });
            });
        });
    }

    private void LerMaisDaPasta(int id, int quantos)
    {
        if (_pendentesPasta is not { } p || p.id != id || p.arquivos.Count == 0) return;
        LerDaPasta(id, p.arquivos.Take(quantos).ToList());
    }

    /// <summary>Lê estes arquivos pendentes da pasta (tirando-os da fila) e manda as linhas para a página.</summary>
    private void LerDaPasta(int id, List<string> agora)
    {
        if (_pendentesPasta is not { } p || p.id != id) return;
        var tirar = new HashSet<string>(agora, StringComparer.OrdinalIgnoreCase);
        p.arquivos.RemoveAll(tirar.Contains);
        var restantes = p.arquivos.Count;
        _leituraPasta?.Cancel();
        var cancelar = _leituraPasta = new CancellationTokenSource();
        Enviar(new { tipo = "pastaLendo", id, quantos = agora.Count });

        Task.Run(() =>
        {
            var inicio = Environment.TickCount64;
            Pasta.Ler(agora, p.pasta, lote => Dispatcher.InvokeAsync(() => Enviar(new { tipo = "pastaLote", id, linhas = lote })), cancelar.Token);
            var ms = Environment.TickCount64 - inicio;
            Dispatcher.InvokeAsync(() => Enviar(new
            {
                tipo = "pastaFim", id, cancelado = cancelar.IsCancellationRequested, ms, restantes,
                erro = p.limitado && restantes == 0 ? $"A pasta tem mais de {Pasta.MaxArquivos:N0} XMLs; só os primeiros foram lidos." : null,
            }));
        });
    }

    private void ExportarPlanilha(JsonElement m)
    {
        var dlg = new SaveFileDialog
        {
            Filter = "Pasta de trabalho do Excel (*.xlsx)|*.xlsx",
            FileName = Texto(m, "nome") ?? "documentos.xlsx",
            DefaultExt = ".xlsx",
            AddExtension = true,
            Title = "Exportar para Excel",
        };
        if (PastaSugerida(Texto(m, "pasta")) is { } pasta && Directory.Exists(pasta)) dlg.InitialDirectory = pasta;
        if (dlg.ShowDialog(this) != true) return;
        var destino = dlg.FileName;

        // Lê tudo da mensagem agora (ela não vale depois deste método) e monta a planilha fora da interface.
        var colunas = m.GetProperty("colunas").EnumerateArray()
            .Select(c => new Planilha.Coluna(Texto(c, "titulo") ?? "", Texto(c, "tipo") ?? "texto",
                c.TryGetProperty("largura", out var l) && l.TryGetDouble(out var d) ? d : 14)).ToList();
        var linhas = m.GetProperty("linhas").EnumerateArray().Select(l => l.EnumerateArray().Select(v => (object?)v.Clone()).ToArray()).ToList();
        // NF-e/NFC-e da lista: os itens vão para a aba "Itens" (só arquivos que a leitura da pasta listou).
        var notas = m.TryGetProperty("itens", out var it) && it.ValueKind == JsonValueKind.Array
            ? it.EnumerateArray().Select(x => (arquivo: Texto(x, "arquivo") ?? "", situacao: Texto(x, "situacao")))
                .Where(x => _arquivosListados.Contains(x.arquivo)).ToList()
            : [];
        if (notas.Count > 50) Enviar(new { tipo = "aviso", texto = $"Montando a planilha com os itens de {notas.Count:N0} notas…" });

        Task.Run(() =>
        {
            try
            {
                var abas = new List<Planilha.Aba> { new("Documentos", colunas, linhas) };
                var itens = notas.SelectMany(n => ItensNota.Ler(n.arquivo, n.situacao)).ToList();
                if (itens.Count > 0) abas.Add(new("Itens", ItensNota.Colunas, itens));
                Planilha.Gravar(destino, abas);
                Dispatcher.InvokeAsync(() => Enviar(new { tipo = "planilhaSalva", caminho = destino, nome = Path.GetFileName(destino), itens = itens.Count }));
            }
            catch (Exception ex)
            {
                Dispatcher.InvokeAsync(() => Enviar(new { tipo = "erro", texto = $"Não foi possível gravar a planilha: {ex.Message}. Se ela estiver aberta no Excel, feche e tente de novo." }));
            }
        });
    }

    // ---------------- PDFs em lote ----------------
    private CancellationTokenSource? _lote;
    private TaskCompletionSource<bool>? _loteEspera;

    private CoreWebView2PrintSettings ConfiguracaoA4()
    {
        var cfg = Web.CoreWebView2.Environment.CreatePrintSettings();
        cfg.Orientation = CoreWebView2PrintOrientation.Portrait;
        cfg.PageWidth = 8.27;   // A4 em polegadas
        cfg.PageHeight = 11.69;
        cfg.MarginTop = cfg.MarginBottom = cfg.MarginLeft = cfg.MarginRight = 0.2;
        cfg.ShouldPrintBackgrounds = true;
        cfg.ShouldPrintHeaderAndFooter = false;
        return cfg;
    }

    /// <summary>
    /// Gera um PDF por XML da lista, numa pasta escolhida, mantendo as subpastas da origem.
    /// Cada documento é montado pela página (fora da tela) e impresso com as mesmas configurações do "Salvar PDF".
    /// PDFs que já existem no destino são mantidos.
    /// </summary>
    private async Task GerarPdfsAsync(JsonElement m)
    {
        if (_lote != null) return;   // já há um lote em andamento
        var itens = m.GetProperty("arquivos").EnumerateArray()
            .Select(a => (arquivo: Texto(a, "arquivo") ?? "", rel: Texto(a, "rel") ?? "",
                          marca: Texto(a, "marca")))
            .Where(a => _arquivosListados.Contains(a.arquivo))
            .ToList();
        if (itens.Count == 0) return;

        var dlg = new OpenFolderDialog { Title = $"Pasta onde salvar os {itens.Count} PDFs" };
        if (PastaSugerida(Texto(m, "pasta")) is { } origem && Directory.Exists(origem)) dlg.InitialDirectory = origem;
        if (dlg.ShowDialog(this) != true) return;
        var destino = dlg.FolderName;

        var cancelar = _lote = new CancellationTokenSource();
        var cfg = ConfiguracaoA4();
        int gerados = 0, existentes = 0, feitos = 0;
        var erros = new List<object>();
        Enviar(new { tipo = "loteInicio", total = itens.Count, pasta = destino });
        try
        {
            foreach (var (arquivo, rel, marca) in itens)
            {
                if (cancelar.IsCancellationRequested) break;
                var relPdf = Path.ChangeExtension(rel.Length > 0 ? rel : Path.GetFileName(arquivo), ".pdf");
                var saida = Path.GetFullPath(Path.Combine(destino, relPdf));
                // Nada de sair da pasta de destino (rel vem da página).
                var raiz = Path.TrimEndingDirectorySeparator(Path.GetFullPath(destino)) + Path.DirectorySeparatorChar;
                if (!saida.StartsWith(raiz, StringComparison.OrdinalIgnoreCase)) saida = Path.Combine(destino, Path.GetFileName(relPdf));
                try
                {
                    if (File.Exists(saida)) { existentes++; continue; }
                    var doc = LeitorDocumento.Carregar(arquivo);
                    _loteEspera = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
                    Enviar(new { tipo = "loteRender", documento = doc, marca });
                    var pronto = await Task.WhenAny(_loteEspera.Task, Task.Delay(20000)) == _loteEspera.Task && _loteEspera.Task.Result;
                    if (cancelar.IsCancellationRequested) break;
                    if (!pronto) { erros.Add(new { rel, erro = "não foi possível montar o documento" }); continue; }
                    Directory.CreateDirectory(Path.GetDirectoryName(saida)!);
                    if (await Web.CoreWebView2.PrintToPdfAsync(saida, cfg)) gerados++;
                    else erros.Add(new { rel, erro = "falha ao gravar o PDF" });
                }
                catch (Exception ex)
                {
                    erros.Add(new { rel, erro = ex.Message });
                }
                finally
                {
                    feitos++;
                    Enviar(new { tipo = "loteProgresso", feitos, total = itens.Count, atual = rel });
                }
            }
        }
        finally
        {
            _lote = null;
            _loteEspera = null;
            Enviar(new { tipo = "loteFim", gerados, existentes, erros, pasta = destino, cancelado = cancelar.IsCancellationRequested, total = itens.Count });
        }
    }

    /// <summary>Até quantos documentos o PDF único junta (todos ficam montados na página até a impressão).</summary>
    private const int MaxPdfUnico = 1000;

    /// <summary>Todos os documentos da lista num PDF só: monta um por um na mesma página e imprime uma vez no fim.</summary>
    private async Task GerarPdfUnicoAsync(JsonElement m)
    {
        if (_lote != null) return;
        var itens = m.GetProperty("arquivos").EnumerateArray()
            .Select(a => (arquivo: Texto(a, "arquivo") ?? "", rel: Texto(a, "rel") ?? "", marca: Texto(a, "marca")))
            .Where(a => _arquivosListados.Contains(a.arquivo))
            .ToList();
        if (itens.Count == 0) return;
        if (itens.Count > MaxPdfUnico)
        {
            Enviar(new { tipo = "erro", texto = $"São {itens.Count:N0} documentos: o PDF único junta até {MaxPdfUnico:N0}. Filtre a lista (por período, por exemplo) ou use \"Um PDF por documento\"." });
            return;
        }

        var dlg = new SaveFileDialog
        {
            Filter = "PDF (*.pdf)|*.pdf",
            FileName = Texto(m, "nome") ?? "documentos.pdf",
            DefaultExt = ".pdf",
            AddExtension = true,
            Title = $"Salvar os {itens.Count} documentos num PDF",
        };
        if (PastaSugerida(Texto(m, "pasta")) is { } origem && Directory.Exists(origem)) dlg.InitialDirectory = origem;
        if (dlg.ShowDialog(this) != true) return;
        var destino = dlg.FileName;

        var cancelar = _lote = new CancellationTokenSource();
        var erros = new List<object>();
        int montados = 0, feitos = 0;
        var ok = false;
        Enviar(new { tipo = "loteInicio", total = itens.Count, pasta = Path.GetDirectoryName(destino) });
        try
        {
            foreach (var (arquivo, rel, marca) in itens)
            {
                if (cancelar.IsCancellationRequested) break;
                try
                {
                    var doc = LeitorDocumento.Carregar(arquivo);
                    _loteEspera = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
                    Enviar(new { tipo = "loteAcrescentar", documento = doc, marca, primeiro = feitos == 0 });
                    var pronto = await Task.WhenAny(_loteEspera.Task, Task.Delay(20000)) == _loteEspera.Task && _loteEspera.Task.Result;
                    if (cancelar.IsCancellationRequested) break;
                    if (pronto) montados++;
                    else erros.Add(new { rel, erro = "não foi possível montar o documento" });
                }
                catch (Exception ex)
                {
                    erros.Add(new { rel, erro = ex.Message });
                }
                finally
                {
                    feitos++;
                    Enviar(new { tipo = "loteProgresso", feitos, total = itens.Count, atual = rel });
                }
            }

            if (!cancelar.IsCancellationRequested && montados > 0)
            {
                // Espera a página terminar o layout de tudo antes de imprimir.
                _loteEspera = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
                Enviar(new { tipo = "loteAntesDeGravar" });
                await Task.WhenAny(_loteEspera.Task, Task.Delay(30000));
                ok = !cancelar.IsCancellationRequested && await Web.CoreWebView2.PrintToPdfAsync(destino, ConfiguracaoA4());
            }
        }
        finally
        {
            _lote = null;
            _loteEspera = null;
            Enviar(new { tipo = "loteUnicoFim", ok, cancelado = cancelar.IsCancellationRequested, caminho = destino,
                         nome = Path.GetFileName(destino), documentos = montados, erros });
        }
    }

    private async Task SalvarPdfAsync(string? nomeSugerido, string? caminhoXml)
    {
        string destino;
        if (_exportarPara != null)
        {
            destino = _exportarPara;
        }
        else
        {
            var dlg = new SaveFileDialog
            {
                Filter = "PDF (*.pdf)|*.pdf",
                FileName = string.IsNullOrWhiteSpace(nomeSugerido) ? "documento.pdf" : nomeSugerido,
                DefaultExt = ".pdf",
                AddExtension = true,
                Title = "Salvar PDF",
            };
            var pasta = caminhoXml != null ? Path.GetDirectoryName(caminhoXml) : null;
            if (pasta != null && Directory.Exists(pasta)) dlg.InitialDirectory = pasta;
            if (dlg.ShowDialog(this) != true)
            {
                Enviar(new { tipo = "pdfCancelado" });
                return;
            }
            destino = dlg.FileName;
        }

        var cfg = ConfiguracaoA4();

        Diagnostico.Marcar("gerando PDF");
        var ok = await Web.CoreWebView2.PrintToPdfAsync(destino, cfg);
        Diagnostico.Marcar("PDF gerado");

        if (_exportarPara != null)
        {
            Encerrar(ok ? 0 : 4, ok ? null : "Falha ao gerar o PDF.");
            return;
        }
        Enviar(ok
            ? new { tipo = "pdfSalvo", caminho = destino, nome = Path.GetFileName(destino) }
            : new { tipo = "erro", texto = "Não foi possível gerar o PDF. Se ele estiver aberto em outro programa, feche e tente de novo." });
    }

    private void Encerrar(int codigo, string? erro)
    {
        if (erro != null) Console.Error.WriteLine(erro);
        Application.Current.Shutdown(codigo);
    }

    private void Enviar(object mensagem)
    {
        Web.CoreWebView2?.PostWebMessageAsJson(JsonSerializer.Serialize(mensagem));
    }

    private void TrazerParaFrente()
    {
        if (WindowState == WindowState.Minimized) WindowState = WindowState.Normal;
        Activate();
        Topmost = true;
        Topmost = false;
        Focus();
    }

    private static void AbrirLinkExterno(string uri)
    {
        if (uri.StartsWith("http://", StringComparison.OrdinalIgnoreCase) || uri.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
            Process.Start(new ProcessStartInfo(uri) { UseShellExecute = true });
    }

    private static string? Texto(JsonElement m, string nome) =>
        m.TryGetProperty(nome, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
}

