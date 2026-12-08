package com.finance.api.balance;

import java.math.BigDecimal;
import java.time.LocalDate;

import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/cash-balance")
public class CashBalanceController {

    private final JdbcClient jdbc;

    public CashBalanceController(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @GetMapping
    public ResponseEntity<BalanceReference> get() {
        return jdbc.sql("SELECT reference_date, amount FROM cash_balance_reference WHERE id = 1")
                .query((rs, row) -> new BalanceReference(
                        rs.getObject("reference_date", LocalDate.class), rs.getBigDecimal("amount")))
                .optional()
                .map(ResponseEntity::ok)
                .orElseGet(() -> ResponseEntity.noContent().build());
    }

    public record BalanceReference(LocalDate date, BigDecimal amount) {}
}
