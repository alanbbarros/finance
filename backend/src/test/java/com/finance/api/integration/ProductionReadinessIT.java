package com.finance.api.integration;

import static org.assertj.core.api.Assertions.assertThat;

import com.finance.api.support.PostgresIntegrationTest;
import com.zaxxer.hikari.HikariDataSource;
import java.sql.SQLException;
import javax.sql.DataSource;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.health.actuate.endpoint.HealthEndpointGroup;
import org.springframework.boot.health.actuate.endpoint.HealthEndpointGroups;

/**
 * Garante as regras que deixam o Neon suspender o banco quando ninguém usa o
 * app (ADR 0018/0023): o liveness não consulta o banco e o pool não guarda
 * conexão ociosa.
 */
class ProductionReadinessIT extends PostgresIntegrationTest {

    @Autowired
    HealthEndpointGroups healthGroups;

    @Autowired
    DataSource dataSource;

    @Test
    void livenessDoesNotQueryTheDatabase() {
        HealthEndpointGroup liveness = healthGroups.get("liveness");

        assertThat(liveness).isNotNull();
        assertThat(liveness.isMember("livenessState")).isTrue();
        assertThat(liveness.isMember("db")).isFalse();
    }

    @Test
    void readinessChecksTheDatabase() {
        HealthEndpointGroup readiness = healthGroups.get("readiness");

        assertThat(readiness).isNotNull();
        assertThat(readiness.isMember("readinessState")).isTrue();
        assertThat(readiness.isMember("db")).isTrue();
    }

    @Test
    void poolKeepsNoIdleConnections() throws SQLException {
        HikariDataSource pool = dataSource.unwrap(HikariDataSource.class);

        assertThat(pool.getMinimumIdle()).isZero();
        assertThat(pool.getIdleTimeout()).isEqualTo(60_000);
    }
}
