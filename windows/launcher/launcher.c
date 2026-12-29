//  launcher.c : partie implantation du module launcher.

#include <inttypes.h>
#include <stdatomic.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <windows.h>
#include <shlobj.h>
#include "cmd.h"
#include "http.h"
#include "launcher.h"
#include "project.h"
#include "wstr.h"

#define SECOND 1000
#define MINUTE (60 * SECOND)

//  Durée entre deux questions posées à un programme qui démarre.
#define RETRY_DELAY (2 * SECOND)

#define OLLAMA_PORT 11434
#define OLLAMA_PATH L"/api/version"

//  Longueur maximale d'un texte court composé par le module.
#define TEXT_LENGTH_MAX 127

//  struct launcher : les chemins, tous alloués dynamiquement, sont fixés à la
//    création. docker et ollama sont des pointeurs nuls tant que le programme
//    correspondant n'a pas été trouvé. Les composants started et active
//    indiquent respectivement si Docker Desktop a été démarré ici et si des
//    conteneurs ont pu l'être. cancel est l'évènement d'interruption, thread le
//    fil d'exécution qui s'occupe d'Ollama.
struct launcher {
  launcher_listener listener;
  wchar_t *project;
  wchar_t *env;
  wchar_t *log;
  wchar_t *built;
  wchar_t *docker;
  wchar_t *ollama;
  const wchar_t *error;
  const wchar_t *link;
  wchar_t address[TEXT_LENGTH_MAX + 1];
  bool started;
  atomic_bool active;
  HANDLE cancel;
  HANDLE thread;
};

//- OUTILS ----v---v---v---v---v---v---v---v---v---v---v---v---v---v---v---v---v

void launcher_log(launcher *l, const wchar_t *s) {
  SYSTEMTIME t;
  GetLocalTime(&t);
  wchar_t hour[TEXT_LENGTH_MAX + 1];
  swprintf(hour, TEXT_LENGTH_MAX + 1, L"%02u:%02u:%02u ",
      (unsigned int) t.wHour, (unsigned int) t.wMinute,
      (unsigned int) t.wSecond);
  wchar_t *line = WSTR_CAT(hour, s, L"\r\n");
  char *bytes = (line == nullptr ? nullptr : wstr_to_utf8(line));
  if (bytes != nullptr) {
    //  Une écriture en mode ajout est indivisible : les fils d'exécution ne
    //    mélangent pas leurs lignes.
    HANDLE f = CreateFileW(l->log, FILE_APPEND_DATA,
        FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, nullptr,
        OPEN_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (f != INVALID_HANDLE_VALUE) {
      DWORD n;
      WriteFile(f, bytes, (DWORD) strlen(bytes), &n, nullptr);
      CloseHandle(f);
    }
    l->listener.online(l->listener.context, line);
  }
  free(bytes);
  free(line);
}

//  launcher__report : signale le nouvel état d'une étape.
static void launcher__report(launcher *l, launcher_step step,
    launcher_state state, const wchar_t *text) {
  l->listener.onstep(l->listener.context, step, state, text);
}

//  launcher__fail : signale et mémorise l'échec de l'étape step. Renvoie une
//    valeur non nulle.
static int launcher__fail(launcher *l, launcher_step step,
    const wchar_t *error, const wchar_t *link) {
  launcher__report(l, step, LAUNCHER_FAILED, L"Échec");
  launcher_log(l, error);
  l->error = error;
  l->link = link;
  return -1;
}

//  launcher__sleep : attend delay millisecondes. Renvoie zéro, ou une valeur
//    non nulle si l'interruption est demandée.
static int launcher__sleep(launcher *l, DWORD delay) {
  return WaitForSingleObject(l->cancel, delay) != WAIT_TIMEOUT;
}

//  launcher__find : tente d'allouer une zone mémoire contenant le chemin du
//    programme de nom name, cherché dans le PATH, puis à l'emplacement sub des
//    dossiers connus folder1 puis folder2. Renvoie un pointeur nul en cas
//    d'échec. Renvoie sinon l'adresse de la zone.
static wchar_t *launcher__find(const wchar_t *name,
    const KNOWNFOLDERID *folder1, const wchar_t *sub1,
    const KNOWNFOLDERID *folder2, const wchar_t *sub2) {
  wchar_t path[MAX_PATH];
  DWORD n = SearchPathW(nullptr, name, nullptr, MAX_PATH, path, nullptr);
  if (n > 0 && n < MAX_PATH) {
    return WSTR_CAT(path);
  }
  const KNOWNFOLDERID *folders[] = {
    folder1, folder2,
  };
  const wchar_t *subs[] = {
    sub1, sub2,
  };
  for (size_t k = 0; k < 2; ++k) {
    wchar_t *dir = nullptr;
    wchar_t *r = nullptr;
    if (folders[k] != nullptr
        && SUCCEEDED(SHGetKnownFolderPath(folders[k], 0, nullptr, &dir))) {
      r = WSTR_CAT(dir, subs[k], name);
    }
    CoTaskMemFree(dir);
    if (r != nullptr && GetFileAttributesW(r) != INVALID_FILE_ATTRIBUTES) {
      return r;
    }
    free(r);
  }
  return nullptr;
}

//  launcher__detach : lance la ligne de commande cmdline sans attendre sa fin.
//    Renvoie zéro en cas de succès, une valeur non nulle en cas d'échec.
static int launcher__detach(launcher *l, wchar_t *cmdline) {
  STARTUPINFOW startup = {
    .cb = sizeof startup,
  };
  PROCESS_INFORMATION info;
  if (cmdline == nullptr
      || !CreateProcessW(nullptr, cmdline, nullptr, nullptr, FALSE, 0, nullptr,
      l->project, &startup, &info)) {
    return -1;
  }
  CloseHandle(info.hThread);
  CloseHandle(info.hProcess);
  return 0;
}

//- DOCKER ----v---v---v---v---v---v---v---v---v---v---v---v---v---v---v---v---v

//  struct output, output : ce qu'il faut retenir des lignes produites par une
//    commande : leur nombre, et si l'une d'elles signale un port déjà pris.
typedef struct output output;

struct output {
  launcher *l;
  size_t nlines;
  bool isportbusy;
};

//  output__line : ajoute la ligne line au journal et met à jour *o.
static void output__line(output *o, const char *line) {
  o->nlines += 1;
  if (strstr(line, "port is already allocated") != nullptr
      || strstr(line, "ports are not available") != nullptr
      || strstr(line, "Ports are not available") != nullptr) {
    o->isportbusy = true;
  }
  wchar_t *s = wstr_from_utf8(line, strlen(line));
  if (s != nullptr) {
    launcher_log(o->l, s);
    free(s);
  }
}

static void output__online(void *context, const char *line) {
  output__line(context, line);
}

//  launcher__docker : exécute docker avec les paramètres args, pendant au plus
//    timeout millisecondes. tree et cancel sont transmis à cmd_run. Si o n'est
//    pas un pointeur nul, *o résume les lignes produites. Renvoie zéro si la
//    commande réussit, une valeur non nulle sinon.
static int launcher__docker(launcher *l, const wchar_t *args, DWORD timeout,
    bool tree, HANDLE cancel, output *o) {
  output local;
  if (o == nullptr) {
    o = &local;
  }
  *o = (output) {
    .l = l,
  };
  wchar_t *trace = WSTR_CAT(L"> docker ", args);
  wchar_t *cmdline = WSTR_CAT(L"\"", l->docker, L"\" ", args);
  int r = CMD_FAILURE;
  if (trace != nullptr && cmdline != nullptr) {
    launcher_log(l, trace);
    r = cmd_run(cmdline, &(cmd_setup) {
      .dir = l->project,
      .timeout = timeout,
      .tree = tree,
      .cancel = cancel,
      .online = output__online,
      .context = o,
    });
    if (r != 0) {
      wchar_t code[TEXT_LENGTH_MAX + 1];
      swprintf(code, TEXT_LENGTH_MAX + 1, L"(code %d)", r);
      launcher_log(l, r == CMD_FAILURE ? L"(commande abandonnée)" : code);
    }
  }
  free(cmdline);
  free(trace);
  return r;
}

//  launcher__docker_answers : renvoie true ou false selon que le moteur de
//    Docker répond ou non. « docker version » échoue tant qu'il n'est pas prêt.
static bool launcher__docker_answers(launcher *l) {
  return launcher__docker(l, L"version --format {{.Server.Version}}",
      15 * SECOND, false, l->cancel, nullptr) == 0;
}

//  launcher__docker_open : ouvre Docker Desktop, sans attendre qu'il soit prêt.
//    Renvoie zéro en cas de succès, une valeur non nulle en cas d'échec.
static int launcher__docker_open(launcher *l) {
  //  Les anciennes versions ne connaissent pas cette commande, qui a l'avantage
  //    de laisser StudyHub au premier plan.
  if (launcher__docker(l, L"desktop start --detach", 30 * SECOND, false,
      l->cancel, nullptr) == 0) {
    return 0;
  }
  wchar_t *path = launcher__find(L"Docker Desktop.exe",
      &FOLDERID_ProgramFiles, L"\\Docker\\Docker\\",
      &FOLDERID_LocalAppData, L"\\Programs\\DockerDesktop\\");
  wchar_t *cmdline
    = (path == nullptr ? nullptr : WSTR_CAT(L"\"", path, L"\""));
  int r = launcher__detach(l, cmdline);
  free(cmdline);
  free(path);
  return r;
}

//  launcher__start_docker : attend que Docker soit prêt, après l'avoir ouvert
//    si besoin. Renvoie zéro en cas de succès, une valeur non nulle en cas
//    d'échec.
static int launcher__start_docker(launcher *l) {
  launcher__report(l, LAUNCHER_DOCKER, LAUNCHER_RUNNING, L"Vérification…");
  if (l->docker == nullptr) {
    l->docker = launcher__find(L"docker.exe",
        &FOLDERID_ProgramFiles, L"\\Docker\\Docker\\resources\\bin\\",
        &FOLDERID_LocalAppData, L"\\Programs\\DockerDesktop\\resources\\bin\\");
  }
  if (l->docker == nullptr) {
    return launcher__fail(l, LAUNCHER_DOCKER,
        L"Docker Desktop n'est pas installé. Installe-le, puis réessaie.",
        L"https://www.docker.com/products/docker-desktop/");
  }
  if (!launcher__docker_answers(l)) {
    launcher__report(l, LAUNCHER_DOCKER, LAUNCHER_RUNNING,
        L"Ouverture de Docker Desktop…");
    if (launcher__sleep(l, 0) != 0) {
      return -1;
    }
    if (launcher__docker_open(l) != 0) {
      return launcher__fail(l, LAUNCHER_DOCKER,
          L"Docker Desktop ne s'ouvre pas. Ouvre-le toi-même, puis réessaie.",
          nullptr);
    }
    l->started = true;
    ULONGLONG start = GetTickCount64();
    while (!launcher__docker_answers(l)) {
      ULONGLONG elapsed = GetTickCount64() - start;
      if (elapsed > 5 * MINUTE) {
        return launcher__fail(l, LAUNCHER_DOCKER,
            L"Docker Desktop ne répond pas après 5 minutes. Ouvre sa fenêtre :"
            L" il attend peut-être une réponse de ta part.", nullptr);
      }
      wchar_t text[TEXT_LENGTH_MAX + 1];
      swprintf(text, TEXT_LENGTH_MAX + 1, L"Docker Desktop démarre… %u s",
          (unsigned int) (elapsed / SECOND));
      launcher__report(l, LAUNCHER_DOCKER, LAUNCHER_RUNNING, text);
      if (launcher__sleep(l, RETRY_DELAY) != 0) {
        return -1;
      }
    }
  }
  launcher__report(l, LAUNCHER_DOCKER, LAUNCHER_DONE, L"Prêt");
  return 0;
}

//- OLLAMA ----v---v---v---v---v---v---v---v---v---v---v---v---v---v---v---v---v

//  launcher__skip_ollama : signale que StudyHub fonctionnera sans IA locale.
static void launcher__skip_ollama(launcher *l, const wchar_t *text) {
  launcher_log(l, text);
  launcher__report(l, LAUNCHER_OLLAMA, LAUNCHER_SKIPPED, text);
}

//  launcher__start_ollama : attend qu'Ollama soit prêt, après l'avoir ouvert si
//    besoin. L'IA locale est facultative : un échec est signalé sans empêcher
//    la suite du démarrage.
static void launcher__start_ollama(launcher *l) {
  launcher__report(l, LAUNCHER_OLLAMA, LAUNCHER_RUNNING, L"Vérification…");
  if (!http_answers(OLLAMA_PORT, OLLAMA_PATH)) {
    if (l->ollama == nullptr) {
      l->ollama = launcher__find(L"ollama app.exe",
          &FOLDERID_LocalAppData, L"\\Programs\\Ollama\\", nullptr, nullptr);
    }
    if (l->ollama == nullptr) {
      launcher__skip_ollama(l, L"Ollama n'est pas installé : StudyHub"
          L" fonctionne, mais sans IA locale");
      return;
    }
    //  Avec le paramètre hidden, seule l'icône près de l'horloge apparait.
    wchar_t *cmdline = WSTR_CAT(L"\"", l->ollama, L"\" hidden");
    int failed = launcher__detach(l, cmdline);
    free(cmdline);
    if (failed != 0) {
      launcher__skip_ollama(l,
          L"Ollama ne s'ouvre pas : l'IA locale sera absente");
      return;
    }
    launcher__report(l, LAUNCHER_OLLAMA, LAUNCHER_RUNNING,
        L"Démarre en arrière-plan…");
    ULONGLONG start = GetTickCount64();
    while (!http_answers(OLLAMA_PORT, OLLAMA_PATH)) {
      if (GetTickCount64() - start > 5 * MINUTE) {
        launcher__skip_ollama(l,
            L"Ollama ne répond pas : l'IA locale sera absente");
        return;
      }
      if (launcher__sleep(l, RETRY_DELAY) != 0) {
        return;
      }
    }
  }
  launcher__report(l, LAUNCHER_OLLAMA, LAUNCHER_DONE, L"Prête");
}

static DWORD WINAPI ollama__run(void *l) {
  launcher__start_ollama(l);
  return 0;
}

//  launcher__fork_ollama : exécute launcher__start_ollama dans un autre fil
//    d'exécution, à moins qu'il ne soit déjà en cours.
static void launcher__fork_ollama(launcher *l) {
  if (l->thread != nullptr) {
    if (WaitForSingleObject(l->thread, 0) == WAIT_TIMEOUT) {
      return;
    }
    CloseHandle(l->thread);
  }
  l->thread = CreateThread(nullptr, 0, ollama__run, l, 0, nullptr);
  if (l->thread == nullptr) {
    launcher__skip_ollama(l,
        L"Ollama n'a pas pu être vérifié : l'IA locale sera peut-être absente");
  }
}

//- CONTENEURS v---v---v---v---v---v---v---v---v---v---v---v---v---v---v---v---v

//  launcher__is_configured : renvoie true ou false selon que le fichier .env du
//    projet existe ou non.
static bool launcher__is_configured(launcher *l) {
  return GetFileAttributesW(l->env) != INVALID_FILE_ATTRIBUTES;
}

//  launcher__configure : sans effet si le projet est configuré. Exécute sinon
//    le script du projet, dans sa propre fenêtre : il crée le mot de passe de
//    la base et propose un modèle d'IA. Renvoie zéro en cas de succès, une
//    valeur non nulle en cas d'échec.
static int launcher__configure(launcher *l) {
  if (launcher__is_configured(l)) {
    return 0;
  }
  launcher__report(l, LAUNCHER_CONTAINERS, LAUNCHER_RUNNING,
      L"Réponds aux questions de la fenêtre qui vient de s'ouvrir");
  wchar_t *cmdline = WSTR_CAT(
      L"powershell.exe -NoProfile -ExecutionPolicy Bypass -File \"",
      l->project, L"\\scripts\\demarrer.ps1\" -ConfigurationSeule");
  STARTUPINFOW startup = {
    .cb = sizeof startup,
  };
  PROCESS_INFORMATION info;
  if (cmdline != nullptr
      && CreateProcessW(nullptr, cmdline, nullptr, nullptr, FALSE,
      CREATE_NEW_CONSOLE, nullptr, l->project, &startup, &info)) {
    const HANDLE handles[] = {
      info.hProcess, l->cancel,
    };
    WaitForMultipleObjects(2, handles, FALSE, INFINITE);
    CloseHandle(info.hThread);
    CloseHandle(info.hProcess);
  }
  free(cmdline);
  if (!launcher__is_configured(l)) {
    return launcher__fail(l, LAUNCHER_CONTAINERS,
        L"La configuration n'est pas terminée. Réessaie.", nullptr);
  }
  return 0;
}

//  launcher__is_built : renvoie true ou false selon que l'empreinte s est ou
//    non celle de la dernière construction réussie.
static bool launcher__is_built(launcher *l, const char *s) {
  char buf[TEXT_LENGTH_MAX + 1];
  FILE *f = _wfopen(l->built, L"rb");
  if (f == nullptr) {
    return false;
  }
  buf[fread(buf, 1, TEXT_LENGTH_MAX, f)] = '\0';
  fclose(f);
  return strcmp(buf, s) == 0;
}

//  launcher__set_built : mémorise l'empreinte s de la construction qui vient de
//    réussir. Un échec est sans gravité : la construction sera refaite.
static void launcher__set_built(launcher *l, const char *s) {
  FILE *f = _wfopen(l->built, L"wb");
  if (f != nullptr) {
    fputs(s, f);
    fclose(f);
  }
}

//  launcher__start_containers : démarre la base, le serveur et l'interface et
//    attend qu'ils soient prêts. Les images ne sont construites que si leurs
//    sources ont changé depuis la dernière construction. Renvoie zéro en cas de
//    succès, une valeur non nulle en cas d'échec.
static int launcher__start_containers(launcher *l) {
  uint64_t h;
  char s[TEXT_LENGTH_MAX + 1];
  bool hashed = (project_fingerprint(l->project, &h) == 0);
  if (hashed) {
    snprintf(s, sizeof s, "%016" PRIx64, h);
  }
  bool built = (hashed && launcher__is_built(l, s));
  launcher__report(l, LAUNCHER_CONTAINERS, LAUNCHER_RUNNING, built
      ? L"Démarrage de la base, du serveur et de l'interface…"
      : L"Préparation de cette version. Cela peut prendre plusieurs minutes…");
  if (launcher__sleep(l, 0) != 0) {
    return -1;
  }
  atomic_store(&l->active, true);
  output o;
  if (launcher__docker(l, built
      ? L"compose --progress plain up -d --wait"
      : L"compose --progress plain up -d --wait --build",
      45 * MINUTE, true, l->cancel, &o) != 0) {
    return launcher__fail(l, LAUNCHER_CONTAINERS, o.isportbusy
        ? L"Un autre programme utilise déjà l'adresse de StudyHub. Ferme-le, ou"
        L" change STUDYHUB_PORT dans le fichier .env."
        : L"Les conteneurs n'ont pas démarré. Les détails disent pourquoi.",
        nullptr);
  }
  if (hashed && !built) {
    launcher__set_built(l, s);
  }
  launcher__report(l, LAUNCHER_CONTAINERS, LAUNCHER_DONE, L"Prêts");
  return 0;
}

//  launcher__wait_interface : attend que la page de StudyHub réponde et
//    mémorise son adresse. Renvoie zéro en cas de succès, une valeur non nulle
//    en cas d'échec.
static int launcher__wait_interface(launcher *l) {
  launcher__report(l, LAUNCHER_INTERFACE, LAUNCHER_RUNNING, L"Ouverture…");
  unsigned short int port = project_port(l->env);
  ULONGLONG start = GetTickCount64();
  while (!http_answers(port, L"/")) {
    if (GetTickCount64() - start > MINUTE) {
      return launcher__fail(l, LAUNCHER_INTERFACE,
          L"StudyHub a démarré, mais sa page ne répond pas.", nullptr);
    }
    if (launcher__sleep(l, SECOND / 2) != 0) {
      return -1;
    }
  }
  swprintf(l->address, TEXT_LENGTH_MAX + 1, L"http://localhost:%u/",
      (unsigned int) port);
  launcher__report(l, LAUNCHER_INTERFACE, LAUNCHER_DONE, L"Prête");
  return 0;
}

//- INTERFACE -v---v---v---v---v---v---v---v---v---v---v---v---v---v---v---v---v

launcher *launcher_empty(const wchar_t *project, const wchar_t *data,
    const launcher_listener *listener) {
  launcher *l = malloc(sizeof *l);
  if (l == nullptr) {
    return nullptr;
  }
  *l = (launcher) {
    .listener = *listener,
    .project = WSTR_CAT(project),
    .env = WSTR_CAT(project, L"\\.env"),
    .log = WSTR_CAT(data, L"\\demarrage.log"),
    .built = WSTR_CAT(data, L"\\construit.txt"),
    .cancel = CreateEventW(nullptr, TRUE, FALSE, nullptr),
  };
  if (l->project == nullptr || l->env == nullptr || l->log == nullptr
      || l->built == nullptr || l->cancel == nullptr) {
    launcher_dispose(&l);
    return nullptr;
  }
  //  Le dossier existe le plus souvent déjà. Le journal ne garde que la
  //    dernière exécution.
  CreateDirectoryW(data, nullptr);
  DeleteFileW(l->log);
  return l;
}

void launcher_dispose(launcher **lptr) {
  if (*lptr == nullptr) {
    return;
  }
  launcher *l = *lptr;
  if (l->thread != nullptr) {
    SetEvent(l->cancel);
    WaitForSingleObject(l->thread, INFINITE);
    CloseHandle(l->thread);
  }
  if (l->cancel != nullptr) {
    CloseHandle(l->cancel);
  }
  free(l->project);
  free(l->env);
  free(l->log);
  free(l->built);
  free(l->docker);
  free(l->ollama);
  free(l);
  *lptr = nullptr;
}

int launcher_start(launcher *l) {
  l->error = nullptr;
  l->link = nullptr;
  launcher__fork_ollama(l);
  return launcher__start_docker(l) != 0
         || launcher__configure(l) != 0
         || launcher__start_containers(l) != 0
         || launcher__wait_interface(l) != 0;
}

void launcher_cancel(launcher *l) {
  SetEvent(l->cancel);
}

int launcher_stop(launcher *l) {
  if (launcher__docker(l, L"compose stop", 2 * MINUTE, true, nullptr,
      nullptr) != 0) {
    return -1;
  }
  atomic_store(&l->active, false);
  output o;
  if (l->started
      && launcher__docker(l, L"ps -q", 15 * SECOND, false, nullptr, &o) == 0
      && o.nlines == 0) {
    launcher__docker(l, L"desktop stop", MINUTE, false, nullptr, nullptr);
  }
  return 0;
}

bool launcher_is_active(launcher *l) {
  return atomic_load(&l->active);
}

const wchar_t *launcher_error(launcher *l) {
  return l->error;
}

const wchar_t *launcher_link(launcher *l) {
  return l->link;
}

const wchar_t *launcher_address(launcher *l) {
  return l->address;
}
