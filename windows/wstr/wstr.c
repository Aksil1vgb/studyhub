//  wstr.c : partie implantation du module wstr.

#include <limits.h>
#include <stdarg.h>
#include <stdint.h>
#include <windows.h>
#include "wstr.h"

wchar_t *wstr_cat(const wchar_t *s, ...) {
  size_t n = 1;
  va_list ap;
  va_start(ap, s);
  for (const wchar_t *p = s; p != nullptr; p = va_arg(ap, const wchar_t *)) {
    size_t k = wcslen(p);
    if (n > PTRDIFF_MAX / sizeof(wchar_t) - k) {
      va_end(ap);
      return nullptr;
    }
    n += k;
  }
  va_end(ap);
  wchar_t *r = malloc(n * sizeof(wchar_t));
  if (r == nullptr) {
    return nullptr;
  }
  wchar_t *q = r;
  va_start(ap, s);
  for (const wchar_t *p = s; p != nullptr; p = va_arg(ap, const wchar_t *)) {
    size_t k = wcslen(p);
    wmemcpy(q, p, k);
    q += k;
  }
  va_end(ap);
  *q = L'\0';
  return r;
}

wchar_t *wstr_from_utf8(const char *s, size_t n) {
  if (n > INT_MAX) {
    return nullptr;
  }
  //  MultiByteToWideChar refuse une longueur nulle.
  int m = (n == 0 ? 0 : MultiByteToWideChar(CP_UTF8, 0, s, (int) n, nullptr,
      0));
  if (n != 0 && m == 0) {
    return nullptr;
  }
  wchar_t *r = malloc(((size_t) m + 1) * sizeof(wchar_t));
  if (r == nullptr) {
    return nullptr;
  }
  if (n != 0) {
    MultiByteToWideChar(CP_UTF8, 0, s, (int) n, r, m);
  }
  r[m] = L'\0';
  return r;
}

char *wstr_to_utf8(const wchar_t *s) {
  int m = WideCharToMultiByte(CP_UTF8, 0, s, -1, nullptr, 0, nullptr, nullptr);
  if (m == 0) {
    return nullptr;
  }
  char *r = malloc((size_t) m);
  if (r == nullptr) {
    return nullptr;
  }
  WideCharToMultiByte(CP_UTF8, 0, s, -1, r, m, nullptr, nullptr);
  return r;
}

bool wstr_is_web(const wchar_t *s) {
  return _wcsnicmp(s, L"http://", 7) == 0 || _wcsnicmp(s, L"https://", 8) == 0;
}
