package com.finance.api.projection;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.finance.api.projection.dto.ProjectionDto;
import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

class ProjectionControllerTest {

    private final ProjectionService service = mock(ProjectionService.class);
    private final ProjectionController controller = new ProjectionController(service);

    @Test
    void projectsTheRequestedWindow() {
        ProjectionDto dto = new ProjectionDto(LocalDate.of(2026, 3, 10), null, null, null, List.of());
        when(service.project(60)).thenReturn(dto);

        assertThat(controller.get(60)).isSameAs(dto);
    }

    @ParameterizedTest
    @ValueSource(ints = {0, -30, 367})
    void rejectsWindowsOutOfRange(int days) {
        assertThatThrownBy(() -> controller.get(days)).isInstanceOf(IllegalArgumentException.class);
        verifyNoInteractions(service);
    }
}
