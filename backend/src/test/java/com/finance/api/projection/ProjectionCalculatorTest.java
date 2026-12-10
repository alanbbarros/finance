package com.finance.api.projection;

import static org.assertj.core.api.Assertions.assertThat;

import com.finance.api.balance.CashBalanceRepository.BalanceReference;
import com.finance.api.budget.dto.BudgetPlanDto;
import com.finance.api.card.dto.CardDto;
import com.finance.api.debt.dto.DebtDto;
import com.finance.api.projection.ProjectionCalculator.Inputs;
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

    @Test
    void normalizesNumbers() {
        assertThat(normalize(JSON.valueToTree(-0.0))).isEqualTo(BigDecimal.ZERO);
        assertThat(normalize(JSON.valueToTree(100))).isEqualTo(normalize(JSON.valueToTree(100.0)));
    }
}
