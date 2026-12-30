package com.finance.api.transaction;

import com.finance.api.card.Card;
import com.finance.api.recurring.RecurringTransaction;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.UUID;

@Entity
@Table(name = "transactions")
public class Transaction {

    public static final String TYPE_REGULAR = "regular";
    public static final String TYPE_INVOICE_PAYMENT = "invoice_payment";
    public static final String TYPE_SETTLEMENT = "settlement";

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Column(name = "date")
    private LocalDate date;

    private BigDecimal amount;
    private String category;
    private String label;
    private String status;

    @Column(name = "type")
    private String type = TYPE_REGULAR;

    @Column(name = "third_party")
    private boolean thirdParty;

    @Column(name = "debt_payment")
    private boolean debtPayment;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "card_id")
    private Card card;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "recurring_id")
    private RecurringTransaction recurring;

    /**
     * Mês (YYYY-MM) da recorrência que este lançamento ocupa. Não muda quando a
     * ocorrência é movida para outra data.
     */
    @Column(name = "recurring_competence")
    private String recurringCompetence;

    /** Ocorrência editada à mão: editar a regra não a recria. */
    @Column(name = "recurring_customized")
    private boolean recurringCustomized;

    public UUID getId() {
        return id;
    }

    public void setId(UUID id) {
        this.id = id;
    }

    public LocalDate getDate() {
        return date;
    }

    public void setDate(LocalDate date) {
        this.date = date;
    }

    public BigDecimal getAmount() {
        return amount;
    }

    public void setAmount(BigDecimal amount) {
        this.amount = amount;
    }

    public String getCategory() {
        return category;
    }

    public void setCategory(String category) {
        this.category = category;
    }

    public String getLabel() {
        return label;
    }

    public void setLabel(String label) {
        this.label = label;
    }

    public String getStatus() {
        return status;
    }

    public void setStatus(String status) {
        this.status = status;
    }

    public String getType() {
        return type;
    }

    public void setType(String type) {
        this.type = type;
    }

    public boolean isThirdParty() {
        return thirdParty;
    }

    public void setThirdParty(boolean thirdParty) {
        this.thirdParty = thirdParty;
    }

    public boolean isDebtPayment() {
        return debtPayment;
    }

    public void setDebtPayment(boolean debtPayment) {
        this.debtPayment = debtPayment;
    }

    public boolean isSystemPayment() {
        return debtPayment || !TYPE_REGULAR.equals(type);
    }

    public Card getCard() {
        return card;
    }

    public void setCard(Card card) {
        this.card = card;
    }

    public RecurringTransaction getRecurring() {
        return recurring;
    }

    public void setRecurring(RecurringTransaction recurring) {
        this.recurring = recurring;
    }

    public String getRecurringCompetence() {
        return recurringCompetence;
    }

    public void setRecurringCompetence(String recurringCompetence) {
        this.recurringCompetence = recurringCompetence;
    }

    public boolean isRecurringCustomized() {
        return recurringCustomized;
    }

    public void setRecurringCustomized(boolean recurringCustomized) {
        this.recurringCustomized = recurringCustomized;
    }
}
