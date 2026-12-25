package fr.studyhub.ai;

import java.net.http.HttpClient;
import java.time.Duration;
import java.util.function.Supplier;

import fr.studyhub.shared.AiException;

import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

/** Appels courts à Ollama, hors rédaction d'une réponse. */
final class OllamaHttp {

    private OllamaHttp() {
    }

    static RestClient client(RestClient.Builder builder, String baseUrl, Duration readTimeout) {
        var http = new JdkClientHttpRequestFactory(HttpClient.newBuilder()
                .version(HttpClient.Version.HTTP_1_1).connectTimeout(Duration.ofSeconds(3)).build());
        http.setReadTimeout(readTimeout);
        return builder.baseUrl(baseUrl).requestFactory(http).build();
    }

    static <T> T call(Supplier<T> request) {
        try {
            return request.get();
        } catch (ResourceAccessException e) {
            throw AiException.unavailable(e);
        } catch (RestClientException e) {
            throw AiException.failed(e);
        }
    }
}
