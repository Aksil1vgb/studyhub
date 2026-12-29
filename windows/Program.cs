using System;
using System.IO;
using System.Threading;
using System.Windows.Forms;

namespace StudyHub;

static class Program
{
    [STAThread]
    static void Main()
    {
        // Un second clic sur l'icône ramène la fenêtre déjà ouverte au lieu de tout relancer.
        using var single = new Mutex(true, @"Local\StudyHub.Application", out var first);
        using var show = new EventWaitHandle(false, EventResetMode.AutoReset, @"Local\StudyHub.Afficher");
        if (!first)
        {
            show.Set();
            return;
        }

        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);

        var folder = FindProject(AppDomain.CurrentDomain.BaseDirectory);
        if (folder == null)
        {
            MessageBox.Show("Le dossier de StudyHub est introuvable. Laisse le dossier « application » à l'intérieur du dossier StudyHub.",
                "StudyHub", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return;
        }

        var window = new MainWindow(new Launcher(folder));
        var wait = ThreadPool.RegisterWaitForSingleObject(show, (_, _) => window.BringBack(), null, Timeout.Infinite, false);
        Application.Run(window);
        wait.Unregister(null);
    }

    /// <summary>Remonte depuis l'application jusqu'au dossier qui contient le compose.yaml de StudyHub.</summary>
    static string? FindProject(string start)
    {
        for (var folder = new DirectoryInfo(start); folder != null; folder = folder.Parent)
        {
            var compose = Path.Combine(folder.FullName, "compose.yaml");
            if (File.Exists(compose) && File.ReadAllText(compose).Contains("name: studyhub")) return folder.FullName;
        }
        return null;
    }
}
