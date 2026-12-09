package com.finance.api.config;

import java.time.Clock;
import java.time.ZoneId;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * Fuso único do app (ADR 0009). "Hoje" é sempre o dia em São Paulo, não o do
 * servidor: o Render roda em UTC, e entre 21h e 0h de Brasília o UTC já está
 * no dia seguinte.
 *
 * <p>O {@link Clock} é injetado em quem precisa de "agora", para os testes
 * fixarem a hora (ex.: 23h59 e 00h01) sem depender do relógio da máquina.
 * Use {@code LocalDate.now(clock)}, nunca {@code LocalDate.now()}.
 */
@Configuration(proxyBeanMethods = false)
public class TimeConfig {

    /** Para anotações, que só aceitam constantes ({@code @Scheduled(zone = ...)}). */
    public static final String ZONE_ID = "America/Sao_Paulo";

    public static final ZoneId ZONE = ZoneId.of(ZONE_ID);

    @Bean
    Clock clock() {
        return Clock.system(ZONE);
    }
}
