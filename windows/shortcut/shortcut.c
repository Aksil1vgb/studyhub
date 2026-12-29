//  shortcut.c : partie implantation du module shortcut.

#define COBJMACROS

#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <windows.h>
#include <shlobj.h>
#include "shortcut.h"
#include "wstr.h"

//  shortcut__create : crée dans le dossier connu folder un raccourci vers le
//    programme de chemin target. Renvoie zéro en cas de succès, une valeur non
//    nulle en cas d'échec.
static int shortcut__create(const KNOWNFOLDERID *folder,
    const wchar_t *target) {
  int r = -1;
  wchar_t *dir = nullptr;
  wchar_t *path = nullptr;
  IShellLinkW *link = nullptr;
  IPersistFile *file = nullptr;
  if (FAILED(SHGetKnownFolderPath(folder, KF_FLAG_CREATE, nullptr, &dir))) {
    goto dispose;
  }
  path = WSTR_CAT(dir, L"\\StudyHub.lnk");
  if (path == nullptr
      || FAILED(CoCreateInstance(&CLSID_ShellLink, nullptr,
          CLSCTX_INPROC_SERVER, &IID_IShellLinkW, (void **) &link))
      || FAILED(IShellLinkW_SetPath(link, target))
      || FAILED(IShellLinkW_SetDescription(link, L"Ouvrir StudyHub"))
      || FAILED(IShellLinkW_QueryInterface(link, &IID_IPersistFile,
          (void **) &file))
      || FAILED(IPersistFile_Save(file, path, TRUE))) {
    goto dispose;
  }
  r = 0;
dispose:
  if (file != nullptr) {
    IPersistFile_Release(file);
  }
  if (link != nullptr) {
    IShellLinkW_Release(link);
  }
  free(path);
  CoTaskMemFree(dir);
  return r;
}

//  marker__matches : renvoie true ou false selon que le contenu du fichier de
//    chemin marker est ou non la chaine s.
static bool marker__matches(const wchar_t *marker, const char *s) {
  char buf[MAX_PATH * 4];
  FILE *f = _wfopen(marker, L"rb");
  if (f == nullptr) {
    return false;
  }
  size_t n = fread(buf, 1, sizeof buf, f);
  fclose(f);
  return n == strlen(s) && memcmp(buf, s, n) == 0;
}

int shortcut_create_once(const wchar_t *marker) {
  int r = -1;
  wchar_t target[MAX_PATH];
  DWORD n = GetModuleFileNameW(nullptr, target, MAX_PATH);
  if (n == 0 || n == MAX_PATH) {
    return -1;
  }
  char *s = wstr_to_utf8(target);
  if (s == nullptr) {
    return -1;
  }
  if (marker__matches(marker, s)) {
    r = 0;
    goto dispose;
  }
  if (shortcut__create(&FOLDERID_Desktop, target) != 0
      || shortcut__create(&FOLDERID_Programs, target) != 0) {
    goto dispose;
  }
  FILE *f = _wfopen(marker, L"wb");
  if (f == nullptr) {
    goto dispose;
  }
  r = (fputs(s, f) == EOF ? -1 : 0);
  if (fclose(f) != 0) {
    r = -1;
  }
dispose:
  free(s);
  return r;
}
