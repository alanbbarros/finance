package com.finance.api.debt;

import java.util.List;
import java.util.Optional;
import java.util.UUID;
import com.finance.api.card.Card;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;

import jakarta.persistence.LockModeType;

public interface DebtRepository extends JpaRepository<Debt, UUID> {
    boolean existsByCard(Card card);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    Optional<Debt> findForUpdateById(UUID id);

    List<Debt> findByPayrollDeductedTrue();

    List<Debt> findBySettlementTrue();
}
