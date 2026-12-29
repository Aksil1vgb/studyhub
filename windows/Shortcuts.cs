using System;
using System.IO;
using System.Windows.Forms;

namespace StudyHub;

/// <summary>Pose l'icône sur le bureau et dans le menu Démarrer, une seule fois.</summary>
static class Shortcuts
{
    public static void CreateOnce()
    {
        try
        {
            // L'emplacement est retenu : une icône supprimée ne revient pas, un dossier déplacé donne une icône à jour.
            var marker = Path.Combine(Launcher.DataFolder, "raccourci.txt");
            if (File.Exists(marker) && File.ReadAllText(marker) == Application.ExecutablePath) return;
            Create(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory));
            Create(Environment.GetFolderPath(Environment.SpecialFolder.Programs));
            File.WriteAllText(marker, Application.ExecutablePath);
        }
        catch (Exception) { /* Sans icône, l'application marche quand même. */ }
    }

    static void Create(string folder)
    {
        // Windows Script Host sait écrire un fichier .lnk, sans bibliothèque de plus.
        dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"))!;
        dynamic link = shell.CreateShortcut(Path.Combine(folder, "StudyHub.lnk"));
        link.TargetPath = Application.ExecutablePath;
        link.WorkingDirectory = Path.GetDirectoryName(Application.ExecutablePath);
        link.Description = "Ouvrir StudyHub";
        link.Save();
    }
}
