package com.finance.api.support;

import com.finance.api.config.TimeConfig;
import java.time.Clock;
import java.time.LocalDateTime;

/** Relógios fixos para os testes, sempre no fuso do app (ADR 0009). */
public final class TestClocks {

    private TestClocks() {}

    /** Relógio parado no horário de Brasília informado, ex.: {@code "2026-06-30T23:59"}. */
    public static Clock saoPaulo(String localDateTime) {
        return Clock.fixed(
                LocalDateTime.parse(localDateTime).atZone(TimeConfig.ZONE).toInstant(), TimeConfig.ZONE);
    }
}
