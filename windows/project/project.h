//  project.h : partie interface d'un module consacré au dossier du projet
//    StudyHub.

#ifndef PROJECT__H
#define PROJECT__H

#include <stdint.h>
#include <wchar.h>

//  project_find : cherche le dossier du projet en remontant depuis celui du
//    programme. Il est reconnu à son fichier compose.yaml, qui contient
//    « name: studyhub ». Renvoie un pointeur nul s'il est introuvable ou en cas
//    de dépassement de capacité. Renvoie sinon l'adresse d'une zone mémoire
//    allouée dynamiquement qui contient son chemin, sans barre finale.
extern wchar_t *project_find();

//  project_port : renvoie le port mémorisé par la ligne « STUDYHUB_PORT= » du
//    fichier de chemin envpath, ou 8090 s'il n'y figure pas.
extern unsigned short int project_port(const wchar_t *envpath);

//  project_fingerprint : calcule l'empreinte des fichiers qui servent à
//    construire StudyHub, à partir du nom, de la taille et de la date de
//    chacun. project est le chemin du dossier du projet. Renvoie une valeur non
//    nulle si un dossier ne peut pas être lu ou en cas de dépassement de
//    capacité. Renvoie sinon zéro et affecte l'empreinte à *hptr.
extern int project_fingerprint(const wchar_t *project, uint64_t *hptr);

#endif
