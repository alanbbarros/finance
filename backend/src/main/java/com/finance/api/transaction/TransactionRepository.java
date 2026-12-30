package com.finance.api.transaction;

import com.finance.api.card.Card;
import com.finance.api.recurring.RecurringTransaction;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;

public interface TransactionRepository extends JpaRepository<Transaction, UUID> {

    /** No mesmo dia, em ordem de cadastro: as telas contam com isso para mostrar o mais recente. */
    Sort DEFAULT_SORT = Sort.by(Sort.Order.asc("date"), Sort.Order.asc("createdAt"), Sort.Order.asc("id"));

    @EntityGraph(attributePaths = {"card", "recurring"})
    List<Transaction> findAllBy(Sort sort);

    @EntityGraph(attributePaths = {"card", "recurring"})
    Optional<Transaction> findWithRelationsById(UUID id);

    boolean existsByRecurringAndDate(RecurringTransaction recurring, LocalDate date);

    boolean existsByCard(Card card);

    List<Transaction> findByCardAndDateLessThanEqualOrderByDateAscIdAsc(Card card, LocalDate date);

    void deleteByRecurring_IdAndStatusAndDateGreaterThanEqual(UUID recurringId, String status, LocalDate date);

    @EntityGraph(attributePaths = {"card", "recurring"})
    List<Transaction> findByCardAndDateBetweenOrderByDateAscIdAsc(Card card, LocalDate start, LocalDate end);

    @EntityGraph(attributePaths = {"card", "recurring"})
    List<Transaction> findByThirdPartyTrueAndDateLessThanEqualOrderByDateAscIdAsc(LocalDate date);
}
