using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Text;
using System.Threading.Tasks;

namespace StudyHub;

sealed class CommandResult
{
    public CommandResult(int exitCode, string output) { ExitCode = exitCode; Output = output; }
    public int ExitCode { get; }
    public string Output { get; }
    public bool Ok => ExitCode == 0;
}

/// <summary>Lance des programmes sans fenêtre noire, et interroge des adresses locales.</summary>
static class Commands
{
    /// <summary>Attend la fin du programme. Au bout du délai, il est arrêté et le résultat est un échec.</summary>
    public static async Task<CommandResult> Run(string file, string arguments, string folder, TimeSpan timeout, Action<string>? onLine = null)
    {
        var output = new StringBuilder();
        var exited = new TaskCompletionSource<bool>();
        void Read(object sender, DataReceivedEventArgs e)
        {
            if (e.Data == null) return;
            lock (output) output.AppendLine(e.Data);
            onLine?.Invoke(e.Data);
        }

        using var process = new Process
        {
            EnableRaisingEvents = true,
            StartInfo = new ProcessStartInfo(file, arguments)
            {
                WorkingDirectory = folder, UseShellExecute = false, CreateNoWindow = true,
                RedirectStandardOutput = true, RedirectStandardError = true,
                StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8,
            },
        };
        process.OutputDataReceived += Read;
        process.ErrorDataReceived += Read;
        process.Exited += (_, _) => exited.TrySetResult(true);
        process.Start();
        process.BeginOutputReadLine();
        process.BeginErrorReadLine();

        if (await Task.WhenAny(exited.Task, Task.Delay(timeout)) != exited.Task)
        {
            try { process.Kill(); } catch (InvalidOperationException) { /* Terminé entre-temps. */ }
            return new CommandResult(-1, "Pas de réponse dans le délai prévu.");
        }
        // Laisse arriver les dernières lignes. Un programme resté en arrière-plan peut garder la sortie ouverte.
        await Task.Run(() => process.WaitForExit(2000));
        lock (output) return new CommandResult(process.ExitCode, output.ToString());
    }

    public static async Task<bool> Answers(string address)
    {
        try
        {
            var request = WebRequest.CreateHttp(address);
            request.Proxy = null;
            var response = request.GetResponseAsync();
            if (await Task.WhenAny(response, Task.Delay(3000)) != response)
            {
                request.Abort();
                _ = response.ContinueWith(t => t.Exception);
                return false;
            }
            using var answer = (HttpWebResponse)await response;
            return answer.StatusCode == HttpStatusCode.OK;
        }
        catch (WebException) { return false; }
    }

    /// <summary>Premier chemin qui existe : d'abord dans le PATH, puis aux emplacements habituels.</summary>
    public static string? Find(string name, params string[] usual)
    {
        var candidates = new List<string>();
        foreach (var folder in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(Path.PathSeparator))
        {
            try { candidates.Add(Path.Combine(folder.Trim('"'), name)); }
            catch (ArgumentException) { /* Entrée mal écrite dans le PATH. */ }
        }
        candidates.AddRange(usual);
        return candidates.Find(File.Exists);
    }
}
