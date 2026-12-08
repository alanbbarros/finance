package com.finance.api.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.finance.api.debt.Debt;
import com.finance.api.debt.DebtInstallment;
import com.finance.api.debt.DebtRepository;
import com.finance.api.settlement.Settlement;
import com.finance.api.settlement.SettlementService;
import com.finance.api.support.PostgresIntegrationTest;
import com.finance.api.transaction.Transaction;
import com.finance.api.transaction.TransactionRepository;
import java.math.BigDecimal;
import java.time.LocalDate;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

/** Acerto mensal: parcelas do terceiro menos as compras dele viram um único Pix. */
class SettlementIT extends PostgresIntegrationTest {

    private static final String MONTH = "2026-06";
    private static final LocalDate SETTLED_ON = LocalDate.of(2026, 6, 30);

    @Autowired
    DebtRepository debts;

    @Autowired
    TransactionRepository transactions;

    @Autowired
    SettlementService service;

    private Debt debt;
    private Transaction thirdPartyPurchase;

    @BeforeEach
    void setUp() {
        debt = TestDebts.debt("Financiamento", 2, "300.00", LocalDate.of(2026, 6, 10));
        debt.setSettlement(true);
        debts.saveAndFlush(debt);

        thirdPartyPurchase = new Transaction();
        thirdPartyPurchase.setDate(LocalDate.of(2026, 6, 3));
        thirdPartyPurchase.setAmount(new BigDecimal("-80.00"));
        thirdPartyPurchase.setCategory("familia");
        thirdPartyPurchase.setLabel("Farmácia");
        thirdPartyPurchase.setStatus("done");
        thirdPartyPurchase.setThirdParty(true);
        transactions.saveAndFlush(thirdPartyPurchase);
    }

    @Test
    void confirmCreatesSinglePixNettingThirdPartyPurchases() {
        Settlement settlement = service.confirm(MONTH, SETTLED_ON, BigDecimal.ZERO, null);

        assertThat(settlement.getTotalAmount()).isEqualByComparingTo("220.00"); // 300 - 80
        Transaction pix = settlement.getTransaction();
        assertThat(pix.getAmount()).isEqualByComparingTo("-220.00");
        assertThat(pix.getType()).isEqualTo(Transaction.TYPE_SETTLEMENT);
        assertThat(installments()).extracting(DebtInstallment::getStatus).containsExactly("paid", "pending");
        assertThat(service.unsettledCredits(MONTH)).isEmpty();
    }

    @Test
    void sameMonthCannotBeConfirmedTwice() {
        service.confirm(MONTH, SETTLED_ON, BigDecimal.ZERO, null);

        assertThatThrownBy(() -> service.confirm(MONTH, SETTLED_ON, BigDecimal.ZERO, null))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void undoRestoresInstallmentsAndRemovesThePix() {
        Settlement settlement = service.confirm(MONTH, SETTLED_ON, BigDecimal.ZERO, null);
        var pixId = settlement.getTransaction().getId();

        service.undo(MONTH);

        assertThat(service.findConfirmed(MONTH)).isNull();
        assertThat(transactions.findById(pixId)).isEmpty();
        assertThat(installments()).extracting(DebtInstallment::getStatus).containsExactly("pending", "pending");
        assertThat(service.unsettledCredits(MONTH))
                .extracting(Transaction::getId)
                .containsExactly(thirdPartyPurchase.getId());
    }

    private java.util.List<DebtInstallment> installments() {
        flushAndClear();
        return debts.findById(debt.getId()).orElseThrow().getInstallments();
    }
}
