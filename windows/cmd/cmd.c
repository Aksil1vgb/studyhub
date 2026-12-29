//  cmd.c : partie implantation du module cmd. Les sorties de la commande sont
//    lues dans un tube anonyme.

#include <stdlib.h>
#include <string.h>
#include "cmd.h"
#include "wstr.h"

//  Toute ligne de longueur strictement supérieure à LINE_LENGTH_MAX octets est
//    découpée.
#define LINE_LENGTH_MAX 1023

//  Durée en millisecondes entre deux consultations du tube.
#define POLL_DELAY 40

//  struct reader, reader : lecture du tube, ligne par ligne. Les len premiers
//    composants de line mémorisent le début de la ligne en cours.
typedef struct reader reader;

struct reader {
  HANDLE pipe;
  const cmd_setup *setup;
  size_t len;
  char line[LINE_LENGTH_MAX + 1];
};

//  reader__flush : transmet la ligne en cours si elle n'est pas vide, puis la
//    vide.
static void reader__flush(reader *r) {
  if (r->len == 0) {
    return;
  }
  r->line[r->len] = '\0';
  r->len = 0;
  if (r->setup->online != nullptr) {
    r->setup->online(r->setup->context, r->line);
  }
}

//  reader__drain : lit tout ce que le tube contient, sans jamais attendre.
static void reader__drain(reader *r) {
  char buf[4096];
  DWORD avail;
  while (PeekNamedPipe(r->pipe, nullptr, 0, nullptr, &avail, nullptr)
      && avail > 0) {
    DWORD n;
    if (!ReadFile(r->pipe, buf, min(avail, (DWORD) sizeof buf), &n, nullptr)) {
      return;
    }
    for (DWORD k = 0; k < n; ++k) {
      if (buf[k] == '\n' || buf[k] == '\r') {
        reader__flush(r);
      } else {
        if (r->len == LINE_LENGTH_MAX) {
          reader__flush(r);
        }
        r->line[r->len] = buf[k];
        r->len += 1;
      }
    }
  }
}

//  cmd__spawn : tente de créer le processus de ligne de commande cmdline dans
//    le dossier dir, suspendu, sans fenêtre, sorties dirigées vers output.
//    output est le seul descripteur transmis. Renvoie zéro et affecte *info en
//    cas de succès. Renvoie sinon une valeur non nulle.
static int cmd__spawn(const wchar_t *cmdline, const wchar_t *dir, HANDLE output,
    PROCESS_INFORMATION *info) {
  int r = -1;
  //  CreateProcessW peut modifier la chaine : il lui faut une copie.
  wchar_t *copy = WSTR_CAT(cmdline);
  size_t size = 0;
  InitializeProcThreadAttributeList(nullptr, 1, 0, &size);
  LPPROC_THREAD_ATTRIBUTE_LIST list = malloc(size);
  if (copy == nullptr || list == nullptr
      || !InitializeProcThreadAttributeList(list, 1, 0, &size)) {
    goto dispose;
  }
  STARTUPINFOEXW startup = {
    .StartupInfo = {
      .cb = sizeof startup,
      .dwFlags = STARTF_USESTDHANDLES,
      .hStdOutput = output,
      .hStdError = output,
    },
    .lpAttributeList = list,
  };
  if (UpdateProcThreadAttribute(list, 0, PROC_THREAD_ATTRIBUTE_HANDLE_LIST,
      &output, sizeof output, nullptr, nullptr)
      && CreateProcessW(nullptr, copy, nullptr, nullptr, TRUE,
      CREATE_NO_WINDOW | CREATE_SUSPENDED | EXTENDED_STARTUPINFO_PRESENT,
      nullptr, dir, &startup.StartupInfo, info)) {
    r = 0;
  }
  DeleteProcThreadAttributeList(list);
dispose:
  free(list);
  free(copy);
  return r;
}

//  cmd__wait : attend la fin du processus en lisant ses sorties. Renvoie zéro
//    si le processus est terminé, une valeur non nulle s'il doit être
//    abandonné.
static int cmd__wait(HANDLE process, reader *r) {
  const HANDLE handles[] = {
    process, r->setup->cancel,
  };
  DWORD count = (r->setup->cancel == nullptr ? 1 : 2);
  ULONGLONG start = GetTickCount64();
  while (true) {
    DWORD w = WaitForMultipleObjects(count, handles, FALSE, POLL_DELAY);
    reader__drain(r);
    if (w == WAIT_OBJECT_0) {
      reader__flush(r);
      return 0;
    }
    if (w != WAIT_TIMEOUT || GetTickCount64() - start > r->setup->timeout) {
      return -1;
    }
  }
}

int cmd_run(const wchar_t *cmdline, const cmd_setup *setup) {
  int r = CMD_FAILURE;
  HANDLE job = nullptr;
  HANDLE input;
  HANDLE output;
  SECURITY_ATTRIBUTES inherit = {
    .nLength = sizeof inherit,
    .bInheritHandle = TRUE,
  };
  if (!CreatePipe(&input, &output, &inherit, 0)) {
    return CMD_FAILURE;
  }
  PROCESS_INFORMATION info;
  int spawned = cmd__spawn(cmdline, setup->dir, output, &info);
  CloseHandle(output);
  if (spawned != 0) {
    goto dispose;
  }
  if (setup->tree) {
    //  Le processus rejoint le groupe avant d'avoir pu en créer d'autres.
    job = CreateJobObjectW(nullptr, nullptr);
    if (job != nullptr && !AssignProcessToJobObject(job, info.hProcess)) {
      CloseHandle(job);
      job = nullptr;
    }
  }
  ResumeThread(info.hThread);
  reader rd = {
    .pipe = input,
    .setup = setup,
    .len = 0,
  };
  DWORD code;
  if (cmd__wait(info.hProcess, &rd) != 0) {
    if (job != nullptr) {
      TerminateJobObject(job, EXIT_FAILURE);
    } else {
      TerminateProcess(info.hProcess, EXIT_FAILURE);
    }
  } else if (GetExitCodeProcess(info.hProcess, &code)) {
    r = (int) code;
  }
  CloseHandle(info.hThread);
  CloseHandle(info.hProcess);
dispose:
  if (job != nullptr) {
    CloseHandle(job);
  }
  CloseHandle(input);
  return r;
}
