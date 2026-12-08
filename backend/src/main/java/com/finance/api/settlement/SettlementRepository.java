package com.finance.api.settlement;

import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

public interface SettlementRepository extends JpaRepository<Settlement, UUID> {

    Optional<Settlement> findByMonthKey(String monthKey);

    boolean existsByMonthKey(String monthKey);
}
