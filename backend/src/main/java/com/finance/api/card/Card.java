package com.finance.api.card;

import jakarta.persistence.CascadeType;
import jakarta.persistence.CollectionTable;
import jakarta.persistence.Column;
import jakarta.persistence.ElementCollection;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.MapKeyColumn;
import jakarta.persistence.OneToMany;
import jakarta.persistence.OrderBy;
import jakarta.persistence.Table;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@Entity
@Table(name = "cards")
public class Card {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    private String name;
    private String color;
    private String last4;
    private String brand;

    @Column(name = "credit_limit")
    private BigDecimal creditLimit;

    @Column(name = "invoice_due")
    private int invoiceDue;

    @Column(name = "close_day")
    private int closeDay;

    @Column(name = "last_paid_close_date")
    private LocalDate lastPaidCloseDate;

    @ElementCollection(fetch = FetchType.EAGER)
    @CollectionTable(name = "card_paid_invoices", joinColumns = @JoinColumn(name = "card_id"))
    @MapKeyColumn(name = "close_date")
    @Column(name = "total")
    private Map<LocalDate, BigDecimal> paidInvoices = new HashMap<>();

    @OneToMany(mappedBy = "card", cascade = CascadeType.ALL, orphanRemoval = true, fetch = FetchType.EAGER)
    @OrderBy("sort asc")
    private List<CardInstallment> installments = new ArrayList<>();

    public UUID getId() {
        return id;
    }

    public void setId(UUID id) {
        this.id = id;
    }

    public String getName() {
        return name;
    }

    public void setName(String name) {
        this.name = name;
    }

    public String getColor() {
        return color;
    }

    public void setColor(String color) {
        this.color = color;
    }

    public String getLast4() {
        return last4;
    }

    public void setLast4(String last4) {
        this.last4 = last4;
    }

    public String getBrand() {
        return brand;
    }

    public void setBrand(String brand) {
        this.brand = brand;
    }

    public BigDecimal getCreditLimit() {
        return creditLimit;
    }

    public void setCreditLimit(BigDecimal creditLimit) {
        this.creditLimit = creditLimit;
    }

    public int getInvoiceDue() {
        return invoiceDue;
    }

    public void setInvoiceDue(int invoiceDue) {
        this.invoiceDue = invoiceDue;
    }

    public int getCloseDay() {
        return closeDay;
    }

    public void setCloseDay(int closeDay) {
        this.closeDay = closeDay;
    }

    public LocalDate getLastPaidCloseDate() {
        return lastPaidCloseDate;
    }

    public void setLastPaidCloseDate(LocalDate lastPaidCloseDate) {
        this.lastPaidCloseDate = lastPaidCloseDate;
    }

    public Map<LocalDate, BigDecimal> getPaidInvoices() {
        return paidInvoices;
    }

    public List<CardInstallment> getInstallments() {
        return installments;
    }

    public void setInstallments(List<CardInstallment> installments) {
        this.installments = installments;
    }
}
