//  wstr.h : partie interface d'un module de chaines de caractères larges, le
//    type de chaines de l'API Windows.

#ifndef WSTR__H
#define WSTR__H

#include <stdlib.h>
#include <wchar.h>

//  WSTR_CAT(...) : appelle wstr_cat en terminant la liste par un pointeur nul.
#define WSTR_CAT(...) wstr_cat(__VA_ARGS__, nullptr)

//  wstr_cat : tente d'allouer une zone mémoire contenant la concaténation de la
//    chaine pointée par s et des chaines dont les adresses, de type « const
//    wchar_t * », figurent dans la liste variable. La liste doit être terminée
//    par un pointeur nul. Renvoie un pointeur nul en cas de dépassement de
//    capacité. Renvoie sinon l'adresse de la zone.
extern wchar_t *wstr_cat(const wchar_t *s, ...);

//  wstr_from_utf8 : tente d'allouer une zone mémoire contenant la conversion
//    des n premiers octets de s, codés en UTF-8. Renvoie un pointeur nul en cas
//    d'échec. Renvoie sinon l'adresse de la zone.
extern wchar_t *wstr_from_utf8(const char *s, size_t n);

//  wstr_to_utf8 : tente d'allouer une zone mémoire contenant la conversion en
//    UTF-8 de la chaine pointée par s. Renvoie un pointeur nul en cas d'échec.
//    Renvoie sinon l'adresse de la zone.
extern char *wstr_to_utf8(const wchar_t *s);

//  wstr_is_web : renvoie true ou false selon que la chaine pointée par s débute
//    ou non par « http:// » ou « https:// ».
extern bool wstr_is_web(const wchar_t *s);

#endif
