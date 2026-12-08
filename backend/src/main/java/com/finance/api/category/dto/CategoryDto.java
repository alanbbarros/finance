package com.finance.api.category.dto;

import java.util.UUID;

import com.finance.api.category.Category;

public record CategoryDto(
        UUID id,
        String slug,
        String label,
        String kind,
        String tone,
        boolean archived,
        int sortOrder
) {
    public static CategoryDto from(Category c) {
        return new CategoryDto(
                c.getId(),
                c.getSlug(),
                c.getLabel(),
                c.getKind(),
                c.getTone(),
                c.isArchived(),
                c.getSortOrder()
        );
    }
}
