package com.finance.api.debt;

import com.finance.api.card.Card;
import jakarta.persistence.LockModeType;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;

public interface DebtRepository extends JpaRepository<Debt, UUID> {
    boolean existsByCard(Card card);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    Optional<Debt> findForUpdateById(UUID id);

    List<Debt> findByPayrollDeductedTrue();

    List<Debt> findBySettlementTrue();
}
