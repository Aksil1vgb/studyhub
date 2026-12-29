//  StudyHub.exe : démarre ce dont StudyHub a besoin, puis l'affiche dans sa
//    propre fenêtre.

#include <stdlib.h>
#include <windows.h>
#include <objbase.h>
#include <shlobj.h>
#include "project.h"
#include "shortcut.h"
#include "window.h"
#include "wstr.h"

//  error_display : affiche le message s dans une boite de dialogue.
static void error_display(const wchar_t *s) {
  MessageBoxW(nullptr, s, L"StudyHub", MB_OK | MB_ICONERROR);
}

//  Durée en millisecondes laissée à une autre exécution du programme pour
//    montrer sa fenêtre ou pour se terminer.
#define PATIENCE 10000

//  is_first : attend que le verrou mutex soit libre ou que la fenêtre de
//    l'exécution qui le détient soit ramenée au premier plan. Renvoie true si
//    le verrou est obtenu, false sinon.
static bool is_first(HANDLE mutex) {
  ULONGLONG start = GetTickCount64();
  do {
    //  WAIT_ABANDONED : l'exécution précédente s'est terminée brutalement.
    DWORD r = WaitForSingleObject(mutex, 100);
    if (r == WAIT_OBJECT_0 || r == WAIT_ABANDONED) {
      return true;
    }
  } while (!window_bring_back() && GetTickCount64() - start < PATIENCE);
  return false;
}

int WINAPI WinMain(HINSTANCE instance, [[maybe_unused]] HINSTANCE previous,
    [[maybe_unused]] LPSTR cmdline, [[maybe_unused]] int show) {
  int r = EXIT_SUCCESS;
  wchar_t *project = nullptr;
  wchar_t *appdata = nullptr;
  wchar_t *data = nullptr;
  wchar_t *marker = nullptr;
  window *w = nullptr;
  HRESULT com = E_FAIL;
  //  Un seul programme à la fois : le verrou est partagé entre les processus.
  HANDLE mutex = CreateMutexW(nullptr, FALSE, L"Local\\StudyHub.Application");
  if (mutex == nullptr) {
    goto error_capacity;
  }
  if (!is_first(mutex)) {
    goto dispose;
  }
  project = project_find();
  if (project == nullptr) {
    error_display(L"Le dossier de StudyHub est introuvable. Laisse le dossier"
        L" « application » à l'intérieur du dossier StudyHub.");
    goto error;
  }
  com = CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED
      | COINIT_DISABLE_OLE1DDE);
  if (FAILED(com) || FAILED(SHGetKnownFolderPath(&FOLDERID_LocalAppData, 0,
      nullptr, &appdata))) {
    goto error_capacity;
  }
  data = WSTR_CAT(appdata, L"\\StudyHub");
  marker = WSTR_CAT(appdata, L"\\StudyHub\\raccourci.txt");
  if (data == nullptr || marker == nullptr) {
    goto error_capacity;
  }
  w = window_empty(instance, project, data);
  if (w == nullptr) {
    goto error_capacity;
  }
  //  Sans icône, le programme marche quand même.
  shortcut_create_once(marker);
  window_run(w);
  goto dispose;
error_capacity:
  error_display(L"StudyHub n'a pas pu s'ouvrir : Windows a refusé une"
      L" ressource. Ferme quelques programmes, puis réessaie.");
  goto error;
error:
  r = EXIT_FAILURE;
  goto dispose;
dispose:
  window_dispose(&w);
  free(marker);
  free(data);
  CoTaskMemFree(appdata);
  if (SUCCEEDED(com)) {
    CoUninitialize();
  }
  free(project);
  if (mutex != nullptr) {
    //  Sans effet si le verrou est détenu par une autre exécution.
    ReleaseMutex(mutex);
    CloseHandle(mutex);
  }
  return r;
}
