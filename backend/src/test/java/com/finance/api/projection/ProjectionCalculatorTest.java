package com.finance.api.projection;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;

import com.finance.api.balance.CashBalanceRepository.BalanceReference;
import com.finance.api.budget.dto.BudgetPlanDto;
import com.finance.api.card.dto.CardDto;
import com.finance.api.debt.dto.DebtDto;
import com.finance.api.projection.ProjectionCalculator.Inputs;
import com.finance.api.projection.dto.FreeUntilIncomeDto;
import com.finance.api.projection.dto.HorizonDto;
import com.finance.api.projection.dto.PendingConfirmationDto;
import com.finance.api.projection.dto.ProjectionDto;
import com.finance.api.transaction.dto.TransactionDto;
import java.io.IOException;
import java.math.BigDecimal;
import java.net.URISyntaxException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * Testes de referência: cada fixture em {@code src/test/resources/projection}
 * traz dados fictícios no formato da API e o resultado que o cálculo do
 * Angular (horizon.ts e companhia) dava para eles em 30, 60 e 90 dias. O
 * backend tem que dar exatamente o mesmo, ao centavo. O spec que gerou o
 * esperado (projection-reference.spec.ts) saiu junto com o horizon.ts.
 *
 * <p>Regra posterior ao porte: entrada atrasada e não marcada conta como a
 * receber na projeção, e a resposta traz a lista de pendências. Por isso o
 * esperado ganhou {@code overdueIncomes}/{@code overdueIncomeCount} e
 * {@code pendingConfirmations}, e a projeção de {@code sem-entrada-prevista}
 * soma a venda atrasada (o Livre de todas segue o do Angular).
 */
class ProjectionCalculatorTest {

    // Fixtures trazem só os campos que o cálculo usa; o resto vira null/0/false.
    private static final JsonMapper JSON = JsonMapper.builder()
            .disable(DeserializationFeature.FAIL_ON_NULL_FOR_PRIMITIVES)
            .build();
    private static final int[] WINDOWS = {30, 60, 90};

    static Stream<Arguments> fixtures() throws IOException, URISyntaxException {
        Path dir = Path.of(Objects.requireNonNull(ProjectionCalculatorTest.class.getResource("/projection"))
                .toURI());
        List<Arguments> out = new ArrayList<>();
        try (Stream<Path> files = Files.list(dir)) {
            for (Path file :
                    files.filter(f -> f.toString().endsWith(".json")).sorted().toList()) {
                for (int days : WINDOWS) out.add(Arguments.of(file.getFileName().toString(), days, file));
            }
        }
        return out.stream();
    }

    @Test
    void hasFixtures() throws Exception {
        assertThat(fixtures()).hasSizeGreaterThanOrEqualTo(WINDOWS.length * 4);
    }

    @ParameterizedTest(name = "{0} — {1} dias")
    @MethodSource("fixtures")
    void matchesTheAngularCalculation(String name, int days, Path file) throws IOException {
        JsonNode fixture = JSON.readTree(Files.readString(file));
        JsonNode reference = fixture.get("reference");
        Inputs inputs = new Inputs(
                LocalDate.parse(fixture.get("today").asString()),
                reference == null || reference.isNull() ? null : JSON.treeToValue(reference, BalanceReference.class),
                JSON.convertValue(fixture.get("transactions"), new TypeReference<List<TransactionDto>>() {}),
                JSON.convertValue(fixture.get("cards"), new TypeReference<List<CardDto>>() {}),
                JSON.convertValue(fixture.get("debts"), new TypeReference<List<DebtDto>>() {}),
                JSON.convertValue(fixture.get("budgetPlans"), new TypeReference<List<BudgetPlanDto>>() {}));

        JsonNode actual = JSON.valueToTree(ProjectionCalculator.compute(inputs, days));
        JsonNode expected = fixture.get("expected").get(String.valueOf(days));

        assertThat(normalize(actual)).isEqualTo(normalize(expected));
    }

    /** Árvore comparável: números viram BigDecimal sem zeros à direita (100 == 100.0, -0.0 == 0). */
    private static Object normalize(JsonNode node) {
        if (node == null || node.isNull()) return null;
        if (node.isNumber()) return node.decimalValue().stripTrailingZeros();
        if (node.isBoolean()) return node.booleanValue();
        if (node.isString()) return node.asString();
        if (node.isArray()) {
            List<Object> list = new ArrayList<>();
            node.forEach(item -> list.add(normalize(item)));
            return list;
        }
        Map<String, Object> map = new LinkedHashMap<>();
        for (String field : node.propertyNames()) map.put(field, normalize(node.get(field)));
        return map;
    }

    @Test
    void skipsABudgetPlanWithAnInvalidMonth() {
        BudgetPlanDto valid = plan("2026-03", "600.00");
        BudgetPlanDto invalid = plan("2026-13", "900.00");
        LocalDate today = LocalDate.of(2026, 3, 10);

        ProjectionDto withInvalid = ProjectionCalculator.compute(inputs(today, List.of(valid, invalid)), 30);

        assertThat(withInvalid).isEqualTo(ProjectionCalculator.compute(inputs(today, List.of(valid)), 30));
        assertThat(withInvalid.horizon().spending()).isNotNull();
    }

    @Test
    void projectsWithoutSpendingWhenTheOnlyPlanHasAnInvalidMonth() {
        ProjectionDto result =
                ProjectionCalculator.compute(inputs(LocalDate.of(2026, 3, 10), List.of(plan("2026-13", "900.00"))), 30);

        assertThat(result.horizon().spending()).isNull();
    }

    @Test
    void paymentOfADeletedDebtDoesNotEatTheBudget() {
        TransactionDto groceries = tx(1, "2026-12-05", "-100.00", "Mercado", "done");
        TransactionDto debtPayment = asDebtPayment(tx(2, "2026-12-06", "-400.00", "Parcela 1/3 - Empréstimo", "done"));

        ProjectionDto result = ProjectionCalculator.compute(
                new Inputs(
                        TODAY,
                        BASE,
                        List.of(groceries, debtPayment),
                        List.of(),
                        List.of(),
                        List.of(plan("2026-12", "600.00"))),
                30);

        assertThat(result.horizon().spendingMonths().getFirst().spent()).isEqualTo(100.0);
    }

    private static Inputs inputs(LocalDate today, List<BudgetPlanDto> plans) {
        return new Inputs(today, null, List.of(), List.of(), List.of(), plans);
    }

    private static BudgetPlanDto plan(String monthKey, String ceiling) {
        return new BudgetPlanDto(
                monthKey,
                List.of(),
                List.of(),
                List.of(new BudgetPlanDto.Categoria(
                        "mercado", "Mercado", new BigDecimal(ceiling), "#2f855a", "cart", "essencial")),
                List.of());
    }

    // ─── Entrada atrasada e não marcada ───────────────────────────────────────
    // Hoje = 16/12, saldo-base de 1.000,00 no dia 1. Valores inventados.

    private static final LocalDate TODAY = LocalDate.of(2026, 12, 16);
    private static final BalanceReference BASE =
            new BalanceReference(LocalDate.of(2026, 12, 1), new BigDecimal("1000.00"));

    @Test
    void countsAnOverdueUnconfirmedIncomeAsReceivableInTheProjection() {
        TransactionDto salary = tx(1, "2026-12-15", "3000.00", "Salário", "scheduled");
        TransactionDto rent = tx(2, "2026-12-20", "-800.00", "Aluguel", "scheduled");

        ProjectionDto result = compute(List.of(salary, rent), 30);

        assertThat(result.balance()).isEqualTo(1000.0);
        assertThat(result.horizon().incomes()).isEqualTo(3000.0);
        assertThat(result.horizon().incomeCount()).isEqualTo(1);
        assertThat(result.horizon().overdueIncomes()).isEqualTo(3000.0);
        assertThat(result.horizon().overdueIncomeCount()).isEqualTo(1);
        assertThat(result.horizon().leftoverWithoutSpending()).isEqualTo(3200.0);
        assertThat(result.pendingConfirmations())
                .containsExactly(new PendingConfirmationDto(
                        id(1), ProjectionCalculator.CONFIRM_INCOME, LocalDate.of(2026, 12, 15), "Salário", 3000.0));
    }

    @Test
    void keepsTheLeftoverWhenTheForgottenSalaryIsMarkedAsReceived() {
        // O exemplo do PR: antes de marcar, a sobra já conta o salário; marcar só o move para o saldo.
        TransactionDto rent = tx(2, "2026-12-20", "-800.00", "Aluguel", "scheduled");
        TransactionDto next = tx(3, "2027-01-15", "3000.00", "Salário", "scheduled");

        ProjectionDto forgotten =
                compute(List.of(tx(1, "2026-12-15", "3000.00", "Salário", "scheduled"), rent, next), 30);
        ProjectionDto marked = compute(List.of(tx(1, "2026-12-15", "3000.00", "Salário", "done"), rent, next), 30);

        assertThat(forgotten.balance()).isEqualTo(1000.0);
        assertThat(forgotten.freeUntilIncome().free()).isEqualTo(200.0);
        assertThat(forgotten.horizon().incomes()).isEqualTo(6000.0);
        assertThat(forgotten.horizon().leftoverWithoutSpending()).isEqualTo(6200.0);
        assertThat(marked.balance()).isEqualTo(4000.0);
        assertThat(marked.freeUntilIncome().free()).isEqualTo(3200.0);
        assertThat(marked.horizon().incomes()).isEqualTo(3000.0);
        assertThat(marked.horizon().leftoverWithoutSpending()).isEqualTo(6200.0);
        assertThat(marked.pendingConfirmations()).isEmpty();
    }

    @Test
    void addsOverdueIncomesToTheOnesInsideTheWindow() {
        TransactionDto late = tx(1, "2026-12-15", "3000.00", "Salário", "scheduled");
        TransactionDto next = tx(2, "2027-01-05", "1200.00", "Adiantamento", "scheduled");
        TransactionDto outside = tx(3, "2027-02-15", "3000.00", "Salário", "scheduled");

        HorizonDto horizon = compute(List.of(late, next, outside), 30).horizon();

        assertThat(horizon.incomes()).isEqualTo(4200.0);
        assertThat(horizon.incomeCount()).isEqualTo(2);
        assertThat(horizon.overdueIncomes()).isEqualTo(3000.0);
        assertThat(horizon.overdueIncomeCount()).isEqualTo(1);
    }

    @Test
    void countsAnOverdueIncomeUpToTheLookbackAndForgetsOlderOnes() {
        LocalDate limit = TODAY.minusDays(ProjectionCalculator.OVERDUE_INCOME_LOOKBACK_DAYS);
        TransactionDto atLimit = tx(1, limit.toString(), "500.00", "Reembolso", "scheduled");
        TransactionDto tooOld = tx(2, limit.minusDays(1).toString(), "700.00", "Freela", "scheduled");

        // Sem saldo-base: só o recorte de 120 dias vale.
        ProjectionDto result = ProjectionCalculator.compute(
                new Inputs(TODAY, null, List.of(atLimit, tooOld), List.of(), List.of(), List.of()), 30);

        assertThat(result.horizon().overdueIncomes()).isEqualTo(500.0);
        assertThat(result.horizon().overdueIncomeCount()).isEqualTo(1);
        assertThat(result.horizon().incomes()).isEqualTo(500.0);
        assertThat(result.pendingConfirmations())
                .extracting(PendingConfirmationDto::id)
                .containsExactly(id(1));
    }

    @Test
    void doesNotCountAnOverdueIncomeDatedBeforeTheBalanceReference() {
        // O saldo-base de 01/12 já tem o que caiu antes dele; o do próprio dia 1 ainda não.
        TransactionDto before = tx(1, "2026-11-30", "3000.00", "Salário", "scheduled");
        TransactionDto onTheDay = tx(2, "2026-12-01", "150.00", "Reembolso", "scheduled");

        ProjectionDto result = compute(List.of(before, onTheDay), 30);

        assertThat(result.horizon().overdueIncomes()).isEqualTo(150.0);
        assertThat(result.horizon().incomes()).isEqualTo(150.0);
        assertThat(result.pendingConfirmations())
                .extracting(PendingConfirmationDto::id)
                .containsExactly(id(2));
    }

    @Test
    void anOverdueIncomeMarkedAsReceivedIsBalanceNotReceivable() {
        TransactionDto salary = tx(1, "2026-12-15", "3000.00", "Salário", "done");

        ProjectionDto result = compute(List.of(salary), 30);

        assertThat(result.balance()).isEqualTo(4000.0);
        assertThat(result.horizon().incomes()).isZero();
        assertThat(result.horizon().overdueIncomeCount()).isZero();
        assertThat(result.horizon().leftoverWithoutSpending()).isEqualTo(4000.0);
        assertThat(result.pendingConfirmations()).isEmpty();
    }

    @Test
    void leavesTheOverdueIncomeOutOfFreeUntilTheNextIncome() {
        TransactionDto late = tx(1, "2026-12-15", "3000.00", "Salário", "scheduled");
        TransactionDto bill = tx(2, "2026-12-20", "-300.00", "Luz", "scheduled");
        TransactionDto next = tx(3, "2027-01-05", "1200.00", "Adiantamento", "scheduled");

        FreeUntilIncomeDto with = compute(List.of(late, bill, next), 30).freeUntilIncome();
        FreeUntilIncomeDto without = compute(List.of(bill, next), 30).freeUntilIncome();

        assertThat(with).isEqualTo(without);
        assertThat(with.incomeDate()).isEqualTo(LocalDate.of(2027, 1, 5));
        assertThat(with.free()).isEqualTo(700.0);
    }

    @Test
    void doesNotTreatAnOverdueIncomeAsTheNextIncome() {
        TransactionDto late = tx(1, "2026-12-15", "3000.00", "Salário", "scheduled");

        FreeUntilIncomeDto free = compute(List.of(late), 30).freeUntilIncome();

        assertThat(free.incomeDate()).isNull();
        assertThat(free.incomeAmount()).isZero();
        assertThat(free.free()).isEqualTo(1000.0);
    }

    @Test
    void ignoresOverdueMoneyThatIsNotRealIncome() {
        TransactionDto thirdParty = withThirdParty(tx(1, "2026-12-10", "250.00", "Repasse", "scheduled"));
        TransactionDto onCard = withCard(tx(2, "2026-12-10", "80.00", "Estorno", "scheduled"));
        TransactionDto settlement = withType(tx(3, "2026-12-10", "400.00", "Acerto", "scheduled"), "settlement");

        ProjectionDto result = compute(List.of(thirdParty, onCard, settlement), 30);

        assertThat(result.horizon().incomes()).isZero();
        assertThat(result.horizon().overdueIncomeCount()).isZero();
        assertThat(result.pendingConfirmations()).isEmpty();
    }

    @Test
    void listsOverdueBillsToConfirmWithoutChangingTheirDiscount() {
        TransactionDto internet = tx(1, "2026-12-08", "-99.90", "Internet", "scheduled");
        TransactionDto salary = tx(2, "2026-12-08", "3000.00", "Salário", "projected");
        TransactionDto paid = tx(3, "2026-12-05", "-50.00", "Farmácia", "done");
        TransactionDto viaDebt = tx(4, "2026-12-03", "-400.00", "Parcela", "scheduled");
        TransactionDto thirdParty = withThirdParty(tx(5, "2026-12-04", "-60.00", "Compra do pai", "scheduled"));
        DebtDto debt = debtPaidBy(id(4));

        ProjectionDto result = compute(List.of(internet, salary, paid, viaDebt, thirdParty), List.of(debt), 30);

        assertThat(result.pendingConfirmations())
                .extracting(PendingConfirmationDto::id, PendingConfirmationDto::kind)
                .containsExactly(
                        tuple(id(2), ProjectionCalculator.CONFIRM_INCOME),
                        tuple(id(1), ProjectionCalculator.CONFIRM_PAYMENT));
        assertThat(result.freeUntilIncome().dueBefore()).isEqualTo(99.9);
        assertThat(result.horizon().payments()).isEqualTo(99.9);
    }

    @Test
    void installmentPurchaseWeighsOnEveryInvoiceUntilTheLastInstallment() {
        // 4x de 200 a partir da fatura aberta (fecha 08/01, vence 16/01); a de 08/03 já foi paga.
        CardDto card = JSON.convertValue(
                Map.of(
                        "id",
                        id(70).toString(),
                        "name",
                        "Cartão",
                        "closeDay",
                        8,
                        "invoiceDue",
                        16,
                        "paid",
                        true,
                        "unpaidInvoices",
                        List.of(),
                        "paidCloseDates",
                        List.of("2027-03-08"),
                        "openInvoice",
                        Map.of("closeDate", "2027-01-08", "dueDate", "2027-01-16", "total", 200),
                        "installments",
                        List.of(Map.of(
                                "label",
                                "Notebook",
                                "remaining",
                                4,
                                "monthly",
                                200,
                                "firstCloseDate",
                                "2027-01-08",
                                "installmentCount",
                                4))),
                CardDto.class);
        Inputs inputs = new Inputs(TODAY, BASE, List.of(), List.of(card), List.of(), List.of());

        assertThat(ProjectionCalculator.compute(inputs, 40).horizon().payments())
                .isEqualTo(200.0);
        assertThat(ProjectionCalculator.compute(inputs, 90).horizon().payments())
                .isEqualTo(400.0);
        // Março paga; a última, de 08/04, vence em 16/04.
        assertThat(ProjectionCalculator.compute(inputs, 150).horizon().payments())
                .isEqualTo(600.0);
    }

    private static ProjectionDto compute(List<TransactionDto> transactions, int days) {
        return compute(transactions, List.of(), days);
    }

    private static ProjectionDto compute(List<TransactionDto> transactions, List<DebtDto> debts, int days) {
        return ProjectionCalculator.compute(new Inputs(TODAY, BASE, transactions, List.of(), debts, List.of()), days);
    }

    private static UUID id(int n) {
        return UUID.fromString(String.format("00000000-0000-0000-0000-%012d", n));
    }

    private static TransactionDto tx(int n, String date, String amount, String label, String status) {
        return new TransactionDto(
                id(n),
                LocalDate.parse(date),
                new BigDecimal(amount),
                "outros",
                label,
                status,
                "regular",
                false,
                false,
                false,
                true,
                null,
                null,
                null,
                null);
    }

    private static TransactionDto asDebtPayment(TransactionDto t) {
        return new TransactionDto(
                t.id(),
                t.date(),
                t.amount(),
                t.category(),
                t.label(),
                t.status(),
                t.type(),
                true,
                false,
                false,
                false,
                null,
                null,
                null,
                null);
    }

    private static TransactionDto withThirdParty(TransactionDto t) {
        return new TransactionDto(
                t.id(),
                t.date(),
                t.amount(),
                t.category(),
                t.label(),
                t.status(),
                t.type(),
                false,
                true,
                false,
                true,
                null,
                null,
                null,
                null);
    }

    private static TransactionDto withCard(TransactionDto t) {
        return new TransactionDto(
                t.id(),
                t.date(),
                t.amount(),
                t.category(),
                t.label(),
                t.status(),
                t.type(),
                false,
                false,
                false,
                true,
                id(99),
                "Cartão",
                "#333333",
                null);
    }

    private static TransactionDto withType(TransactionDto t, String type) {
        return new TransactionDto(
                t.id(),
                t.date(),
                t.amount(),
                t.category(),
                t.label(),
                t.status(),
                type,
                false,
                false,
                false,
                false,
                null,
                null,
                null,
                null);
    }

    /** Dívida da conta cuja parcela de dezembro está ligada ao lançamento {@code transactionId}. */
    private static DebtDto debtPaidBy(UUID transactionId) {
        return JSON.convertValue(
                Map.of(
                        "id",
                        id(50).toString(),
                        "installments",
                        List.of(Map.of(
                                "id",
                                id(51).toString(),
                                "sequenceNo",
                                3,
                                "dueDate",
                                "2026-12-03",
                                "plannedAmount",
                                400,
                                "status",
                                "paid",
                                "transactionId",
                                transactionId.toString()))),
                DebtDto.class);
    }

    @Test
    void normalizesNumbers() {
        assertThat(normalize(JSON.valueToTree(-0.0))).isEqualTo(BigDecimal.ZERO);
        assertThat(normalize(JSON.valueToTree(100))).isEqualTo(normalize(JSON.valueToTree(100.0)));
    }
}
