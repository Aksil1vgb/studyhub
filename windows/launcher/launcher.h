//  launcher.h : partie interface d'un module de démarrage et d'arrêt de
//    StudyHub et de ce dont il a besoin : Docker Desktop, Ollama, conteneurs.
//
//  Le module ne connait pas la fenêtre : il signale ce qu'il fait à l'aide de
//    deux fonctions fournies par l'utilisateurice.

#ifndef LAUNCHER__H
#define LAUNCHER__H

#include <wchar.h>

//  launcher_step : étapes du démarrage. LAUNCHER_NSTEPS est leur nombre.
typedef enum {
  LAUNCHER_DOCKER,
  LAUNCHER_OLLAMA,
  LAUNCHER_CONTAINERS,
  LAUNCHER_INTERFACE,
  LAUNCHER_NSTEPS,
} launcher_step;

//  launcher_state : états d'une étape.
typedef enum {
  LAUNCHER_WAITING,
  LAUNCHER_RUNNING,
  LAUNCHER_DONE,
  LAUNCHER_SKIPPED,
  LAUNCHER_FAILED,
} launcher_state;

//  struct launcher_listener, launcher_listener : fonctions appelées par le
//    module, avec context comme premier paramètre. Elles peuvent l'être depuis
//    plusieurs fils d'exécution. Les chaines ne sont valides que pendant
//    l'appel.
//  - onstep : l'étape step passe dans l'état state, décrit par text ;
//  - online : la ligne line vient d'être ajoutée au journal.
typedef struct launcher_listener launcher_listener;

struct launcher_listener {
  void (*onstep)(void *context, launcher_step step, launcher_state state,
      const wchar_t *text);
  void (*online)(void *context, const wchar_t *line);
  void *context;
};

//  struct launcher, launcher : type et nom de type d'un contrôleur regroupant
//    les informations nécessaires au démarrage et à l'arrêt de StudyHub.
typedef struct launcher launcher;

//  launcher_empty : tente d'allouer les ressources nécessaires pour gérer le
//    projet du dossier de chemin project, en mémorisant réglages et journal
//    dans le dossier de chemin data, créé si besoin. Renvoie un pointeur nul en
//    cas d'échec. Renvoie sinon un pointeur vers le contrôleur associé.
extern launcher *launcher_empty(const wchar_t *project, const wchar_t *data,
    const launcher_listener *listener);

//  launcher_dispose : sans effet si *lptr est un pointeur nul. Interrompt sinon
//    ce qui est en cours, libère les ressources associées à *lptr puis affecte
//    un pointeur nul à *lptr. Aucune autre fonction du module ne doit être en
//    cours d'exécution pour *lptr.
extern void launcher_dispose(launcher **lptr);

//  launcher_start : démarre tout et attend que StudyHub réponde. Renvoie zéro
//    en cas de succès, une valeur non nulle en cas d'échec ou d'interruption.
//    Peut être rappelée après un échec.
extern int launcher_start(launcher *l);

//  launcher_cancel : interrompt l'exécution de launcher_start, qui ne peut plus
//    être rappelée avec succès.
extern void launcher_cancel(launcher *l);

//  launcher_stop : arrête StudyHub, puis Docker Desktop si l a démarré ce
//    dernier et si aucun autre conteneur ne s'en sert. Renvoie zéro si StudyHub
//    est arrêté, une valeur non nulle sinon.
extern int launcher_stop(launcher *l);

//  launcher_is_active : renvoie true ou false selon que des conteneurs ont pu
//    être démarrés ou non par l sans avoir été arrêtés depuis.
extern bool launcher_is_active(launcher *l);

//  launcher_error, launcher_link : renvoient respectivement l'explication du
//    dernier échec de launcher_start et l'adresse d'une page web qui aide à le
//    résoudre, ou un pointeur nul s'il n'y en a pas.
extern const wchar_t *launcher_error(launcher *l);
extern const wchar_t *launcher_link(launcher *l);

//  launcher_address : renvoie l'adresse de StudyHub. Valide après un succès de
//    launcher_start.
extern const wchar_t *launcher_address(launcher *l);

//  launcher_log : ajoute la chaine s au journal, précédée de l'heure.
extern void launcher_log(launcher *l, const wchar_t *s);

#endif
