package com.finance.api.balance;

import com.finance.api.balance.CashBalanceRepository.BalanceReference;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/cash-balance")
public class CashBalanceController {

    private final CashBalanceRepository repository;

    public CashBalanceController(CashBalanceRepository repository) {
        this.repository = repository;
    }

    @GetMapping
    public ResponseEntity<BalanceReference> get() {
        return repository
                .find()
                .map(ResponseEntity::ok)
                .orElseGet(() -> ResponseEntity.noContent().build());
    }
}
