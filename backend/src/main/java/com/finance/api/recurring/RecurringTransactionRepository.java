package com.finance.api.recurring;

import com.finance.api.card.Card;
import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface RecurringTransactionRepository extends JpaRepository<RecurringTransaction, UUID> {
    List<RecurringTransaction> findByActiveTrue();

    boolean existsByCard(Card card);
}
