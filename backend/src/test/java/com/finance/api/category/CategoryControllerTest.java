package com.finance.api.category;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.finance.api.category.dto.CategoryRequest;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class CategoryControllerTest {

    private final CategoryRepository repository = mock(CategoryRepository.class);
    private final CategoryController controller = new CategoryController(repository);

    @Test
    void renamingKeepsTheSlugThatTransactionsPointTo() {
        UUID id = stored("pets");
        when(repository.save(any(Category.class))).thenAnswer(inv -> inv.getArgument(0));

        assertThat(controller.update(id, request("pets", "Bichos")).label()).isEqualTo("Bichos");
    }

    @Test
    void rejectsChangingTheSlug() {
        UUID id = stored("pets");

        assertThatThrownBy(() -> controller.update(id, request("bichos", "Bichos")))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("slug não muda");
        verify(repository, never()).save(any(Category.class));
    }

    private UUID stored(String slug) {
        UUID id = UUID.randomUUID();
        Category category = new Category();
        category.setSlug(slug);
        category.setLabel("Pets");
        when(repository.findById(id)).thenReturn(Optional.of(category));
        return id;
    }

    private static CategoryRequest request(String slug, String label) {
        return new CategoryRequest(slug, label, "expense", "misc", null);
    }
}
