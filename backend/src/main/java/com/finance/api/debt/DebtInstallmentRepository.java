package com.finance.api.debt;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

public interface DebtInstallmentRepository extends JpaRepository<DebtInstallment, UUID> {
    List<DebtInstallment> findByDebtOrderBySequenceNoAsc(Debt debt);
    Optional<DebtInstallment> findByDebtAndSequenceNo(Debt debt, int sequenceNo);
}
