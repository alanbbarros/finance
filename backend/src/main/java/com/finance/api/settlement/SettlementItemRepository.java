package com.finance.api.settlement;

import java.util.Set;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

public interface SettlementItemRepository extends JpaRepository<SettlementItem, UUID> {
    boolean existsByTransaction_Id(UUID transactionId);

    @Query("select si.transaction.id from SettlementItem si where si.transaction is not null")
    Set<UUID> findSettledTransactionIds();
}
