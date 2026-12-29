using System;
using System.Diagnostics;
using System.IO;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace StudyHub;

/// <summary>Affiche StudyHub avec WebView2, le moteur d'Edge présent dans Windows.</summary>
static class Browser
{
    public static async Task<Control> Open(Control parent, string address, Action<bool> onFullScreen, Action<string> onTitle)
    {
        var view = new WebView2 { Dock = DockStyle.Fill, Visible = false };
        try
        {
            parent.Controls.Add(view);
            var environment = await CoreWebView2Environment.CreateAsync(null, Path.Combine(Launcher.DataFolder, "navigateur"));
            await view.EnsureCoreWebView2Async(environment);
        }
        catch
        {
            parent.Controls.Remove(view);
            view.Dispose();
            throw;
        }

        var home = new Uri(address);
        var core = view.CoreWebView2;
        core.Settings.IsStatusBarEnabled = false;
        // Cette fenêtre ne montre que StudyHub. Tout autre site s'ouvre dans le navigateur habituel.
        core.NewWindowRequested += (_, e) => { e.Handled = true; OpenOutside(e.Uri); };
        core.NavigationStarting += (_, e) =>
        {
            if (Uri.TryCreate(e.Uri, UriKind.Absolute, out var target) && target.Scheme.StartsWith("http") && target.Authority != home.Authority)
            {
                e.Cancel = true;
                OpenOutside(e.Uri);
            }
        };
        core.ContainsFullScreenElementChanged += (_, _) => onFullScreen(core.ContainsFullScreenElement);
        core.DocumentTitleChanged += (_, _) => onTitle(core.DocumentTitle);
        view.Source = home;
        view.Visible = true;
        view.BringToFront();
        view.Focus();
        return view;
    }

    /// <summary>Seulement des adresses web : jamais un fichier ni un programme demandé par une page.</summary>
    public static void OpenOutside(string address)
    {
        if (Uri.TryCreate(address, UriKind.Absolute, out var uri) && (uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeHttps))
            Process.Start(new ProcessStartInfo(uri.AbsoluteUri) { UseShellExecute = true });
    }
}
