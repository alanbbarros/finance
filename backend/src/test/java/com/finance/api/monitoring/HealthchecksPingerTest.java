package com.finance.api.monitoring;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.finance.api.support.FakeHealthchecks;
import java.net.URI;
import java.time.Duration;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.TransactionSystemException;
import org.springframework.transaction.support.AbstractPlatformTransactionManager;
import org.springframework.transaction.support.DefaultTransactionStatus;
import org.springframework.transaction.support.TransactionTemplate;

/** Aviso das rotinas diárias ao Healthchecks.io (ADR 0023), contra um servidor HTTP local. */
@ExtendWith(OutputCaptureExtension.class)
class HealthchecksPingerTest {

    // Fictícia. A de verdade só existe no Render.
    private static final String KEY = "chave-de-teste";
    private static final String SLUG = "finance-teste";
    private static final String SUCCESS = "POST /chave-de-teste/finance-teste?create=1";

    // Timeout curto para o teste do servidor lento não demorar.
    private static final Duration TIMEOUT = Duration.ofMillis(500);

    private final FakeHealthchecks server = FakeHealthchecks.start();
    private final HealthchecksPinger pinger = pinger(KEY);
    private final AtomicBoolean ran = new AtomicBoolean();

    @AfterEach
    void stopServer() {
        server.close();
    }

    private HealthchecksPinger pinger(String key) {
        return new HealthchecksPinger(new HealthchecksProperties(key, URI.create(server.baseUrl())), TIMEOUT);
    }

    private void job() {
        ran.set(true);
    }

    @Test
    void finishedJobPingsItsCheckAndCreatesItOnTheFirstPing() {
        pinger.run(SLUG, this::job);

        assertThat(ran).isTrue();
        assertThat(server.pings()).containsExactly(SUCCESS);
    }

    @Test
    void failedJobPingsFailWithTheExceptionTypeAndRethrowsIt() {
        IllegalStateException failure = new IllegalStateException("mensagem que pode ter dado do banco");

        assertThatThrownBy(() -> pinger.run(SLUG, () -> {
                    throw failure;
                }))
                .isSameAs(failure);

        // Só o tipo vai no corpo, nunca a mensagem.
        assertThat(server.pings())
                .containsExactly("POST /chave-de-teste/finance-teste/fail?create=1 java.lang.IllegalStateException");
    }

    @Test
    void emptyKeyRunsTheJobWithoutAnyCall() {
        HealthchecksPinger off = pinger(" ");
        IllegalStateException failure = new IllegalStateException();

        off.run(SLUG, this::job);
        assertThatThrownBy(() -> off.run(SLUG, () -> {
                    throw failure;
                }))
                .isSameAs(failure);

        assertThat(ran).isTrue();
        assertThat(server.pings()).isEmpty();
    }

    @Test
    void unreachableServerNeitherBreaksTheJobNorLogsTheKey(CapturedOutput output) {
        server.close();

        pinger.run(SLUG, this::job);

        assertThat(ran).isTrue();
        assertThat(output).contains("Healthchecks.io: aviso finance-teste não saiu");
        assertThat(output).doesNotContain(KEY);
    }

    @Test
    void errorResponseOnlyLogsAWarning(CapturedOutput output) {
        server.respondWith(500);

        pinger.run(SLUG, this::job);

        assertThat(ran).isTrue();
        assertThat(output).contains("Healthchecks.io: aviso finance-teste recusado (HTTP 500)");
        assertThat(output).doesNotContain(KEY);
    }

    @Test
    void slowServerDoesNotHoldTheJob(CapturedOutput output) {
        server.delayResponses(Duration.ofSeconds(10));
        long start = System.nanoTime();

        pinger.run(SLUG, this::job);

        assertThat(Duration.ofNanos(System.nanoTime() - start)).isLessThan(Duration.ofSeconds(5));
        assertThat(ran).isTrue();
        assertThat(output).contains("Healthchecks.io: aviso finance-teste não saiu");
    }

    @Test
    void propertiesNeverPrintTheKey() {
        assertThat(new HealthchecksProperties(KEY, URI.create(server.baseUrl())).toString())
                .doesNotContain(KEY);
    }

    @Nested
    class InsideATransaction {

        private final FakeTransactionManager transactionManager = new FakeTransactionManager();
        private final TransactionTemplate transaction = new TransactionTemplate(transactionManager);

        @Test
        void successPingWaitsForTheCommit() {
            AtomicReference<List<String>> pingsAtCommit = new AtomicReference<>();
            transactionManager.onCommit = () -> pingsAtCommit.set(server.pings());

            transaction.executeWithoutResult(status -> pinger.run(SLUG, HealthchecksPingerTest.this::job));

            assertThat(pingsAtCommit.get()).isEmpty();
            assertThat(server.pings()).containsExactly(SUCCESS);
        }

        @Test
        void failedCommitPingsFail() {
            transactionManager.onCommit = () -> {
                throw new TransactionSystemException("commit falhou");
            };

            assertThatThrownBy(() -> transaction.executeWithoutResult(
                            status -> pinger.run(SLUG, HealthchecksPingerTest.this::job)))
                    .isInstanceOf(TransactionSystemException.class);

            assertThat(server.pings()).containsExactly("POST /chave-de-teste/finance-teste/fail?create=1 rollback");
        }

        @Test
        void rolledBackTransactionPingsFail() {
            transaction.executeWithoutResult(status -> {
                pinger.run(SLUG, HealthchecksPingerTest.this::job);
                status.setRollbackOnly();
            });

            assertThat(server.pings()).containsExactly("POST /chave-de-teste/finance-teste/fail?create=1 rollback");
        }

        @Test
        void failedJobPingsFailOnceBeforeTheRollback() {
            IllegalStateException failure = new IllegalStateException();

            assertThatThrownBy(() -> transaction.executeWithoutResult(status -> pinger.run(SLUG, () -> {
                        throw failure;
                    })))
                    .isSameAs(failure);

            assertThat(server.pings())
                    .containsExactly(
                            "POST /chave-de-teste/finance-teste/fail?create=1 java.lang.IllegalStateException");
        }
    }

    /** Transação sem banco: só o ciclo de commit e rollback, com os callbacks do Spring. */
    private static final class FakeTransactionManager extends AbstractPlatformTransactionManager {

        Runnable onCommit = () -> {};

        @Override
        protected Object doGetTransaction() {
            return new Object();
        }

        @Override
        protected void doBegin(Object transaction, TransactionDefinition definition) {}

        @Override
        protected void doCommit(DefaultTransactionStatus status) {
            onCommit.run();
        }

        @Override
        protected void doRollback(DefaultTransactionStatus status) {}
    }
}
