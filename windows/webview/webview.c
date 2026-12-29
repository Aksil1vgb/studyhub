//  webview.c : partie implantation du module webview.
//
//  WebView2 est une bibliothèque COM : ses objets sont des structures dont le
//    premier composant, lpVtbl, est l'adresse d'une table de pointeurs de
//    fonctions. Pour être prévenu d'un évènement, il faut lui fournir un objet
//    de cette forme, dont la fonction Invoke est appelée le moment venu.

#define COBJMACROS

#include <stddef.h>
#include <stdlib.h>
#include <WebView2.h>
#include "webview.h"
#include "wstr.h"

//  Fonction exportée par WebView2Loader.dll, livrée à côté du programme.
typedef HRESULT (STDMETHODCALLTYPE *create_environment)(PCWSTR browser,
    PCWSTR data, ICoreWebView2EnvironmentOptions *options,
    ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler *handler);

typedef ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler
    on_environment;
typedef ICoreWebView2CreateCoreWebView2ControllerCompletedHandler
    on_controller;
typedef ICoreWebView2NewWindowRequestedEventHandler on_window;
typedef ICoreWebView2NavigationStartingEventHandler on_navigation;
typedef ICoreWebView2ContainsFullScreenElementChangedEventHandler
    on_fullscreen;
typedef ICoreWebView2DocumentTitleChangedEventHandler on_title;

//  struct webview : les composants dont le nom débute par « on_ » sont les
//    objets fournis à WebView2, qui garde des références vers eux. Le composant
//    nrefs compte ces références, plus une pour l'utilisateurice : la structure
//    n'est libérée que lorsqu'il devient nul. Le composant closed vaut true
//    après l'appel à webview_dispose.
struct webview {
  on_environment on_environment;
  on_controller on_controller;
  on_window on_window;
  on_navigation on_navigation;
  on_fullscreen on_fullscreen;
  on_title on_title;
  volatile LONG nrefs;
  bool closed;
  bool settled;
  HWND parent;
  wchar_t *home;
  wchar_t *data;
  HMODULE loader;
  webview_listener listener;
  ICoreWebView2Controller *controller;
  ICoreWebView2 *core;
};

//- OBJETS COM v---v---v---v---v---v---v---v---v---v---v---v---v---v---v---v---v

//  webview__release : retire une référence. Renvoie le nombre de références
//    restantes.
static ULONG webview__release(webview *w) {
  LONG n = InterlockedDecrement(&w->nrefs);
  if (n == 0) {
    free(w->home);
    free(w->data);
    free(w);
  }
  return (ULONG) n;
}

//  OWNER(type, ptr) : adresse du contrôleur dont *ptr est le composant de nom
//    type.
#define OWNER(type, ptr) \
  ((webview *) (void *) ((char *) (ptr) - offsetof(webview, type)))

//  HANDLER_BASE(type, ...) : définit les trois fonctions communes à tous les
//    objets COM pour le type type, dont l'identifiant est la liste variable.
#define HANDLER_BASE(type, ...) \
  static HRESULT STDMETHODCALLTYPE type ## __query(type *this, REFIID iid, \
    void **ptr) { \
    static const IID id = __VA_ARGS__; \
    if (!IsEqualIID(iid, &id) && !IsEqualIID(iid, &IID_IUnknown)) { \
      *ptr = nullptr; \
      return E_NOINTERFACE; \
    } \
    InterlockedIncrement(&OWNER(type, this)->nrefs); \
    *ptr = this; \
    return S_OK; \
  } \
  static ULONG STDMETHODCALLTYPE type ## __addref(type *this) { \
    return (ULONG) InterlockedIncrement(&OWNER(type, this)->nrefs); \
  } \
  static ULONG STDMETHODCALLTYPE type ## __release(type *this) { \
    return webview__release(OWNER(type, this)); \
  }

//  HANDLER_VTBL(type) : composants de la table de fonctions du type type.
#define HANDLER_VTBL(type) \
  { \
    .QueryInterface = type ## __query, \
    .AddRef = type ## __addref, \
    .Release = type ## __release, \
    .Invoke = type ## __invoke, \
  }

HANDLER_BASE(on_environment, { 0x4e8a3389, 0xc9d8, 0x4bd2,
  { 0xb6, 0xb5, 0x12, 0x4f, 0xee, 0x6c, 0xc1, 0x4d } })
HANDLER_BASE(on_controller, { 0x6c4819f3, 0xc9b7, 0x4260,
  { 0x81, 0x27, 0xc9, 0xf5, 0xbd, 0xe7, 0xf6, 0x8c } })
HANDLER_BASE(on_window, { 0xd4c185fe, 0xc81c, 0x4989,
  { 0x97, 0xaf, 0x2d, 0x3f, 0xa7, 0xab, 0x56, 0x51 } })
HANDLER_BASE(on_navigation, { 0x9adbe429, 0xf36d, 0x432b,
  { 0x9d, 0xdc, 0xf8, 0x88, 0x1f, 0xbd, 0x76, 0xe3 } })
HANDLER_BASE(on_fullscreen, { 0xe45d98b1, 0xafef, 0x45be,
  { 0x8b, 0xaf, 0x6c, 0x77, 0x28, 0x86, 0x7f, 0x73 } })
HANDLER_BASE(on_title, { 0xf5f2b923, 0x953e, 0x4042,
  { 0x9f, 0x95, 0xf3, 0xa1, 0x18, 0xe1, 0xaf, 0xd4 } })

//- EVÈNEMENTS v---v---v---v---v---v---v---v---v---v---v---v---v---v---v---v---v

//  webview__fail : signale que l'affichage est impossible, une seule fois.
static void webview__fail(webview *w, HRESULT code) {
  if (!w->settled && !w->closed) {
    w->settled = true;
    w->listener.onfailure(w->listener.context, code);
  }
}

//  webview__is_inside : renvoie true ou false selon que l'adresse url
//    appartient ou non au site.
static bool webview__is_inside(const webview *w, const wchar_t *url) {
  return _wcsnicmp(url, w->home, wcslen(w->home)) == 0;
}

//  Une nouvelle fenêtre demandée par la page : le site n'en ouvre jamais pour
//    lui-même, l'adresse est donc extérieure.
static HRESULT STDMETHODCALLTYPE on_window__invoke(on_window *this,
    [[maybe_unused]] ICoreWebView2 *sender,
    ICoreWebView2NewWindowRequestedEventArgs *args) {
  webview *w = OWNER(on_window, this);
  wchar_t *url = nullptr;
  ICoreWebView2NewWindowRequestedEventArgs_put_Handled(args, TRUE);
  if (SUCCEEDED(ICoreWebView2NewWindowRequestedEventArgs_get_Uri(args, &url))
      && wstr_is_web(url)) {
    w->listener.onlink(w->listener.context, url);
  }
  CoTaskMemFree(url);
  return S_OK;
}

//  Un changement de page : seul le site reste dans la fenêtre.
static HRESULT STDMETHODCALLTYPE on_navigation__invoke(on_navigation *this,
    [[maybe_unused]] ICoreWebView2 *sender,
    ICoreWebView2NavigationStartingEventArgs *args) {
  webview *w = OWNER(on_navigation, this);
  wchar_t *url = nullptr;
  if (SUCCEEDED(ICoreWebView2NavigationStartingEventArgs_get_Uri(args, &url))
      && wstr_is_web(url) && !webview__is_inside(w, url)) {
    ICoreWebView2NavigationStartingEventArgs_put_Cancel(args, TRUE);
    w->listener.onlink(w->listener.context, url);
  }
  CoTaskMemFree(url);
  return S_OK;
}

static HRESULT STDMETHODCALLTYPE on_fullscreen__invoke(on_fullscreen *this,
    ICoreWebView2 *sender, [[maybe_unused]] IUnknown *args) {
  webview *w = OWNER(on_fullscreen, this);
  BOOL on = FALSE;
  if (SUCCEEDED(ICoreWebView2_get_ContainsFullScreenElement(sender, &on))) {
    w->listener.onfullscreen(w->listener.context, on != FALSE);
  }
  return S_OK;
}

static HRESULT STDMETHODCALLTYPE on_title__invoke(on_title *this,
    ICoreWebView2 *sender, [[maybe_unused]] IUnknown *args) {
  webview *w = OWNER(on_title, this);
  wchar_t *title = nullptr;
  if (SUCCEEDED(ICoreWebView2_get_DocumentTitle(sender, &title))) {
    w->listener.ontitle(w->listener.context, title);
  }
  CoTaskMemFree(title);
  return S_OK;
}

//  Deuxième temps de l'ouverture : l'affichage est créé, il reste à le régler
//    et à charger le site.
static HRESULT STDMETHODCALLTYPE on_controller__invoke(on_controller *this,
    HRESULT code, ICoreWebView2Controller *controller) {
  webview *w = OWNER(on_controller, this);
  if (FAILED(code) || controller == nullptr) {
    webview__fail(w, FAILED(code) ? code : E_POINTER);
    return S_OK;
  }
  if (w->closed) {
    ICoreWebView2Controller_Close(controller);
    return S_OK;
  }
  ICoreWebView2Controller_AddRef(controller);
  w->controller = controller;
  EventRegistrationToken token;
  HRESULT r = ICoreWebView2Controller_get_CoreWebView2(controller, &w->core);
  if (SUCCEEDED(r)) {
    r = ICoreWebView2_add_NewWindowRequested(w->core, &w->on_window, &token);
  }
  if (SUCCEEDED(r)) {
    r = ICoreWebView2_add_NavigationStarting(w->core, &w->on_navigation,
        &token);
  }
  if (SUCCEEDED(r)) {
    r = ICoreWebView2_add_ContainsFullScreenElementChanged(w->core,
        &w->on_fullscreen, &token);
  }
  if (SUCCEEDED(r)) {
    r = ICoreWebView2_add_DocumentTitleChanged(w->core, &w->on_title, &token);
  }
  if (SUCCEEDED(r)) {
    r = ICoreWebView2_Navigate(w->core, w->home);
  }
  if (FAILED(r)) {
    webview__fail(w, r);
    return S_OK;
  }
  ICoreWebView2Settings *settings;
  if (SUCCEEDED(ICoreWebView2_get_Settings(w->core, &settings))) {
    ICoreWebView2Settings_put_IsStatusBarEnabled(settings, FALSE);
    ICoreWebView2Settings_Release(settings);
  }
  w->settled = true;
  webview_resize(w);
  w->listener.onready(w->listener.context);
  return S_OK;
}

//  Premier temps de l'ouverture : le moteur est trouvé, il reste à créer
//    l'affichage.
static HRESULT STDMETHODCALLTYPE on_environment__invoke(on_environment *this,
    HRESULT code, ICoreWebView2Environment *environment) {
  webview *w = OWNER(on_environment, this);
  if (w->closed) {
    return S_OK;
  }
  HRESULT r = code;
  if (SUCCEEDED(r)) {
    r = ICoreWebView2Environment_CreateCoreWebView2Controller(environment,
        w->parent, &w->on_controller);
  }
  if (FAILED(r)) {
    webview__fail(w, r);
  }
  return S_OK;
}

//- INTERFACE -v---v---v---v---v---v---v---v---v---v---v---v---v---v---v---v---v

webview *webview_open(HWND parent, const wchar_t *home, const wchar_t *data,
    const webview_listener *listener) {
  static ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandlerVtbl
      environment_vtbl = HANDLER_VTBL(on_environment);
  static ICoreWebView2CreateCoreWebView2ControllerCompletedHandlerVtbl
      controller_vtbl = HANDLER_VTBL(on_controller);
  static ICoreWebView2NewWindowRequestedEventHandlerVtbl window_vtbl
    = HANDLER_VTBL(on_window);
  static ICoreWebView2NavigationStartingEventHandlerVtbl navigation_vtbl
    = HANDLER_VTBL(on_navigation);
  static ICoreWebView2ContainsFullScreenElementChangedEventHandlerVtbl
      fullscreen_vtbl = HANDLER_VTBL(on_fullscreen);
  static ICoreWebView2DocumentTitleChangedEventHandlerVtbl title_vtbl
    = HANDLER_VTBL(on_title);
  webview *w = malloc(sizeof *w);
  if (w == nullptr) {
    return nullptr;
  }
  *w = (webview) {
    .on_environment.lpVtbl = &environment_vtbl,
    .on_controller.lpVtbl = &controller_vtbl,
    .on_window.lpVtbl = &window_vtbl,
    .on_navigation.lpVtbl = &navigation_vtbl,
    .on_fullscreen.lpVtbl = &fullscreen_vtbl,
    .on_title.lpVtbl = &title_vtbl,
    .nrefs = 1,
    .parent = parent,
    .home = WSTR_CAT(home),
    .data = WSTR_CAT(data),
    .listener = *listener,
  };
  if (w->home == nullptr || w->data == nullptr) {
    webview__release(w);
    return nullptr;
  }
  //  La bibliothèque reste chargée jusqu'à la fin du programme.
  w->loader = LoadLibraryExW(L"WebView2Loader.dll", nullptr,
      LOAD_LIBRARY_SEARCH_APPLICATION_DIR);
  if (w->loader == nullptr) {
    webview__fail(w, HRESULT_FROM_WIN32(GetLastError()));
    return w;
  }
  create_environment create = (create_environment) (void (*)(void))
      GetProcAddress(w->loader, "CreateCoreWebView2EnvironmentWithOptions");
  HRESULT r = (create == nullptr
      ? E_NOTIMPL
      : create(nullptr, w->data, nullptr, &w->on_environment));
  if (FAILED(r)) {
    webview__fail(w, r);
  }
  return w;
}

void webview_dispose(webview **wptr) {
  if (*wptr == nullptr) {
    return;
  }
  webview *w = *wptr;
  *wptr = nullptr;
  w->closed = true;
  if (w->core != nullptr) {
    ICoreWebView2_Release(w->core);
    w->core = nullptr;
  }
  if (w->controller != nullptr) {
    ICoreWebView2Controller_Close(w->controller);
    ICoreWebView2Controller_Release(w->controller);
    w->controller = nullptr;
  }
  webview__release(w);
}

void webview_resize(webview *w) {
  RECT bounds;
  if (w->controller != nullptr && GetClientRect(w->parent, &bounds)) {
    ICoreWebView2Controller_put_Bounds(w->controller, bounds);
  }
}

void webview_moved(webview *w) {
  if (w->controller != nullptr) {
    ICoreWebView2Controller_NotifyParentWindowPositionChanged(w->controller);
  }
}

void webview_show(webview *w, bool visible) {
  if (w->controller != nullptr) {
    ICoreWebView2Controller_put_IsVisible(w->controller, visible);
  }
}

void webview_focus(webview *w) {
  if (w->controller != nullptr) {
    ICoreWebView2Controller_MoveFocus(w->controller,
        COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
  }
}
