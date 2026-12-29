//  shortcut.h : partie interface d'un module de création de raccourcis.

#ifndef SHORTCUT__H
#define SHORTCUT__H

#include <wchar.h>

//  shortcut_create_once : pose l'icône du programme sur le bureau et dans le
//    menu Démarrer. Le fichier de chemin marker mémorise le chemin du programme
//    pour lequel elle a été posée : sans effet si le programme n'a pas changé
//    de place, même si l'icône a été supprimée depuis. COM doit être
//    initialisé. Renvoie zéro en cas de succès, une valeur non nulle en cas
//    d'échec.
extern int shortcut_create_once(const wchar_t *marker);

#endif
