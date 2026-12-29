//  cmd.h : partie interface d'un module d'exécution de commandes sans fenêtre.

#ifndef CMD__H
#define CMD__H

#include <windows.h>

//  CMD_FAILURE : valeur renvoyée par cmd_run lorsque la commande n'a pas pu
//    être exécutée jusqu'à son terme.
#define CMD_FAILURE (-1)

//  struct cmd_setup, cmd_setup : conditions d'exécution d'une commande.
//  - dir : dossier courant de la commande ;
//  - timeout : durée maximale en millisecondes ;
//  - tree : en cas d'abandon, la commande est arrêtée avec tous les processus
//      qu'elle a créés si tree vaut true, seule sinon ;
//  - cancel : évènement dont le signalement provoque l'abandon, ou pointeur
//      nul ;
//  - online, context : si online n'est pas un pointeur nul, online(context,
//      line) est appelée pour chaque ligne non vide produite par la commande
//      sur ses sorties standard et erreur, sans la fin de ligne.
typedef struct cmd_setup cmd_setup;

struct cmd_setup {
  const wchar_t *dir;
  DWORD timeout;
  bool tree;
  HANDLE cancel;
  void (*online)(void *context, const char *line);
  void *context;
};

//  cmd_run : exécute la ligne de commande cmdline selon *setup et attend sa
//    fin. Renvoie CMD_FAILURE si la commande n'a pas pu être lancée ou si elle
//    a été abandonnée. Renvoie sinon son code de retour.
extern int cmd_run(const wchar_t *cmdline, const cmd_setup *setup);

#endif
