package com.finance.api.support;

import static java.nio.charset.StandardCharsets.UTF_8;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.URI;
import java.time.Duration;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Healthchecks.io de mentira: servidor HTTP local que guarda cada aviso recebido como
 * {@code "POST /ping-key/slug?create=1"} (mais {@code " corpo"}, se houver). Rede de verdade,
 * para os testes exercitarem também o timeout.
 */
public final class FakeHealthchecks implements AutoCloseable {

    private final HttpServer server;
    private final ExecutorService executor = Executors.newCachedThreadPool();
    private final List<String> pings = new CopyOnWriteArrayList<>();
    private volatile int status = 200;
    private volatile Duration delay = Duration.ZERO;
    private volatile boolean closed;

    private FakeHealthchecks() {
        try {
            server = HttpServer.create(new InetSocketAddress(InetAddress.getByName("127.0.0.1"), 0), 0);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
        // Uma thread por requisição: a resposta lenta de um teste não segura a próxima.
        server.setExecutor(executor);
        server.createContext("/", this::handle);
        server.start();
    }

    public static FakeHealthchecks start() {
        return new FakeHealthchecks();
    }

    public String baseUrl() {
        return "http://127.0.0.1:" + server.getAddress().getPort();
    }

    /** Avisos recebidos até agora, na ordem de chegada. */
    public List<String> pings() {
        return List.copyOf(pings);
    }

    public void respondWith(int status) {
        this.status = status;
    }

    public void delayResponses(Duration delay) {
        this.delay = delay;
    }

    /** Para de atender: a porta fecha e a conexão é recusada. */
    @Override
    public void close() {
        if (!closed) {
            closed = true;
            server.stop(0);
            executor.shutdownNow();
        }
    }

    private void handle(HttpExchange exchange) throws IOException {
        try {
            URI uri = exchange.getRequestURI();
            String body = new String(exchange.getRequestBody().readAllBytes(), UTF_8);
            pings.add(exchange.getRequestMethod()
                    + " " + uri.getRawPath()
                    + (uri.getRawQuery() == null ? "" : "?" + uri.getRawQuery())
                    + (body.isEmpty() ? "" : " " + body));
            Thread.sleep(delay);
            byte[] response = "OK".getBytes(UTF_8);
            exchange.sendResponseHeaders(status, response.length);
            exchange.getResponseBody().write(response);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } finally {
            exchange.close();
        }
    }
}
