package com.finance.api.support;

import jakarta.persistence.EntityManager;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.transaction.annotation.Transactional;
import org.testcontainers.postgresql.PostgreSQLContainer;

/**
 * Base dos testes de integração: sobe o Spring inteiro contra um Postgres real
 * (mesma versão do docker-compose) com as migrations do Flyway aplicadas.
 *
 * <p>O container é um bean: o cache de contexto do Spring reaproveita o mesmo
 * banco entre as classes de teste. Cada teste roda numa transação desfeita ao
 * final, então um teste não enxerga os dados do outro. Antes de conferir o
 * resultado, use {@link #flushAndClear()}: sem isso a leitura volta do cache
 * do JPA, e não do que o Postgres gravou.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.NONE)
@Import(PostgresIntegrationTest.Containers.class)
@Transactional
public abstract class PostgresIntegrationTest {

    @Autowired
    private EntityManager entityManager;

    /** Grava as mudanças pendentes no banco e esvazia o cache do JPA. */
    protected void flushAndClear() {
        entityManager.flush();
        entityManager.clear();
    }

    @TestConfiguration(proxyBeanMethods = false)
    static class Containers {

        @Bean
        @ServiceConnection
        PostgreSQLContainer postgres() {
            return new PostgreSQLContainer("postgres:17-alpine");
        }
    }
}
