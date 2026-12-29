using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace StudyHub;

/// <summary>La fenêtre : d'abord l'avancement du démarrage, puis StudyHub.</summary>
sealed class MainWindow : Form
{
    // Couleurs du thème clair de l'interface (frontend/src/index.css).
    static readonly Color Ink = ColorTranslator.FromHtml("#17213a");
    static readonly Color Soft = ColorTranslator.FromHtml("#55617c");
    static readonly Color Panel = ColorTranslator.FromHtml("#f2f5fb");
    static readonly Color Primary = ColorTranslator.FromHtml("#2743a6");
    static readonly Color Danger = ColorTranslator.FromHtml("#b3223f");
    static readonly Color Success = ColorTranslator.FromHtml("#1c6b43");

    static readonly Dictionary<Step, string> Names = new()
    {
        [Step.Docker] = "Docker Desktop",
        [Step.Ollama] = "IA locale (Ollama)",
        [Step.Containers] = "Base de données et serveur",
        [Step.Interface] = "Interface",
    };

    readonly Launcher launcher;
    readonly TableLayoutPanel screen;
    readonly Label title = MakeLabel(20, Ink, FontStyle.Bold);
    readonly Label message = MakeLabel(10.5f, Soft);
    readonly Dictionary<Step, (Label Mark, Label State)> rows = new();
    readonly TextBox details;
    readonly FlowLayoutPanel buttons;
    readonly Button retry, link, showDetails;
    string? linkAddress;
    Control? view;
    bool running, stopping, canClose;

    public MainWindow(Launcher launcher)
    {
        this.launcher = launcher;
        Text = "StudyHub";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        Font = new Font("Segoe UI", 10);
        AutoScaleDimensions = new SizeF(96, 96);
        AutoScaleMode = AutoScaleMode.Dpi;
        BackColor = Color.White;
        ClientSize = new Size(1200, 780);
        MinimumSize = new Size(640, 520);
        StartPosition = FormStartPosition.CenterScreen;

        retry = MakeButton("Réessayer", true, (_, _) => _ = Launch());
        link = MakeButton("Ouvrir la page de Docker", false, (_, _) => OpenAddress(linkAddress));
        showDetails = MakeButton("Voir les détails", false, (_, _) => ToggleDetails());
        buttons = new FlowLayoutPanel { AutoSize = true, Margin = new Padding(0, 16, 0, 12) };
        buttons.Controls.AddRange(new Control[] { retry, link, showDetails });
        details = new TextBox
        {
            Multiline = true, ReadOnly = true, ScrollBars = ScrollBars.Vertical, Dock = DockStyle.Fill, Visible = false,
            BackColor = Panel, ForeColor = Ink, BorderStyle = BorderStyle.None, Font = new Font("Consolas", 9),
            AccessibleName = "Détails du démarrage",
        };

        screen = new TableLayoutPanel { Dock = DockStyle.Fill, Padding = new Padding(56, 48, 56, 32), ColumnCount = 1 };
        screen.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
        message.Margin = new Padding(0, 6, 0, 24);
        AddRow(title);
        AddRow(message);
        AddRow(MakeSteps());
        AddRow(buttons);
        screen.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        screen.Controls.Add(details);
        Controls.Add(screen);

        launcher.Changed += (step, state, text) => OnWindow(() => ShowStep(step, state, text));
        launcher.Line += line => OnWindow(() => details.AppendText(line + Environment.NewLine));
        Shown += async (_, _) => { Shortcuts.CreateOnce(); await Launch(); };
    }

    async Task Launch()
    {
        if (running) return;
        running = true;
        title.Text = "StudyHub démarre";
        message.ForeColor = Soft;
        message.Text = "Après un redémarrage de l'ordinateur, compte une à trois minutes.";
        retry.Visible = link.Visible = false;
        foreach (var step in rows.Keys) ShowStep(step, StepState.Waiting, "");
        try
        {
            await OpenView(await launcher.Start());
        }
        catch (LaunchException e)
        {
            ShowFailure(e.Message, e.Link);
        }
        catch (Exception e)
        {
            launcher.Log(e.ToString());
            ShowFailure("Une erreur imprévue a arrêté le démarrage. Les détails disent laquelle.", null);
        }
        finally { running = false; }
    }

    async Task OpenView(string address)
    {
        try
        {
            view = await Browser.Open(this, address, FullScreen, t => Text = string.IsNullOrEmpty(t) ? "StudyHub" : t);
            screen.Visible = false;
        }
        catch (Exception e)
        {
            // Sans WebView2, StudyHub marche quand même : il s'ouvre dans le navigateur habituel.
            launcher.Log(e.ToString());
            title.Text = "StudyHub est prêt";
            message.Text = "Il s'est ouvert dans ton navigateur, car WebView2 n'a pas démarré. Garde cette fenêtre : la fermer permet d'arrêter StudyHub.";
            linkAddress = address;
            link.Text = "Ouvrir StudyHub";
            link.Visible = true;
            try { OpenAddress(address); }
            catch (Exception failure)
            {
                launcher.Log(failure.ToString());
                message.Text = $"Ouvre {address} dans ton navigateur. Garde cette fenêtre : la fermer permet d'arrêter StudyHub.";
            }
        }
    }

    // Dans une méthode à part : la classe Browser ne se charge que si WebView2 est présent.
    static void OpenAddress(string? address)
    {
        if (address != null) Process.Start(new ProcessStartInfo(address) { UseShellExecute = true });
    }

    void ShowFailure(string text, string? address)
    {
        title.Text = "StudyHub n'a pas démarré";
        message.ForeColor = Danger;
        message.Text = text;
        retry.Visible = true;
        linkAddress = address;
        link.Visible = address != null;
        retry.Focus();
    }

    protected override async void OnFormClosing(FormClosingEventArgs e)
    {
        base.OnFormClosing(e);
        // Windows s'éteint, tout est déjà arrêté, ou aucun conteneur n'a démarré : rien à demander.
        if (canClose || (!launcher.ContainersStarted && !stopping) || e.CloseReason != CloseReason.UserClosing) return;
        if (stopping) { e.Cancel = true; return; }

        e.Cancel = true;
        var choice = AskClose();
        if (choice == DialogResult.Cancel) return;
        if (choice == DialogResult.Yes && !await StopAll()) return;
        canClose = true;
        Close();
    }

    async Task<bool> StopAll()
    {
        stopping = true;
        FullScreen(false);
        if (view != null) view.Visible = false;
        screen.Visible = true;
        title.Text = "StudyHub s'arrête";
        message.ForeColor = Soft;
        message.Text = "Tes cours et ta progression sont conservés.";
        retry.Visible = link.Visible = false;
        try
        {
            await launcher.Stop();
            return true;
        }
        catch (Exception e)
        {
            launcher.Log(e.ToString());
            message.ForeColor = Danger;
            message.Text = "L'arrêt a échoué. Tu peux fermer cette fenêtre : StudyHub continue de tourner. Les détails disent pourquoi.";
            canClose = true;
            return false;
        }
        finally { stopping = false; }
    }

    DialogResult AskClose()
    {
        using var dialog = new Form
        {
            Text = "Fermer StudyHub", Font = Font, BackColor = Color.White, ClientSize = new Size(480, 250),
            AutoScaleDimensions = new SizeF(96, 96), AutoScaleMode = AutoScaleMode.Dpi,
            FormBorderStyle = FormBorderStyle.FixedDialog, MaximizeBox = false, MinimizeBox = false, ShowInTaskbar = false,
            StartPosition = FormStartPosition.CenterParent,
        };
        var stop = MakeButton("Tout arrêter", true, (_, _) => { });
        stop.DialogResult = DialogResult.Yes;
        var keep = MakeButton("Laisser tourner", false, (_, _) => { });
        keep.DialogResult = DialogResult.No;
        var cancel = MakeButton("Annuler", false, (_, _) => { });
        cancel.DialogResult = DialogResult.Cancel;
        var text = MakeLabel(10, Ink);
        text.MaximumSize = new Size(432, 0);
        text.Text = "Tout arrêter éteint StudyHub, et aussi Docker Desktop si cette fenêtre l'a ouvert. Une lecture de document en cours est interrompue. Ollama reste ouvert près de l'horloge.\n\n"
            + "Laisser tourner garde StudyHub prêt : la prochaine ouverture sera presque immédiate.";
        var row = new FlowLayoutPanel { AutoSize = true, Margin = new Padding(0, 20, 0, 0), WrapContents = false };
        row.Controls.AddRange(new Control[] { stop, keep, cancel });
        var layout = new FlowLayoutPanel { Dock = DockStyle.Fill, FlowDirection = FlowDirection.TopDown, Padding = new Padding(24), WrapContents = false };
        layout.Controls.AddRange(new Control[] { text, row });
        dialog.Controls.Add(layout);
        dialog.AcceptButton = stop;
        dialog.CancelButton = cancel;
        return dialog.ShowDialog(this);
    }

    FormWindowState before = FormWindowState.Normal;

    /// <summary>Le diaporama demande le plein écran : la page ne peut pas agrandir la fenêtre elle-même.</summary>
    void FullScreen(bool on)
    {
        if (on == (FormBorderStyle == FormBorderStyle.None)) return;
        if (on)
        {
            before = WindowState;
            // Une fenêtre déjà agrandie doit d'abord être réduite, sinon la barre des tâches reste visible.
            WindowState = FormWindowState.Normal;
            FormBorderStyle = FormBorderStyle.None;
            WindowState = FormWindowState.Maximized;
        }
        else
        {
            FormBorderStyle = FormBorderStyle.Sizable;
            WindowState = before;
        }
    }

    public void BringBack() => OnWindow(() =>
    {
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        Activate();
    });

    void OnWindow(Action action)
    {
        if (IsDisposed || !IsHandleCreated) return;
        try { BeginInvoke(action); } catch (InvalidOperationException) { /* La fenêtre vient de se fermer. */ }
    }

    void ShowStep(Step step, StepState state, string text)
    {
        var (mark, label) = rows[step];
        (mark.Text, mark.ForeColor) = state switch
        {
            StepState.Running => ("…", Primary),
            StepState.Done => ("✓", Success),
            StepState.Skipped => ("–", Soft),
            StepState.Failed => ("✕", Danger),
            _ => ("○", Soft),
        };
        label.Text = state switch { StepState.Waiting => "En attente", StepState.Failed => "Échec", _ => text };
    }

    TableLayoutPanel MakeSteps()
    {
        var table = new TableLayoutPanel { AutoSize = true, Dock = DockStyle.Top, ColumnCount = 3, BackColor = Panel, Padding = new Padding(16, 12, 16, 12) };
        table.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
        table.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
        table.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
        foreach (var pair in Names)
        {
            var mark = MakeLabel(11, Soft, FontStyle.Bold);
            var name = MakeLabel(10.5f, Ink, FontStyle.Bold);
            var state = MakeLabel(10.5f, Soft);
            name.Text = pair.Value;
            mark.Margin = new Padding(0, 8, 8, 8);
            name.Margin = new Padding(0, 8, 24, 8);
            state.Margin = new Padding(0, 8, 0, 8);
            table.Controls.Add(mark);
            table.Controls.Add(name);
            table.Controls.Add(state);
            rows[pair.Key] = (mark, state);
        }
        return table;
    }

    void ToggleDetails()
    {
        details.Visible = !details.Visible;
        showDetails.Text = details.Visible ? "Masquer les détails" : "Voir les détails";
    }

    void AddRow(Control control)
    {
        screen.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        screen.Controls.Add(control);
    }

    static Label MakeLabel(float size, Color color, FontStyle style = FontStyle.Regular) =>
        new() { AutoSize = true, ForeColor = color, Font = new Font("Segoe UI", size, style), Margin = Padding.Empty, UseMnemonic = false };

    static Button MakeButton(string text, bool primary, EventHandler onClick)
    {
        var button = new Button
        {
            Text = text, AutoSize = true, FlatStyle = FlatStyle.Flat, Padding = new Padding(10, 4, 10, 4), Margin = new Padding(0, 0, 8, 0),
            BackColor = primary ? Primary : Color.White, ForeColor = primary ? Color.White : Ink,
        };
        button.FlatAppearance.BorderColor = primary ? Primary : ColorTranslator.FromHtml("#8290ad");
        button.Click += onClick;
        return button;
    }
}
