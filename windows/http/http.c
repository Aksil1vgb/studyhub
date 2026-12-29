//  http.c : partie implantation du module http, à l'aide de WinHTTP.

#include <windows.h>
#include <winhttp.h>
#include "http.h"

#define TIMEOUT 3000

bool http_answers(unsigned short int port, const wchar_t *path) {
  bool r = false;
  HINTERNET connection = nullptr;
  HINTERNET request = nullptr;
  HINTERNET session = WinHttpOpen(L"StudyHub", WINHTTP_ACCESS_TYPE_NO_PROXY,
      nullptr, nullptr, 0);
  if (session == nullptr
      || !WinHttpSetTimeouts(session, TIMEOUT, TIMEOUT, TIMEOUT, TIMEOUT)) {
    goto dispose;
  }
  connection = WinHttpConnect(session, L"127.0.0.1", port, 0);
  if (connection == nullptr) {
    goto dispose;
  }
  request = WinHttpOpenRequest(connection, L"GET", path, nullptr, nullptr,
      nullptr, 0);
  DWORD status = 0;
  DWORD size = sizeof status;
  r = request != nullptr
      && WinHttpSendRequest(request, nullptr, 0, nullptr, 0, 0, 0)
      && WinHttpReceiveResponse(request, nullptr)
      && WinHttpQueryHeaders(request,
      WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER, nullptr, &status,
      &size, nullptr)
      && status == HTTP_STATUS_OK;
dispose:
  if (request != nullptr) {
    WinHttpCloseHandle(request);
  }
  if (connection != nullptr) {
    WinHttpCloseHandle(connection);
  }
  if (session != nullptr) {
    WinHttpCloseHandle(session);
  }
  return r;
}
