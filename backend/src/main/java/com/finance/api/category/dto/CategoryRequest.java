package com.finance.api.category.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;

public record CategoryRequest(
        @NotBlank @Pattern(regexp = "[a-z0-9_-]{1,64}") String slug,
        @NotBlank String label,
        @NotBlank @Pattern(regexp = "income|expense") String kind,
        @NotBlank String tone,
        Integer sortOrder
) {
}
