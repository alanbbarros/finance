package com.finance.api.category;

import com.finance.api.category.dto.CategoryDto;
import com.finance.api.category.dto.CategoryRequest;
import com.finance.api.common.NotFoundException;
import jakarta.validation.Valid;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/categories")
public class CategoryController {

    private final CategoryRepository repository;

    public CategoryController(CategoryRepository repository) {
        this.repository = repository;
    }

    @GetMapping
    public List<CategoryDto> list() {
        return repository.findAll(CategoryRepository.DEFAULT_SORT).stream()
                .map(CategoryDto::from)
                .toList();
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public CategoryDto create(@Valid @RequestBody CategoryRequest body) {
        if (repository.existsBySlug(body.slug())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Slug já existe: " + body.slug());
        }
        Category c = new Category();
        apply(c, body);
        return CategoryDto.from(repository.save(c));
    }

    @PutMapping("/{id}")
    public CategoryDto update(@PathVariable UUID id, @Valid @RequestBody CategoryRequest body) {
        Category c = find(id);
        // Lançamentos, orçamento e dívidas guardam o slug como texto: trocar deixaria todos sem categoria.
        if (!c.getSlug().equals(body.slug())) {
            throw new IllegalArgumentException("O slug não muda depois de criado. Para renomear, troque só o nome.");
        }
        apply(c, body);
        return CategoryDto.from(repository.save(c));
    }

    @DeleteMapping("/{id}")
    public CategoryDto archive(@PathVariable UUID id) {
        Category c = find(id);
        c.setArchived(true);
        return CategoryDto.from(repository.save(c));
    }

    private Category find(UUID id) {
        return repository.findById(id).orElseThrow(() -> new NotFoundException("Category not found: " + id));
    }

    private void apply(Category c, CategoryRequest body) {
        c.setSlug(body.slug());
        c.setLabel(body.label());
        c.setKind(body.kind());
        c.setTone(body.tone());
        if (body.sortOrder() != null) c.setSortOrder(body.sortOrder());
    }
}
