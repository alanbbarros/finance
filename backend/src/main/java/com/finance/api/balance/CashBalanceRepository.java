package com.finance.api.balance;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.Optional;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/** Saldo-base da conta: o saldo consolidado no início de uma data, antes dos movimentos do dia. */
@Repository
public class CashBalanceRepository {

    private final JdbcClient jdbc;

    public CashBalanceRepository(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public Optional<BalanceReference> find() {
        return jdbc.sql("SELECT reference_date, amount FROM cash_balance_reference WHERE id = 1")
                .query((rs, row) -> new BalanceReference(
                        rs.getObject("reference_date", LocalDate.class), rs.getBigDecimal("amount")))
                .optional();
    }

    public record BalanceReference(LocalDate date, BigDecimal amount) {}
}
