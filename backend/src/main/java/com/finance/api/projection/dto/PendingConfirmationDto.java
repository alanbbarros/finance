package com.finance.api.projection.dto;

import java.time.LocalDate;
import java.util.UUID;

/**
 * Lançamento atrasado que ainda não foi marcado como feito: a tela e o bot
 * perguntam "recebeu?" ou "pagou?" e, com o sim, marcam pelo fluxo de sempre
 * ({@code POST /transactions/{id}/mark-done}).
 *
 * @param id o lançamento
 * @param kind {@code income} (entrada: a projeção já a conta como a receber)
 *     ou {@code payment} (conta da conta: o Livre e a projeção já a descontam)
 * @param amount valor do lançamento, com sinal (entrada &gt; 0, conta &lt; 0)
 */
public record PendingConfirmationDto(UUID id, String kind, LocalDate date, String label, double amount) {}
