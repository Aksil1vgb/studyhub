package fr.studyhub.ai;

import reactor.core.publisher.Mono;
import reactor.core.publisher.Sinks;

/** Permet d'arrêter une génération depuis une autre requête. */
public final class StopSignal {

    private final Sinks.Empty<Void> sink = Sinks.empty();
    private volatile boolean requested;

    public void request() {
        requested = true;
        sink.tryEmitEmpty();
    }

    public boolean isRequested() {
        return requested;
    }

    Mono<Void> asMono() {
        return sink.asMono();
    }
}
