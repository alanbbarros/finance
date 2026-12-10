package com.finance.api.config;

import static org.assertj.core.api.Assertions.assertThat;

import com.finance.api.auth.SessionCleanupJob;
import com.finance.api.debt.PayrollDebtService;
import com.finance.api.recurring.RecurringMaterializationService;
import java.util.Arrays;
import java.util.Objects;
import org.junit.jupiter.api.Test;
import org.springframework.scheduling.annotation.Scheduled;

/** O "hoje" e as rotinas diárias seguem Brasília, não o fuso do servidor (ADR 0009). */
class TimeZoneTest {

    @Test
    void appClockUsesSaoPaulo() {
        assertThat(new TimeConfig().clock().getZone()).isEqualTo(TimeConfig.ZONE);
    }

    @Test
    void dailyJobsRunOnSaoPauloTime() {
        assertThat(scheduledZones(PayrollDebtService.class)).containsOnly(TimeConfig.ZONE_ID);
        assertThat(scheduledZones(RecurringMaterializationService.class)).containsOnly(TimeConfig.ZONE_ID);
        assertThat(scheduledZones(SessionCleanupJob.class)).containsOnly(TimeConfig.ZONE_ID);
    }

    private static String[] scheduledZones(Class<?> type) {
        String[] zones = Arrays.stream(type.getMethods())
                .map(method -> method.getAnnotation(Scheduled.class))
                .filter(Objects::nonNull)
                .map(Scheduled::zone)
                .toArray(String[]::new);
        assertThat(zones).as("rotinas @Scheduled em %s", type.getSimpleName()).isNotEmpty();
        return zones;
    }
}
