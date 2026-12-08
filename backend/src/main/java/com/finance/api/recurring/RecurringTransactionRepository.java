package com.finance.api.recurring;

import java.util.List;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import com.finance.api.card.Card;

public interface RecurringTransactionRepository extends JpaRepository<RecurringTransaction, UUID> {
    List<RecurringTransaction> findByActiveTrue();
    boolean existsByCard(Card card);
}
