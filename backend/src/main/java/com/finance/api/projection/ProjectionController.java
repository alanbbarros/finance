package com.finance.api.projection;

import com.finance.api.projection.dto.ProjectionDto;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Saldo de hoje, livre até o próximo salário e projeção da janela (tela Visão e bot). */
@RestController
@RequestMapping("/projection")
public class ProjectionController {

    static final int MAX_DAYS = 366;

    private final ProjectionService service;

    public ProjectionController(ProjectionService service) {
        this.service = service;
    }

    @GetMapping
    public ProjectionDto get(@RequestParam(defaultValue = "30") int days) {
        if (days < 1 || days > MAX_DAYS) {
            throw new IllegalArgumentException("days must be between 1 and " + MAX_DAYS);
        }
        return service.project(days);
    }
}
