//  webview.h : partie interface d'un module d'affichage d'un site dans une
//    fenêtre, à l'aide de WebView2, le moteur de Microsoft Edge fourni avec
//    Windows 11.

#ifndef WEBVIEW__H
#define WEBVIEW__H

#include <windows.h>

//  struct webview_listener, webview_listener : fonctions appelées par le
//    module, avec context comme premier paramètre, depuis le fil d'exécution de
//    la fenêtre.
//  - onready : le site s'affiche ;
//  - onfailure : l'affichage est impossible, pour la raison code ;
//  - onfullscreen : la page demande le plein écran, ou le quitte, selon que on
//      vaut true ou false ;
//  - ontitle : le titre de la page est désormais title ;
//  - onlink : la page veut ouvrir l'adresse url, extérieure au site.
typedef struct webview_listener webview_listener;

struct webview_listener {
  void (*onready)(void *context);
  void (*onfailure)(void *context, HRESULT code);
  void (*onfullscreen)(void *context, bool on);
  void (*ontitle)(void *context, const wchar_t *title);
  void (*onlink)(void *context, const wchar_t *url);
  void *context;
};

//  struct webview, webview : type et nom de type d'un contrôleur regroupant les
//    informations nécessaires pour gérer l'affichage d'un site.
typedef struct webview webview;

//  webview_open : tente d'allouer les ressources nécessaires pour afficher dans
//    la fenêtre parent le site d'adresse home, qui doit se terminer par une
//    barre oblique. Les données du site (session, préférences) sont conservées
//    dans le dossier de chemin data. COM doit être initialisé. Renvoie un
//    pointeur nul en cas de dépassement de capacité. Renvoie sinon un pointeur
//    vers le contrôleur associé ; onready ou onfailure est appelée une
//    seule fois. onfailure peut l'être avant le retour de la fonction.
extern webview *webview_open(HWND parent, const wchar_t *home,
    const wchar_t *data, const webview_listener *listener);

//  webview_dispose : sans effet si *wptr est un pointeur nul. Ferme sinon le
//    site associé à *wptr, libère les ressources puis affecte un pointeur nul à
//    *wptr.
extern void webview_dispose(webview **wptr);

//  webview_resize : ajuste l'affichage à la taille de la fenêtre.
extern void webview_resize(webview *w);

//  webview_moved : informe l'affichage que la fenêtre a changé de place.
extern void webview_moved(webview *w);

//  webview_show : montre ou cache le site selon que visible vaut true ou false.
extern void webview_show(webview *w, bool visible);

//  webview_focus : donne le clavier à la page.
extern void webview_focus(webview *w);

#endif
