//  window.h : partie interface du module de la fenêtre de StudyHub. Elle montre
//    l'avancement du démarrage, puis StudyHub.

#ifndef WINDOW__H
#define WINDOW__H

#include <windows.h>

//  struct window, window : type et nom de type d'un contrôleur regroupant les
//    informations nécessaires pour gérer la fenêtre.
typedef struct window window;

//  window_bring_back : ramène au premier plan la fenêtre d'une autre exécution
//    du programme. Renvoie true si elle existe, false sinon.
extern bool window_bring_back();

//  window_empty : tente de créer la fenêtre et de lancer le démarrage du projet
//    du dossier de chemin project, en mémorisant les réglages dans le dossier
//    de chemin data. COM doit être initialisé. Renvoie un pointeur nul en cas
//    d'échec. Renvoie sinon un pointeur vers le contrôleur associé.
extern window *window_empty(HINSTANCE instance, const wchar_t *project,
    const wchar_t *data);

//  window_run : traite les évènements de la fenêtre jusqu'à sa fermeture.
extern void window_run(window *w);

//  window_dispose : sans effet si *wptr est un pointeur nul. Libère sinon les
//    ressources associées à *wptr puis affecte un pointeur nul à *wptr.
extern void window_dispose(window **wptr);

#endif
