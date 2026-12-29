using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;

namespace StudyHub;

enum Step { Docker, Ollama, Containers, Interface }
enum StepState { Waiting, Running, Done, Skipped, Failed }

/// <summary>Une panne que la personne peut comprendre et corriger.</summary>
sealed class LaunchException : Exception
{
    public LaunchException(string message, string? link = null) : base(message) { Link = link; }
    public string? Link { get; }
}

/// <summary>Démarre et arrête ce dont StudyHub a besoin. Ne connaît rien de la fenêtre.</summary>
sealed class Launcher
{
    static readonly TimeSpan Short = TimeSpan.FromSeconds(15);
    static readonly string LocalAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
    /// <summary>Docker Desktop s'installe pour tout l'ordinateur, ou pour une seule personne.</summary>
    static readonly string[] DockerFolders =
    {
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Docker", "Docker"),
        Path.Combine(LocalAppData, "Programs", "DockerDesktop"),
    };

    readonly string project;
    string docker = "docker";
    bool dockerStartedHere;

    public Launcher(string project)
    {
        this.project = project;
        Directory.CreateDirectory(DataFolder);
        try { File.Delete(LogFile); } catch (IOException) { /* Ouvert ailleurs : on continue à la suite. */ }
    }

    /// <summary>Réglages et journal propres à cette application, hors du dossier du projet.</summary>
    public static string DataFolder => Path.Combine(LocalAppData, "StudyHub");
    public static string LogFile => Path.Combine(DataFolder, "demarrage.log");
    static string BuiltFile => Path.Combine(DataFolder, "construit.txt");

    public bool ContainersStarted { get; private set; }

    public event Action<Step, StepState, string>? Changed;
    public event Action<string>? Line;

    /// <summary>Lance tout, dans l'ordre, et rend l'adresse à afficher.</summary>
    public async Task<string> Start()
    {
        // Ollama met parfois plus d'une minute : il démarre à côté, sans retarder l'ouverture.
        var ollama = StartOllama();
        await StartDocker();
        await Configure();
        await StartContainers();
        var address = await WaitForInterface();
        _ = ollama;
        return address;
    }

    /// <summary>Arrête StudyHub, puis Docker Desktop si cette application l'a démarré et que rien d'autre ne s'en sert.</summary>
    public async Task Stop()
    {
        Log("Arrêt demandé.");
        var stopped = await Docker("compose stop", TimeSpan.FromMinutes(2));
        if (!stopped.Ok) throw new LaunchException("StudyHub ne s'est pas arrêté correctement.");
        ContainersStarted = false;
        if (!dockerStartedHere) return;
        var others = await Docker("ps -q", Short);
        if (others.Ok && others.Output.Trim() == "") await Docker("desktop stop", TimeSpan.FromMinutes(1));
    }

    async Task StartDocker()
    {
        Report(Step.Docker, StepState.Running, "Vérification…");
        docker = Commands.Find("docker.exe", DockerFolders.Select(f => Path.Combine(f, "resources", "bin", "docker.exe")).ToArray())
            ?? throw Fail(Step.Docker, "Docker Desktop n'est pas installé. Installe-le, puis réessaie.",
                "https://www.docker.com/products/docker-desktop/");

        if (!await DockerAnswers())
        {
            Report(Step.Docker, StepState.Running, "Ouverture de Docker Desktop…");
            await OpenDockerDesktop();
            var clock = Stopwatch.StartNew();
            while (!await DockerAnswers())
            {
                if (clock.Elapsed > TimeSpan.FromMinutes(5))
                    throw Fail(Step.Docker, "Docker Desktop ne répond pas après 5 minutes. Ouvre sa fenêtre : il attend peut-être une réponse de ta part.");
                Report(Step.Docker, StepState.Running, $"Docker Desktop démarre… {(int)clock.Elapsed.TotalSeconds} s");
                await Task.Delay(2000);
            }
        }
        Report(Step.Docker, StepState.Done, "Prêt");
    }

    async Task<bool> DockerAnswers() =>
        // « docker version » interroge le moteur : la commande échoue tant qu'il n'est pas prêt.
        (await Docker("version --format {{.Server.Version}}", Short)).Ok;

    async Task OpenDockerDesktop()
    {
        dockerStartedHere = true;
        // La commande récente démarre Docker sans quitter cette fenêtre. Les anciennes versions ne la connaissent pas.
        if ((await Docker("desktop start --detach", TimeSpan.FromSeconds(30))).Ok) return;
        var program = DockerFolders.Select(f => Path.Combine(f, "Docker Desktop.exe")).FirstOrDefault(File.Exists);
        if (program == null) throw Fail(Step.Docker, "Docker Desktop est introuvable. Ouvre-le toi-même, puis réessaie.");
        Process.Start(new ProcessStartInfo(program) { UseShellExecute = true });
    }

    async Task StartOllama()
    {
        const string address = "http://127.0.0.1:11434/api/version";
        try
        {
            Report(Step.Ollama, StepState.Running, "Vérification…");
            if (!await Commands.Answers(address))
            {
                // « ollama app.exe » est l'application avec son icône près de l'horloge. « hidden » n'ouvre pas sa fenêtre.
                var program = Commands.Find("ollama app.exe", Path.Combine(LocalAppData, "Programs", "Ollama", "ollama app.exe"));
                if (program == null)
                {
                    Report(Step.Ollama, StepState.Skipped, "Ollama n'est pas installé : StudyHub fonctionne, mais sans IA locale");
                    return;
                }
                Process.Start(new ProcessStartInfo(program, "hidden") { UseShellExecute = false });
                var clock = Stopwatch.StartNew();
                while (!await Commands.Answers(address))
                {
                    if (clock.Elapsed > TimeSpan.FromMinutes(5))
                    {
                        Report(Step.Ollama, StepState.Skipped, "Ollama ne répond pas : l'IA locale sera absente");
                        return;
                    }
                    Report(Step.Ollama, StepState.Running, "Démarre en arrière-plan…");
                    await Task.Delay(2000);
                }
            }
            Report(Step.Ollama, StepState.Done, "Prête");
        }
        catch (Exception e)
        {
            // L'IA est facultative : une panne d'Ollama n'empêche jamais d'ouvrir ses cours.
            Log(e.ToString());
            Report(Step.Ollama, StepState.Skipped, "Ollama n'a pas démarré : l'IA locale sera absente");
        }
    }

    /// <summary>Premier lancement : le script du projet crée le mot de passe de la base et propose un modèle d'IA.</summary>
    async Task Configure()
    {
        if (File.Exists(Path.Combine(project, ".env"))) return;
        Report(Step.Containers, StepState.Running, "Réponds aux questions de la fenêtre qui vient de s'ouvrir");
        var script = Path.Combine(project, "scripts", "demarrer.ps1");
        using var process = Process.Start(new ProcessStartInfo("powershell.exe",
            $"-NoProfile -ExecutionPolicy Bypass -File \"{script}\" -ConfigurationSeule") { UseShellExecute = false, WorkingDirectory = project });
        await Task.Run(() => process!.WaitForExit());
        if (!File.Exists(Path.Combine(project, ".env"))) throw Fail(Step.Containers, "La configuration n'est pas terminée. Réessaie.");
    }

    async Task StartContainers()
    {
        var sources = await Task.Run(Fingerprint);
        var build = !File.Exists(BuiltFile) || File.ReadAllText(BuiltFile) != sources;
        Report(Step.Containers, StepState.Running, build
            ? "Préparation de cette version. Cela peut prendre plusieurs minutes…"
            : "Démarrage de la base, du serveur et de l'interface…");
        ContainersStarted = true;
        var result = await Docker($"compose --progress plain up -d --wait{(build ? " --build" : "")}", TimeSpan.FromMinutes(45));
        if (!result.Ok)
        {
            throw Fail(Step.Containers, result.Output.Contains("port is already allocated") || result.Output.Contains("Ports are not available")
                ? "Un autre programme utilise déjà l'adresse de StudyHub. Ferme-le, ou change STUDYHUB_PORT dans le fichier .env."
                : "Les conteneurs n'ont pas démarré. Les détails disent pourquoi.");
        }
        if (build) File.WriteAllText(BuiltFile, sources);
        Report(Step.Containers, StepState.Done, "Prêts");
    }

    async Task<string> WaitForInterface()
    {
        Report(Step.Interface, StepState.Running, "Ouverture…");
        var port = Regex.Match(File.ReadAllText(Path.Combine(project, ".env")), @"(?m)^STUDYHUB_PORT=(\d+)");
        var number = port.Success ? port.Groups[1].Value : "8090";
        var clock = Stopwatch.StartNew();
        while (!await Commands.Answers($"http://127.0.0.1:{number}/"))
        {
            if (clock.Elapsed > TimeSpan.FromMinutes(1)) throw Fail(Step.Interface, "StudyHub a démarré, mais sa page ne répond pas.");
            await Task.Delay(500);
        }
        Report(Step.Interface, StepState.Done, "Prête");
        return $"http://localhost:{number}/";
    }

    /// <summary>
    /// Résumé des fichiers qui servent à construire StudyHub : nom, taille et date.
    /// S'il n'a pas changé depuis la dernière construction, le démarrage saute cette étape.
    /// </summary>
    string Fingerprint()
    {
        var ignored = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { "node_modules", "target", "dist", "pdfjs" };
        var text = new StringBuilder();
        void Add(FileInfo file) => text.Append(file.FullName).Append('|').Append(file.Length).Append('|').Append(file.LastWriteTimeUtc.Ticks).Append('\n');
        void Walk(DirectoryInfo folder)
        {
            foreach (var file in folder.GetFiles().OrderBy(f => f.Name, StringComparer.Ordinal)) Add(file);
            foreach (var child in folder.GetDirectories().Where(d => !ignored.Contains(d.Name)).OrderBy(d => d.Name, StringComparer.Ordinal)) Walk(child);
        }
        Add(new FileInfo(Path.Combine(project, "compose.yaml")));
        Walk(new DirectoryInfo(Path.Combine(project, "backend")));
        Walk(new DirectoryInfo(Path.Combine(project, "frontend")));
        using var sha = SHA256.Create();
        return BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(text.ToString())));
    }

    async Task<CommandResult> Docker(string arguments, TimeSpan timeout)
    {
        Log($"> docker {arguments}");
        var result = await Commands.Run(docker, arguments, project, timeout, Log);
        if (!result.Ok) Log($"(code {result.ExitCode}) {(result.ExitCode == -1 ? result.Output : "")}");
        return result;
    }

    LaunchException Fail(Step step, string message, string? link = null)
    {
        Report(step, StepState.Failed, "");
        Log(message);
        return new LaunchException(message, link);
    }

    void Report(Step step, StepState state, string text) => Changed?.Invoke(step, state, text);

    readonly object logLock = new();
    public void Log(string line)
    {
        lock (logLock)
        {
            try { File.AppendAllText(LogFile, $"{DateTime.Now:HH:mm:ss} {line}{Environment.NewLine}"); }
            catch (IOException) { /* Le journal est une aide : jamais une cause de panne. */ }
        }
        Line?.Invoke(line);
    }
}
