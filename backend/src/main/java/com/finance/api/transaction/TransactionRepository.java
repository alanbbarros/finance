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
import org.springframework.data.jpa.repository.Query;

public interface TransactionRepository extends JpaRepository<Transaction, UUID> {

    Sort DEFAULT_SORT = Sort.by(Sort.Order.asc("date"), Sort.Order.asc("id"));

    @EntityGraph(attributePaths = {"card", "recurring"})
    List<Transaction> findAllBy(Sort sort);

    @EntityGraph(attributePaths = {"card", "recurring"})
    Optional<Transaction> findWithRelationsById(UUID id);

    /**
     * A regra já tem lançamento neste mês? Vale a competência; lançamento sem
     * competência (gravado por uma versão anterior do app) vale pela data.
     */
    @Query("""
            select count(t) > 0 from Transaction t
            where t.recurring = :rule
              and (t.recurringCompetence = :competence
                   or (t.recurringCompetence is null and t.date between :monthStart and :monthEnd))
            """)
    boolean existsOccurrence(RecurringTransaction rule, String competence, LocalDate monthStart, LocalDate monthEnd);

    boolean existsByCard(Card card);

    List<Transaction> findByCardAndDateLessThanEqualOrderByDateAscIdAsc(Card card, LocalDate date);

    void deleteByRecurring_IdAndStatusAndDateGreaterThanEqual(UUID recurringId, String status, LocalDate date);

    List<Transaction> findByRecurring_IdAndStatusAndRecurringCustomizedTrueAndDateGreaterThanEqual(
            UUID recurringId, String status, LocalDate date);

    void deleteByRecurring_IdAndStatusAndRecurringCustomizedFalseAndDateGreaterThanEqual(
            UUID recurringId, String status, LocalDate date);

    @EntityGraph(attributePaths = {"card", "recurring"})
    List<Transaction> findByCardAndDateBetweenOrderByDateAscIdAsc(Card card, LocalDate start, LocalDate end);

    @EntityGraph(attributePaths = {"card", "recurring"})
    List<Transaction> findByThirdPartyTrueAndDateLessThanEqualOrderByDateAscIdAsc(LocalDate date);
}
