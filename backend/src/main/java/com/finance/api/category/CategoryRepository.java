package com.finance.api.category;

import java.util.UUID;

import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.repository.JpaRepository;

public interface CategoryRepository extends JpaRepository<Category, UUID> {

    Sort DEFAULT_SORT = Sort.by(Sort.Order.asc("sortOrder"), Sort.Order.asc("label"));

    boolean existsBySlug(String slug);
}
