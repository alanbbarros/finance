package com.finance.api.support;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;

import com.finance.api.monitoring.HealthchecksPinger;

/** {@link HealthchecksPinger} para testes de unidade das rotinas diárias. */
public final class TestHealthchecks {

    private TestHealthchecks() {}

    /**
     * Mock que roda a rotina de verdade e não chama nada: o teste confere o check com
     * {@code verify(pinger).run(eq("slug"), any())}.
     */
    public static HealthchecksPinger mockPinger() {
        HealthchecksPinger pinger = mock(HealthchecksPinger.class);
        doAnswer(invocation -> {
                    invocation.getArgument(1, Runnable.class).run();
                    return null;
                })
                .when(pinger)
                .run(anyString(), any(Runnable.class));
        return pinger;
    }
}
