package com.finance.api.budget;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.finance.api.budget.dto.BudgetPlanRequest;
import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

class BudgetPlanControllerTest {

    private final BudgetPlanRepository repository = mock(BudgetPlanRepository.class);
    private final BudgetPlanController controller = new BudgetPlanController(repository);

    private static BudgetPlanRequest request() {
        return new BudgetPlanRequest(
                List.of(),
                List.of(),
                List.of(new BudgetPlanRequest.CategoriaInput(
                        "mercado", "Mercado", new BigDecimal("450.00"), "#2f855a", "cart", "essencial")),
                List.of());
    }

    @ParameterizedTest
    @ValueSource(strings = {"2026-13", "2026-00", "2026-1", "26-01", "abcd-01"})
    void rejectsSavingAMonthThatDoesNotExist(String monthKey) {
        assertThatThrownBy(() -> controller.upsert(monthKey, request())).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> controller.get(monthKey)).isInstanceOf(IllegalArgumentException.class);
        verifyNoInteractions(repository);
    }

    @Test
    void savesAValidMonth() {
        when(repository.findById("2026-12")).thenReturn(Optional.empty());
        when(repository.save(any(BudgetPlan.class))).thenAnswer(call -> call.getArgument(0));

        assertThat(controller.upsert("2026-12", request()).monthKey()).isEqualTo("2026-12");
        verify(repository).save(any(BudgetPlan.class));
    }

    @Test
    void stillDeletesAPlanSavedWithAnInvalidMonth() {
        controller.delete("2026-13");

        verify(repository).deleteById("2026-13");
    }

    @Test
    void rejectsDeletingAMalformedKey() {
        assertThatThrownBy(() -> controller.delete("2026-1")).isInstanceOf(IllegalArgumentException.class);
        verifyNoInteractions(repository);
    }
}
