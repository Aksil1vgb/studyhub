//  project.c : partie implantation du module project.

#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <windows.h>
#include "project.h"
#include "wstr.h"

#define PORT_DEFAULT 8090

//  Un fichier de configuration est lu dans la limite de TEXT_LENGTH_MAX octets.
#define TEXT_LENGTH_MAX 65535

//  project__read : tente d'allouer une zone mémoire contenant le début du
//    fichier de chemin path, sous forme de chaine. Renvoie un pointeur nul en
//    cas d'échec. Renvoie sinon l'adresse de la zone.
static char *project__read(const wchar_t *path) {
  FILE *f = _wfopen(path, L"rb");
  if (f == nullptr) {
    return nullptr;
  }
  char *s = malloc(TEXT_LENGTH_MAX + 1);
  if (s != nullptr) {
    s[fread(s, 1, TEXT_LENGTH_MAX, f)] = '\0';
  }
  fclose(f);
  return s;
}

//  project__is_root : renvoie true ou false selon que le dossier de chemin dir
//    est ou non celui du projet.
static bool project__is_root(const wchar_t *dir) {
  wchar_t *path = WSTR_CAT(dir, L"\\compose.yaml");
  char *s = (path == nullptr ? nullptr : project__read(path));
  bool r = (s != nullptr && strstr(s, "name: studyhub") != nullptr);
  free(s);
  free(path);
  return r;
}

wchar_t *project_find() {
  wchar_t path[MAX_PATH];
  DWORD n = GetModuleFileNameW(nullptr, path, MAX_PATH);
  if (n == 0 || n == MAX_PATH) {
    return nullptr;
  }
  wchar_t *p;
  while ((p = wcsrchr(path, L'\\')) != nullptr) {
    *p = L'\0';
    if (project__is_root(path)) {
      return WSTR_CAT(path);
    }
  }
  return nullptr;
}

unsigned short int project_port(const wchar_t *envpath) {
  static const char key[] = "STUDYHUB_PORT=";
  unsigned long int port = 0;
  char *s = project__read(envpath);
  for (const char *p = s; p != nullptr; p = strchr(p, '\n')) {
    if (*p == '\n') {
      ++p;
    }
    if (strncmp(p, key, sizeof key - 1) == 0) {
      port = strtoul(p + sizeof key - 1, nullptr, 10);
    }
  }
  free(s);
  return port == 0 || port > 65535 ? PORT_DEFAULT : (unsigned short int) port;
}

//- EMPREINTE -v---v---v---v---v---v---v---v---v---v---v---v---v---v---v---v---v

//  Fonction de hachage FNV-1a sur 64 bits.
#define FNV_OFFSET 14695981039346656037ULL
#define FNV_PRIME 1099511628211ULL

//  fnv : poursuit le hachage h avec les n octets de la zone pointée par ptr.
static uint64_t fnv(uint64_t h, const void *ptr, size_t n) {
  const unsigned char *p = ptr;
  for (size_t k = 0; k < n; ++k) {
    h = (h ^ p[k]) * FNV_PRIME;
  }
  return h;
}

//  file__hash : renvoie le hachage du fichier de chemin path décrit par *data.
static uint64_t file__hash(const wchar_t *path, const WIN32_FIND_DATAW *data) {
  uint64_t h = fnv(FNV_OFFSET, path, wcslen(path) * sizeof(wchar_t));
  h = fnv(h, &data->nFileSizeHigh, sizeof data->nFileSizeHigh);
  h = fnv(h, &data->nFileSizeLow, sizeof data->nFileSizeLow);
  return fnv(h, &data->ftLastWriteTime, sizeof data->ftLastWriteTime);
}

//  dir__is_ignored : renvoie true ou false selon que le dossier de nom name est
//    ou non un dossier produit par une construction.
static bool dir__is_ignored(const wchar_t *name) {
  static const wchar_t * const names[] = {
    L".", L"..", L"node_modules", L"target", L"dist", L"pdfjs",
  };
  for (size_t k = 0; k < sizeof names / sizeof *names; ++k) {
    if (_wcsicmp(name, names[k]) == 0) {
      return true;
    }
  }
  return false;
}

//  dir__hash : ajoute à *hptr les hachages des fichiers situés sous le dossier
//    de chemin dir. La somme rend le résultat indépendant de l'ordre du
//    parcours. Renvoie zéro en cas de succès, une valeur non nulle en cas
//    d'échec.
static int dir__hash(const wchar_t *dir, uint64_t *hptr) {
  int r = -1;
  WIN32_FIND_DATAW data;
  wchar_t *pattern = WSTR_CAT(dir, L"\\*");
  if (pattern == nullptr) {
    return -1;
  }
  HANDLE find = FindFirstFileW(pattern, &data);
  free(pattern);
  if (find == INVALID_HANDLE_VALUE) {
    return -1;
  }
  do {
    bool isdir = (data.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) != 0;
    if (isdir && dir__is_ignored(data.cFileName)) {
      continue;
    }
    wchar_t *path = WSTR_CAT(dir, L"\\", data.cFileName);
    if (path == nullptr) {
      goto dispose;
    }
    int failed = 0;
    if (isdir) {
      failed = dir__hash(path, hptr);
    } else {
      *hptr += file__hash(path, &data);
    }
    free(path);
    if (failed != 0) {
      goto dispose;
    }
  } while (FindNextFileW(find, &data));
  if (GetLastError() == ERROR_NO_MORE_FILES) {
    r = 0;
  }
dispose:
  FindClose(find);
  return r;
}

int project_fingerprint(const wchar_t *project, uint64_t *hptr) {
  int r = -1;
  wchar_t *compose = WSTR_CAT(project, L"\\compose.yaml");
  wchar_t *backend = WSTR_CAT(project, L"\\backend");
  wchar_t *frontend = WSTR_CAT(project, L"\\frontend");
  if (compose == nullptr || backend == nullptr || frontend == nullptr) {
    goto dispose;
  }
  WIN32_FIND_DATAW data;
  HANDLE find = FindFirstFileW(compose, &data);
  if (find == INVALID_HANDLE_VALUE) {
    goto dispose;
  }
  FindClose(find);
  uint64_t h = file__hash(compose, &data);
  if (dir__hash(backend, &h) == 0 && dir__hash(frontend, &h) == 0) {
    *hptr = h;
    r = 0;
  }
dispose:
  free(compose);
  free(backend);
  free(frontend);
  return r;
}
