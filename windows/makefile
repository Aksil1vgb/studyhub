# Construit ../application/StudyHub.exe avec MinGW-w64 (gcc 13 ou plus récent).
#   sous Windows (MSYS2) : make CC=gcc WINDRES=windres
#   sous Linux           : make

version = 1.0.4443.33
webview2_dir = webview2/
modules = cmd http launcher project shortcut webview window wstr
application_dir = ../application/

CC = x86_64-w64-mingw32-gcc
WINDRES = x86_64-w64-mingw32-windres
CFLAGS = -std=c2x \
  -Wall -Wconversion -Werror -Wextra -Wpedantic -Wwrite-strings \
  -O2 -finput-charset=UTF-8 \
  -DUNICODE -D_UNICODE -D_WIN32_WINNT=0x0A00 \
  $(addprefix -I,$(modules)) -isystem $(webview2_dir)
LDFLAGS = -mwindows -static -s
LDLIBS = -lcomctl32 -lole32 -lshell32 -luuid -lwinhttp
vpath %.c main $(modules)
vpath %.h $(modules)
objects = main.o $(addsuffix .o,$(modules)) studyhub.res
executable = StudyHub.exe

.PHONY: all clean

all: $(executable)
	mkdir -p $(application_dir)
	cp $(executable) $(webview2_dir)WebView2Loader.dll $(application_dir)
	cp $(webview2_dir)LICENSE.txt $(application_dir)WebView2-LICENSE.txt

clean:
	$(RM) $(objects) $(executable)

$(executable): $(objects)
	$(CC) $(LDFLAGS) $(objects) $(LDLIBS) -o $(executable)

$(objects): | $(webview2_dir)WebView2.h

main.o: main.c project.h shortcut.h window.h wstr.h
cmd.o: cmd.c cmd.h wstr.h
http.o: http.c http.h
launcher.o: launcher.c cmd.h http.h launcher.h project.h wstr.h
project.o: project.c project.h wstr.h
shortcut.o: shortcut.c shortcut.h wstr.h
webview.o: webview.c webview.h wstr.h
window.o: window.c launcher.h webview.h window.h wstr.h
wstr.o: wstr.c wstr.h

studyhub.res: main/studyhub.rc main/studyhub.ico main/studyhub.manifest
	$(WINDRES) -I main -O coff $< $@

# L'en-tête et la bibliothèque de WebView2 viennent du paquet publié par
# Microsoft. MinGW nomme EventToken.h en minuscules.
$(webview2_dir)WebView2.h:
	mkdir -p $(webview2_dir)
	curl -fsSL -o $(webview2_dir)webview2.zip https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$(version)/microsoft.web.webview2.$(version).nupkg
	unzip -jqo $(webview2_dir)webview2.zip LICENSE.txt build/native/x64/WebView2Loader.dll build/native/include/WebView2.h -d $(webview2_dir)
	echo '#include <eventtoken.h>' > $(webview2_dir)EventToken.h
	touch $@
