//  http.h : partie interface d'un module de requêtes HTTP vers cet ordinateur.

#ifndef HTTP__H
#define HTTP__H

//  http_answers : envoie une requête GET à l'adresse 127.0.0.1, sur le port
//    port et pour le chemin path. Renvoie true ou false selon que la réponse
//    arrive ou non dans les trois secondes avec le code 200.
extern bool http_answers(unsigned short int port, const wchar_t *path);

#endif
