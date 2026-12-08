package com.finance.api.salary;

import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Perfil do salário como um documento JSON único. As regras (INSS, IRRF,
 * adiantamento quinzenal) vivem no frontend; aqui só guardamos o que o
 * usuário descreveu a partir do contracheque.
 */
@RestController
@RequestMapping("/salary-profile")
public class SalaryProfileController {

    private final JdbcClient jdbc;

    public SalaryProfileController(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @GetMapping(produces = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<String> get() {
        return jdbc.sql("SELECT data::text FROM salary_profile WHERE id = 1")
                .query(String.class)
                .optional()
                .map(ResponseEntity::ok)
                .orElseGet(() -> ResponseEntity.noContent().build());
    }

    @PutMapping(consumes = MediaType.APPLICATION_JSON_VALUE, produces = MediaType.APPLICATION_JSON_VALUE)
    public String put(@RequestBody String body) {
        String json = body == null ? "" : body.trim();
        if (!json.startsWith("{") || !json.endsWith("}")) {
            throw new IllegalArgumentException("salary profile must be a JSON object");
        }
        return jdbc.sql("""
                INSERT INTO salary_profile (id, data, updated_at)
                VALUES (1, CAST(:data AS jsonb), now())
                ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()
                RETURNING data::text
                """)
                .param("data", json)
                .query(String.class)
                .single();
    }
}
