//  window.c : partie implantation du module window.
//
//  Le démarrage et l'arrêt durent : ils se déroulent dans un autre fil
//    d'exécution, pour que la fenêtre réponde toujours. Seul le fil de la
//    fenêtre touche à son contenu ; l'autre lui envoie des messages.

#include <stdlib.h>
#include <windows.h>
#include <commctrl.h>
#include <shellapi.h>
#include "launcher.h"
#include "webview.h"
#include "window.h"
#include "wstr.h"

#define CLASS_NAME L"StudyHub.Fenetre"
#define TITLE L"StudyHub"

//  Messages propres au module. Les chaines transmises sont allouées
//    dynamiquement par l'expéditeur et libérées par le destinataire.
//  - WM_STEP : wparam mémorise une étape et son état, lparam son texte ;
//  - WM_LINE : lparam est une ligne du journal ;
//  - WM_STARTED, WM_STOPPED : fin du démarrage ou de l'arrêt, wparam est nul en
//      cas de succès ;
//  - WM_SHOW : une autre exécution du programme demande la fenêtre.
#define WM_STEP (WM_APP + 1)
#define WM_LINE (WM_APP + 2)
#define WM_STARTED (WM_APP + 3)
#define WM_STOPPED (WM_APP + 4)
#define WM_SHOW (WM_APP + 5)

//  Couleurs du thème clair de l'interface (frontend/src/index.css).
#define COLOR_INK RGB(0x17, 0x21, 0x3a)
#define COLOR_SOFT RGB(0x55, 0x61, 0x7c)
#define COLOR_PAGE RGB(0xff, 0xff, 0xff)
#define COLOR_PANEL RGB(0xf2, 0xf5, 0xfb)
#define COLOR_PRIMARY RGB(0x27, 0x43, 0xa6)
#define COLOR_DANGER RGB(0xb3, 0x22, 0x3f)
#define COLOR_SUCCESS RGB(0x1c, 0x6b, 0x43)

//  Dimensions en pixels pour un écran de 96 points par pouce.
#define WIDTH 1200
#define HEIGHT 800
#define WIDTH_MIN 640
#define HEIGHT_MIN 540
#define MARGIN 56
#define ROW_HEIGHT 34
#define BUTTON_HEIGHT 34

//  Boutons de la fenêtre, puis de la question de fermeture.
enum {
  ID_RETRY = 100,
  ID_LINK,
  ID_DETAILS,
  ID_STOP,
  ID_KEEP,
};

//  struct window : textes, boutons et journal sont des fenêtres filles. Le
//    composant thread est le fil d'exécution du démarrage ou de l'arrêt en
//    cours, ou un pointeur nul. Le composant link est l'adresse ouverte par le
//    bouton correspondant. Le composant messagecolor est la couleur du message.
//  - browsing vaut true si StudyHub est affiché dans la fenêtre ;
//  - leaving vaut true si la fenêtre, cachée, doit se fermer dès la fin du
//      démarrage ;
//  - stopping vaut true pendant l'arrêt ;
//  - unlocked vaut true si la fenêtre se ferme désormais sans question ;
//  - focus est le bouton qui avait le clavier quand la fenêtre l'a perdu ;
//  - placement mémorise la place de la fenêtre pendant le plein écran.
struct window {
  HWND self;
  HWND title;
  HWND message;
  HWND marks[LAUNCHER_NSTEPS];
  HWND names[LAUNCHER_NSTEPS];
  HWND states[LAUNCHER_NSTEPS];
  HWND retry;
  HWND linkbutton;
  HWND details;
  HWND journal;
  HFONT fonttitle;
  HFONT fonttext;
  HFONT fontbold;
  HFONT fontcode;
  HBRUSH page;
  HBRUSH panel;
  COLORREF messagecolor;
  COLORREF markcolors[LAUNCHER_NSTEPS];
  const wchar_t *link;
  HANDLE thread;
  bool browsing;
  bool leaving;
  bool stopping;
  bool unlocked;
  bool fullscreen;
  HWND focus;
  WINDOWPLACEMENT placement;
  wchar_t *browserdata;
  launcher *launcher;
  webview *webview;
};

static const wchar_t * const step_names[LAUNCHER_NSTEPS] = {
  [LAUNCHER_DOCKER] = L"Docker Desktop",
  [LAUNCHER_OLLAMA] = L"IA locale (Ollama)",
  [LAUNCHER_CONTAINERS] = L"Base de données et serveur",
  [LAUNCHER_INTERFACE] = L"Interface",
};

//- AFFICHAGE -v---v---v---v---v---v---v---v---v---v---v---v---v---v---v---v---v

//  window__scale : convertit n pixels à 96 points par pouce en pixels de
//    l'écran où se trouve la fenêtre.
static int window__scale(const window *w, int n) {
  return MulDiv(n, (int) GetDpiForWindow(w->self), 96);
}

static HFONT window__font(const window *w, int halfpoints, int weight,
    const wchar_t *name) {
  return CreateFontW(-MulDiv(halfpoints, (int) GetDpiForWindow(w->self), 144),
      0, 0, 0, weight, FALSE, FALSE, FALSE, DEFAULT_CHARSET,
      OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY,
      DEFAULT_PITCH, name);
}

static void window__set_font(HWND child, HFONT font) {
  SendMessageW(child, WM_SETFONT, (WPARAM) font, TRUE);
}

static void window__delete_fonts(window *w) {
  DeleteObject(w->fonttitle);
  DeleteObject(w->fonttext);
  DeleteObject(w->fontbold);
  DeleteObject(w->fontcode);
}

//  window__create_fonts : crée les polices à la taille de l'écran et les
//    associe aux fenêtres filles.
static void window__create_fonts(window *w) {
  w->fonttitle = window__font(w, 40, FW_SEMIBOLD, L"Segoe UI");
  w->fonttext = window__font(w, 21, FW_NORMAL, L"Segoe UI");
  w->fontbold = window__font(w, 21, FW_SEMIBOLD, L"Segoe UI");
  w->fontcode = window__font(w, 18, FW_NORMAL, L"Consolas");
  window__set_font(w->title, w->fonttitle);
  window__set_font(w->message, w->fonttext);
  for (size_t k = 0; k < LAUNCHER_NSTEPS; ++k) {
    window__set_font(w->marks[k], w->fontbold);
    window__set_font(w->names[k], w->fontbold);
    window__set_font(w->states[k], w->fonttext);
  }
  window__set_font(w->retry, w->fonttext);
  window__set_font(w->linkbutton, w->fonttext);
  window__set_font(w->details, w->fonttext);
  window__set_font(w->journal, w->fontcode);
}

//  window__panel : affecte à *rect le rectangle du fond des étapes.
static void window__panel(const window *w, RECT *rect) {
  GetClientRect(w->self, rect);
  rect->left += window__scale(w, MARGIN);
  rect->right -= window__scale(w, MARGIN);
  rect->top = window__scale(w, 172);
  rect->bottom = rect->top
      + window__scale(w, 24 + ROW_HEIGHT * LAUNCHER_NSTEPS);
}

//  window__is_shown : renvoie true ou false selon que la fenêtre child est
//    destinée ou non à être visible.
static bool window__is_shown(HWND child) {
  return (GetWindowLongPtrW(child, GWL_STYLE) & WS_VISIBLE) != 0;
}

//  window__layout : place les fenêtres filles.
static void window__layout(window *w) {
  RECT client;
  RECT panel;
  GetClientRect(w->self, &client);
  window__panel(w, &panel);
  int left = panel.left;
  int width = max(panel.right - panel.left, 0);
  MoveWindow(w->title, left, window__scale(w, 48), width, window__scale(w, 44),
      TRUE);
  MoveWindow(w->message, left, window__scale(w, 100), width,
      window__scale(w, 60), TRUE);
  int height = window__scale(w, ROW_HEIGHT);
  for (int k = 0; k < LAUNCHER_NSTEPS; ++k) {
    int top = panel.top + window__scale(w, 16) + k * height;
    MoveWindow(w->marks[k], left + window__scale(w, 16), top,
        window__scale(w, 24), window__scale(w, 26), TRUE);
    MoveWindow(w->names[k], left + window__scale(w, 44), top,
        window__scale(w, 210), window__scale(w, 26), TRUE);
    MoveWindow(w->states[k], left + window__scale(w, 262), top,
        max(width - window__scale(w, 278), 0), window__scale(w, 26), TRUE);
  }
  const HWND buttons[] = {
    w->retry, w->linkbutton, w->details,
  };
  const int widths[] = {
    120, 220, 180,
  };
  int x = left;
  int y = panel.bottom + window__scale(w, 20);
  for (size_t k = 0; k < sizeof buttons / sizeof *buttons; ++k) {
    if (window__is_shown(buttons[k])) {
      MoveWindow(buttons[k], x, y, window__scale(w, widths[k]),
          window__scale(w, BUTTON_HEIGHT), TRUE);
      x += window__scale(w, widths[k] + 10);
    }
  }
  y += window__scale(w, BUTTON_HEIGHT + 20);
  MoveWindow(w->journal, left, y, width,
      max(client.bottom - window__scale(w, 32) - y, 0), TRUE);
  InvalidateRect(w->self, nullptr, TRUE);
}

//  window__show : montre ou cache l'une des fenêtres filles.
static void window__show(HWND child, bool visible) {
  ShowWindow(child, visible ? SW_SHOW : SW_HIDE);
}

//  window__show_progress : montre ou cache tout ce qui décrit le démarrage. Les
//    boutons sont cachés, à l'exception de celui des détails.
static void window__show_progress(window *w, bool visible) {
  window__show(w->title, visible);
  window__show(w->message, visible);
  for (size_t k = 0; k < LAUNCHER_NSTEPS; ++k) {
    window__show(w->marks[k], visible);
    window__show(w->names[k], visible);
    window__show(w->states[k], visible);
  }
  window__show(w->retry, false);
  window__show(w->linkbutton, false);
  window__show(w->details, visible);
  if (!visible) {
    window__show(w->journal, false);
    SetWindowTextW(w->details, L"Voir les détails");
  }
  window__layout(w);
}

//  window__say : affiche le titre title et le message message, de couleur
//    color.
static void window__say(window *w, const wchar_t *title,
    const wchar_t *message, COLORREF color) {
  w->messagecolor = color;
  SetWindowTextW(w->title, title);
  SetWindowTextW(w->message, message);
  InvalidateRect(w->message, nullptr, TRUE);
}

//  window__offer_link : montre le bouton text, qui ouvre l'adresse link.
static void window__offer_link(window *w, const wchar_t *text,
    const wchar_t *link) {
  w->link = link;
  SetWindowTextW(w->linkbutton, text);
  window__show(w->linkbutton, true);
  window__layout(w);
}

//  window__set_step : affiche l'état state de l'étape step, décrit par text.
static void window__set_step(window *w, launcher_step step,
    launcher_state state, const wchar_t *text) {
  static const struct {
    const wchar_t *mark;
    COLORREF color;
  } looks[] = {
    [LAUNCHER_WAITING] = { L"○", COLOR_SOFT },
    [LAUNCHER_RUNNING] = { L"…", COLOR_PRIMARY },
    [LAUNCHER_DONE] = { L"✓", COLOR_SUCCESS },
    [LAUNCHER_SKIPPED] = { L"–", COLOR_SOFT },
    [LAUNCHER_FAILED] = { L"✕", COLOR_DANGER },
  };
  w->markcolors[step] = looks[state].color;
  SetWindowTextW(w->marks[step], looks[state].mark);
  SetWindowTextW(w->states[step], text);
}

//  window__append : ajoute la ligne line à la fin du journal affiché.
static void window__append(window *w, const wchar_t *line) {
  int n = GetWindowTextLengthW(w->journal);
  SendMessageW(w->journal, EM_SETSEL, (WPARAM) n, (LPARAM) n);
  SendMessageW(w->journal, EM_REPLACESEL, FALSE, (LPARAM) line);
}

//  window__set_fullscreen : étend la fenêtre à tout l'écran, ou lui rend sa
//    place, selon que on vaut true ou false.
static void window__set_fullscreen(window *w, bool on) {
  if (on == w->fullscreen) {
    return;
  }
  LONG_PTR style = GetWindowLongPtrW(w->self, GWL_STYLE);
  if (on) {
    MONITORINFO info = {
      .cbSize = sizeof info,
    };
    w->placement.length = sizeof w->placement;
    if (!GetWindowPlacement(w->self, &w->placement)
        || !GetMonitorInfoW(MonitorFromWindow(w->self,
            MONITOR_DEFAULTTONEAREST), &info)) {
      return;
    }
    w->fullscreen = true;
    SetWindowLongPtrW(w->self, GWL_STYLE, style & ~WS_OVERLAPPEDWINDOW);
    SetWindowPos(w->self, HWND_TOP, info.rcMonitor.left, info.rcMonitor.top,
        info.rcMonitor.right - info.rcMonitor.left,
        info.rcMonitor.bottom - info.rcMonitor.top,
        SWP_NOOWNERZORDER | SWP_FRAMECHANGED);
  } else {
    w->fullscreen = false;
    SetWindowLongPtrW(w->self, GWL_STYLE, style | WS_OVERLAPPEDWINDOW);
    SetWindowPlacement(w->self, &w->placement);
    SetWindowPos(w->self, nullptr, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE
        | SWP_NOZORDER | SWP_NOOWNERZORDER | SWP_FRAMECHANGED);
  }
}

//- DÉMARRAGE -v---v---v---v---v---v---v---v---v---v---v---v---v---v---v---v---v

//  window__post : envoie à la fenêtre de contrôleur context le message msg,
//    avec une copie de la chaine s. Le message est perdu si la mémoire manque.
static void window__post(void *context, UINT msg, WPARAM wparam,
    const wchar_t *s) {
  const window *w = context;
  wchar_t *copy = WSTR_CAT(s);
  if (copy != nullptr
      && !PostMessageW(w->self, msg, wparam, (LPARAM) copy)) {
    free(copy);
  }
}

static void window__onstep(void *context, launcher_step step,
    launcher_state state, const wchar_t *text) {
  window__post(context, WM_STEP, MAKEWPARAM(step, state), text);
}

static void window__online(void *context, const wchar_t *line) {
  window__post(context, WM_LINE, 0, line);
}

static DWORD WINAPI window__start(void *context) {
  const window *w = context;
  int r = launcher_start(w->launcher);
  PostMessageW(w->self, WM_STARTED, (WPARAM) r, 0);
  return 0;
}

static DWORD WINAPI window__stop(void *context) {
  const window *w = context;
  int r = launcher_stop(w->launcher);
  PostMessageW(w->self, WM_STOPPED, (WPARAM) r, 0);
  return 0;
}

//  window__join : attend la fin du fil d'exécution en cours, s'il existe.
static void window__join(window *w) {
  if (w->thread != nullptr) {
    WaitForSingleObject(w->thread, INFINITE);
    CloseHandle(w->thread);
    w->thread = nullptr;
  }
}

//  window__launch : lance le démarrage.
static void window__launch(window *w) {
  if (w->thread != nullptr) {
    return;
  }
  window__say(w, L"StudyHub démarre", L"Après un redémarrage de l'ordinateur,"
      L" compte une à trois minutes.", COLOR_SOFT);
  for (launcher_step k = 0; k < LAUNCHER_NSTEPS; ++k) {
    window__set_step(w, k, LAUNCHER_WAITING, L"En attente");
  }
  window__show(w->retry, false);
  window__show(w->linkbutton, false);
  window__layout(w);
  w->thread = CreateThread(nullptr, 0, window__start, w, 0, nullptr);
  if (w->thread == nullptr) {
    PostMessageW(w->self, WM_STARTED, EXIT_FAILURE, 0);
  }
}

//  window__browse : ouvre l'adresse url dans le navigateur habituel. Seules les
//    adresses web sont acceptées : jamais un fichier ni un programme.
static void window__browse(const window *w, const wchar_t *url) {
  if (url != nullptr && wstr_is_web(url)) {
    ShellExecuteW(w->self, L"open", url, nullptr, nullptr, SW_SHOWNORMAL);
  }
}

static void window__onready(void *context) {
  window *w = context;
  w->browsing = true;
  window__show_progress(w, false);
  webview_show(w->webview, true);
  webview_focus(w->webview);
}

//  Sans WebView2, StudyHub marche quand même, dans le navigateur habituel.
static void window__onfailure(void *context, HRESULT code) {
  window *w = context;
  wchar_t text[64];
  swprintf(text, sizeof text / sizeof *text, L"WebView2 : erreur 0x%08lX",
      (unsigned long int) code);
  launcher_log(w->launcher, text);
  window__say(w, L"StudyHub est prêt", L"Il s'ouvre dans ton navigateur, car"
      L" WebView2 n'a pas démarré. Garde cette fenêtre : la fermer permet"
      L" d'arrêter StudyHub.", COLOR_SOFT);
  window__offer_link(w, L"Ouvrir StudyHub", launcher_address(w->launcher));
  window__browse(w, launcher_address(w->launcher));
}

static void window__onfullscreen(void *context, bool on) {
  window__set_fullscreen(context, on);
}

static void window__ontitle(void *context, const wchar_t *title) {
  const window *w = context;
  SetWindowTextW(w->self, *title == L'\0' ? TITLE : title);
}

static void window__onlink(void *context, const wchar_t *url) {
  window__browse(context, url);
}

//  window__open_site : affiche StudyHub dans la fenêtre.
static void window__open_site(window *w) {
  const webview_listener listener = {
    .onready = window__onready,
    .onfailure = window__onfailure,
    .onfullscreen = window__onfullscreen,
    .ontitle = window__ontitle,
    .onlink = window__onlink,
    .context = w,
  };
  w->webview = webview_open(w->self, launcher_address(w->launcher),
      w->browserdata, &listener);
  if (w->webview == nullptr) {
    window__onfailure(w, E_OUTOFMEMORY);
  }
}

//  window__onstarted : fin du démarrage, réussi si r est nul.
static void window__onstarted(window *w, WPARAM r) {
  if (w->stopping) {
    //  Ce message date d'un démarrage interrompu par window__quit.
    return;
  }
  window__join(w);
  if (w->leaving) {
    DestroyWindow(w->self);
    return;
  }
  if (r == 0) {
    window__open_site(w);
    return;
  }
  const wchar_t *error = launcher_error(w->launcher);
  window__say(w, L"StudyHub n'a pas démarré", error != nullptr
      ? error
      : L"Une erreur imprévue a arrêté le démarrage. Les détails disent"
      L" laquelle.", COLOR_DANGER);
  window__show(w->retry, true);
  window__layout(w);
  if (launcher_link(w->launcher) != nullptr) {
    window__offer_link(w, L"Ouvrir la page de Docker",
        launcher_link(w->launcher));
  }
  w->focus = w->retry;
  SetFocus(w->retry);
}

//- FERMETURE -v---v---v---v---v---v---v---v---v---v---v---v---v---v---v---v---v

//  window__ask : demande que faire de StudyHub. Renvoie ID_STOP, ID_KEEP, ou
//    une autre valeur si la fermeture est annulée.
static int window__ask(const window *w) {
  static const TASKDIALOG_BUTTON buttons[] = {
    { ID_STOP, L"Tout arrêter\nÉteint StudyHub, et Docker Desktop si cette"
      L" fenêtre l'a ouvert. Une lecture de document en cours est"
      L" interrompue. Ollama reste ouvert près de l'horloge." },
    { ID_KEEP, L"Laisser tourner\nStudyHub reste prêt : la prochaine ouverture"
      L" sera presque immédiate." },
  };
  const TASKDIALOGCONFIG config = {
    .cbSize = sizeof config,
    .hwndParent = w->self,
    .dwFlags = TDF_USE_COMMAND_LINKS | TDF_ALLOW_DIALOG_CANCELLATION
        | TDF_POSITION_RELATIVE_TO_WINDOW,
    .dwCommonButtons = TDCBF_CANCEL_BUTTON,
    .pszWindowTitle = TITLE,
    .pszMainInstruction = L"Que faire de StudyHub ?",
    .pszContent = L"Tes cours et ta progression sont conservés dans les deux"
        L" cas.",
    .cButtons = sizeof buttons / sizeof *buttons,
    .pButtons = buttons,
    .nDefaultButton = ID_STOP,
  };
  int r;
  return SUCCEEDED(TaskDialogIndirect(&config, &r, nullptr, nullptr))
         ? r : ID_KEEP;
}

//  window__quit : lance l'arrêt de StudyHub.
static void window__quit(window *w) {
  w->stopping = true;
  //  Un démarrage en cours est d'abord interrompu.
  launcher_cancel(w->launcher);
  window__join(w);
  window__set_fullscreen(w, false);
  w->browsing = false;
  webview_dispose(&w->webview);
  SetWindowTextW(w->self, TITLE);
  window__show_progress(w, true);
  window__say(w, L"StudyHub s'arrête",
      L"Tes cours et ta progression sont conservés.", COLOR_SOFT);
  w->thread = CreateThread(nullptr, 0, window__stop, w, 0, nullptr);
  if (w->thread == nullptr) {
    PostMessageW(w->self, WM_STOPPED, EXIT_FAILURE, 0);
  }
}

//  window__onstopped : fin de l'arrêt, réussi si r est nul.
static void window__onstopped(window *w, WPARAM r) {
  window__join(w);
  w->stopping = false;
  w->unlocked = true;
  if (r == 0) {
    DestroyWindow(w->self);
    return;
  }
  window__say(w, L"StudyHub ne s'est pas arrêté", L"Tu peux fermer cette"
      L" fenêtre : StudyHub continue de tourner. Les détails disent pourquoi.",
      COLOR_DANGER);
}

//  window__onclose : la personne ferme la fenêtre.
static void window__onclose(window *w) {
  if (w->stopping) {
    return;
  }
  if (w->unlocked || !launcher_is_active(w->launcher)) {
    DestroyWindow(w->self);
    return;
  }
  switch (window__ask(w)) {
    case ID_STOP:
      window__quit(w);
      break;
    case ID_KEEP:
      if (w->thread == nullptr) {
        DestroyWindow(w->self);
      } else {
        w->leaving = true;
        ShowWindow(w->self, SW_HIDE);
      }
      break;
    default:
      break;
  }
}

//- MESSAGES --v---v---v---v---v---v---v---v---v---v---v---v---v---v---v---v---v

static void window__oncommand(window *w, WORD id) {
  switch (id) {
    case ID_RETRY:
      window__launch(w);
      break;
    case ID_LINK:
      window__browse(w, w->link);
      break;
    case ID_DETAILS:
      {
        bool visible = !window__is_shown(w->journal);
        window__show(w->journal, visible);
        SetWindowTextW(w->details,
            visible ? L"Masquer les détails" : L"Voir les détails");
      }
      break;
    default:
      break;
  }
}

//  window__oncolor : choisit les couleurs du texte child, dessiné dans dc.
//    Renvoie la brosse du fond.
static HBRUSH window__oncolor(const window *w, HDC dc, HWND child) {
  SetBkMode(dc, TRANSPARENT);
  if (child == w->title || child == w->message) {
    SetTextColor(dc, child == w->title ? COLOR_INK : w->messagecolor);
    return w->page;
  }
  SetTextColor(dc, COLOR_INK);
  for (size_t k = 0; k < LAUNCHER_NSTEPS; ++k) {
    if (child == w->marks[k]) {
      SetTextColor(dc, w->markcolors[k]);
    } else if (child == w->states[k]) {
      SetTextColor(dc, COLOR_SOFT);
    }
  }
  return w->panel;
}

static void window__onpaint(const window *w) {
  PAINTSTRUCT ps;
  HDC dc = BeginPaint(w->self, &ps);
  if (window__is_shown(w->title)) {
    RECT panel;
    window__panel(w, &panel);
    FillRect(dc, &panel, w->panel);
  }
  EndPaint(w->self, &ps);
}

static LRESULT CALLBACK window__proc(HWND self, UINT msg, WPARAM wparam,
    LPARAM lparam) {
  window *w = (window *) GetWindowLongPtrW(self, GWLP_USERDATA);
  if (w == nullptr) {
    return DefWindowProcW(self, msg, wparam, lparam);
  }
  switch (msg) {
    case WM_STEP:
      window__set_step(w, LOWORD(wparam), HIWORD(wparam),
          (const wchar_t *) lparam);
      free((void *) lparam);
      return 0;
    case WM_LINE:
      window__append(w, (const wchar_t *) lparam);
      free((void *) lparam);
      return 0;
    case WM_STARTED:
      window__onstarted(w, wparam);
      return 0;
    case WM_STOPPED:
      window__onstopped(w, wparam);
      return 0;
    case WM_SHOW:
      w->leaving = false;
      ShowWindow(self, IsIconic(self) ? SW_RESTORE : SW_SHOW);
      SetForegroundWindow(self);
      return 0;
    case WM_COMMAND:
      window__oncommand(w, LOWORD(wparam));
      return 0;
    case WM_CTLCOLORSTATIC:
      return (LRESULT) window__oncolor(w, (HDC) wparam, (HWND) lparam);
    case WM_PAINT:
      window__onpaint(w);
      return 0;
    case WM_SIZE:
      window__layout(w);
      if (w->webview != nullptr) {
        //  Une fenêtre réduite n'a plus besoin de dessiner la page.
        webview_show(w->webview, wparam != SIZE_MINIMIZED);
        webview_resize(w->webview);
      }
      return 0;
    case WM_MOVE:
      if (w->webview != nullptr) {
        webview_moved(w->webview);
      }
      return 0;
    case WM_SETFOCUS:
      if (w->browsing) {
        webview_focus(w->webview);
      } else if (IsWindowVisible(w->focus)) {
        SetFocus(w->focus);
      }
      return 0;
    case WM_ACTIVATE:
      if (LOWORD(wparam) == WA_INACTIVE) {
        w->focus = GetFocus();
        return 0;
      }
      return DefWindowProcW(self, msg, wparam, lparam);
    case DM_GETDEFID:
      //  IsDialogMessageW demande quel bouton la touche Entrée doit presser :
      //    celui qui a le clavier.
      return MAKELRESULT(GetDlgCtrlID(GetFocus()), DC_HASDEFID);
    case WM_GETMINMAXINFO:
      {
        MINMAXINFO *info = (MINMAXINFO *) lparam;
        info->ptMinTrackSize.x = window__scale(w, WIDTH_MIN);
        info->ptMinTrackSize.y = window__scale(w, HEIGHT_MIN);
      }
      return 0;
    case WM_DPICHANGED:
      {
        const RECT *r = (const RECT *) lparam;
        window__delete_fonts(w);
        window__create_fonts(w);
        SetWindowPos(self, nullptr, r->left, r->top, r->right - r->left,
            r->bottom - r->top, SWP_NOZORDER | SWP_NOACTIVATE);
      }
      return 0;
    case WM_CLOSE:
      window__onclose(w);
      return 0;
    case WM_DESTROY:
      w->browsing = false;
      webview_dispose(&w->webview);
      PostQuitMessage(0);
      return 0;
    default:
      return DefWindowProcW(self, msg, wparam, lparam);
  }
}

//- INTERFACE -v---v---v---v---v---v---v---v---v---v---v---v---v---v---v---v---v

//  window__child : crée une fenêtre fille de classe class, de texte text, de
//    style style et d'identifiant id. Renvoie un pointeur nul en cas d'échec.
static HWND window__child(const window *w, const wchar_t *class,
    const wchar_t *text, DWORD style, int id) {
  return CreateWindowExW(0, class, text, WS_CHILD | style, 0, 0, 0, 0,
      w->self, (HMENU) (INT_PTR) id,
      (HINSTANCE) GetWindowLongPtrW(w->self, GWLP_HINSTANCE), nullptr);
}

//  window__create_children : crée les fenêtres filles. Renvoie zéro en cas de
//    succès, une valeur non nulle en cas d'échec.
static int window__create_children(window *w) {
  const DWORD label = WS_VISIBLE | SS_NOPREFIX;
  const DWORD button = WS_TABSTOP | BS_PUSHBUTTON;
  w->title = window__child(w, L"STATIC", L"", label, 0);
  w->message = window__child(w, L"STATIC", L"", label, 0);
  int r = (w->title == nullptr || w->message == nullptr);
  for (size_t k = 0; k < LAUNCHER_NSTEPS; ++k) {
    w->marks[k] = window__child(w, L"STATIC", L"", label, 0);
    w->names[k] = window__child(w, L"STATIC", step_names[k], label, 0);
    w->states[k] = window__child(w, L"STATIC", L"", label | SS_ENDELLIPSIS, 0);
    r = r || w->marks[k] == nullptr || w->names[k] == nullptr
        || w->states[k] == nullptr;
  }
  w->retry = window__child(w, L"BUTTON", L"Réessayer", button, ID_RETRY);
  w->linkbutton = window__child(w, L"BUTTON", L"", button, ID_LINK);
  w->details = window__child(w, L"BUTTON", L"Voir les détails",
      button | WS_VISIBLE, ID_DETAILS);
  w->journal = window__child(w, L"EDIT", L"", WS_TABSTOP | WS_VSCROLL
      | ES_MULTILINE | ES_READONLY | ES_AUTOVSCROLL, 0);
  if (r != 0 || w->retry == nullptr || w->linkbutton == nullptr
      || w->details == nullptr || w->journal == nullptr) {
    return -1;
  }
  //  Zéro lève la limite de longueur du texte.
  SendMessageW(w->journal, EM_SETLIMITTEXT, 0, 0);
  return 0;
}

bool window_bring_back() {
  HWND self = FindWindowW(CLASS_NAME, nullptr);
  if (self == nullptr) {
    return false;
  }
  DWORD pid;
  GetWindowThreadProcessId(self, &pid);
  AllowSetForegroundWindow(pid);
  return PostMessageW(self, WM_SHOW, 0, 0) != FALSE;
}

window *window_empty(HINSTANCE instance, const wchar_t *project,
    const wchar_t *data) {
  const WNDCLASSEXW class = {
    .cbSize = sizeof class,
    .lpfnWndProc = window__proc,
    .hInstance = instance,
    .hIcon = LoadIconW(instance, MAKEINTRESOURCEW(1)),
    .hCursor = LoadCursorW(nullptr, IDC_ARROW),
    .hbrBackground = (HBRUSH) GetStockObject(WHITE_BRUSH),
    .lpszClassName = CLASS_NAME,
  };
  window *w = malloc(sizeof *w);
  if (w == nullptr) {
    return nullptr;
  }
  *w = (window) {
    .page = CreateSolidBrush(COLOR_PAGE),
    .panel = CreateSolidBrush(COLOR_PANEL),
    .messagecolor = COLOR_SOFT,
    .browserdata = WSTR_CAT(data, L"\\navigateur"),
  };
  const launcher_listener listener = {
    .onstep = window__onstep,
    .online = window__online,
    .context = w,
  };
  w->launcher = launcher_empty(project, data, &listener);
  if (w->browserdata == nullptr || w->launcher == nullptr
      || RegisterClassExW(&class) == 0) {
    goto error;
  }
  w->self = CreateWindowExW(0, CLASS_NAME, TITLE,
      WS_OVERLAPPEDWINDOW | WS_CLIPCHILDREN, CW_USEDEFAULT, CW_USEDEFAULT,
      CW_USEDEFAULT, CW_USEDEFAULT, nullptr, nullptr, instance, nullptr);
  if (w->self == nullptr || window__create_children(w) != 0) {
    goto error;
  }
  window__create_fonts(w);
  SetWindowLongPtrW(w->self, GWLP_USERDATA, (LONG_PTR) w);
  //  La fenêtre est à la taille voulue, sans dépasser l'écran, et centrée.
  MONITORINFO info = {
    .cbSize = sizeof info,
  };
  GetMonitorInfoW(MonitorFromWindow(w->self, MONITOR_DEFAULTTONEAREST), &info);
  int screenwidth = info.rcWork.right - info.rcWork.left;
  int screenheight = info.rcWork.bottom - info.rcWork.top;
  int width = min(window__scale(w, WIDTH), screenwidth);
  int height = min(window__scale(w, HEIGHT), screenheight);
  SetWindowPos(w->self, nullptr, info.rcWork.left + (screenwidth - width) / 2,
      info.rcWork.top + (screenheight - height) / 2, width, height,
      SWP_NOZORDER);
  ShowWindow(w->self, SW_SHOWNORMAL);
  window__launch(w);
  return w;
error:
  window_dispose(&w);
  return nullptr;
}

void window_run(window *w) {
  MSG msg;
  while (GetMessageW(&msg, nullptr, 0, 0) > 0) {
    //  IsDialogMessageW donne aux boutons les touches Tab et Entrée. La page,
    //    si elle est affichée, s'occupe elle-même des siennes.
    if (w->browsing || !IsDialogMessageW(w->self, &msg)) {
      TranslateMessage(&msg);
      DispatchMessageW(&msg);
    }
  }
}

void window_dispose(window **wptr) {
  if (*wptr == nullptr) {
    return;
  }
  window *w = *wptr;
  if (w->launcher != nullptr) {
    launcher_cancel(w->launcher);
  }
  window__join(w);
  webview_dispose(&w->webview);
  launcher_dispose(&w->launcher);
  window__delete_fonts(w);
  DeleteObject(w->page);
  DeleteObject(w->panel);
  free(w->browserdata);
  free(w);
  *wptr = nullptr;
}
