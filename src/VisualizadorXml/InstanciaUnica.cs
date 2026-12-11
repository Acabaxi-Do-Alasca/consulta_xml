using System.IO;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Text;

namespace VisualizadorXml;

/// <summary>
/// Garante uma única janela: abrir outro XML pelo Explorer manda o caminho para a
/// janela que já está aberta, que cria uma nova aba.
/// </summary>
internal static class InstanciaUnica
{
    private static readonly string Sufixo = Environment.UserName.Replace('\\', '_');
    public static readonly string NomeMutex = $"VisualizadorXml.Instancia.{Sufixo}";
    private static readonly string NomePipe = $"VisualizadorXml.Pipe.{Sufixo}";

    [DllImport("user32.dll")]
    private static extern bool AllowSetForegroundWindow(int dwProcessId);

    public static bool Enviar(string[] caminhos)
    {
        try
        {
            AllowSetForegroundWindow(-1); // deixa a janela existente vir para frente
            using var cliente = new NamedPipeClientStream(".", NomePipe, PipeDirection.Out);
            cliente.Connect(3000);
            using var escritor = new StreamWriter(cliente, new UTF8Encoding(false));
            escritor.Write(string.Join("\n", caminhos));
            escritor.Flush();
            return true;
        }
        catch
        {
            return false;
        }
    }

    public static void Escutar(Action<string[]> aoReceber)
    {
        var thread = new Thread(() =>
        {
            while (true)
            {
                try
                {
                    using var servidor = new NamedPipeServerStream(NomePipe, PipeDirection.In, 1);
                    servidor.WaitForConnection();
                    using var leitor = new StreamReader(servidor, Encoding.UTF8);
                    var texto = leitor.ReadToEnd();
                    var caminhos = texto.Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
                    aoReceber(caminhos);
                }
                catch
                {
                    Thread.Sleep(250);
                }
            }
        })
        { IsBackground = true, Name = "InstanciaUnica" };
        thread.Start();
    }
}
