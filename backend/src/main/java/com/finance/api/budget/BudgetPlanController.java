package com.finance.api.budget;

import com.finance.api.budget.dto.BudgetPlanDto;
import com.finance.api.budget.dto.BudgetPlanRequest;
import com.finance.api.common.NotFoundException;
import jakarta.validation.Valid;
import java.time.YearMonth;
import java.time.format.DateTimeParseException;
import java.util.Comparator;
import java.util.List;
import java.util.regex.Pattern;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/budget-plans")
public class BudgetPlanController {

    private static final Pattern MONTH_KEY = Pattern.compile("\\d{4}-\\d{2}");

    private final BudgetPlanRepository repository;

    public BudgetPlanController(BudgetPlanRepository repository) {
        this.repository = repository;
    }

    @GetMapping
    public List<BudgetPlanDto> list() {
        return repository.findAll().stream()
                .sorted(Comparator.comparing(BudgetPlan::getMonthKey))
                .map(BudgetPlanDto::from)
                .toList();
    }

    @GetMapping("/{monthKey}")
    public BudgetPlanDto get(@PathVariable String monthKey) {
        validateMonth(monthKey);
        BudgetPlan plan = repository
                .findById(monthKey)
                .orElseThrow(() -> new NotFoundException("Budget plan not found: " + monthKey));
        return BudgetPlanDto.from(plan);
    }

    @PutMapping("/{monthKey}")
    @Transactional
    public BudgetPlanDto upsert(@PathVariable String monthKey, @Valid @RequestBody BudgetPlanRequest body) {
        validateMonth(monthKey);
        BudgetPlan plan = repository.findById(monthKey).orElseGet(() -> {
            BudgetPlan p = new BudgetPlan();
            p.setMonthKey(monthKey);
            return p;
        });

        plan.getReceitas().clear();
        plan.getFixos().clear();
        plan.getCategorias().clear();
        plan.getMetas().clear();

        int sort = 0;
        for (var r : body.receitas()) {
            BudgetReceita e = new BudgetReceita();
            e.setPlan(plan);
            e.setLabel(r.label());
            e.setAmount(r.amount());
            e.setDay(r.day());
            e.setRecurrent(r.recurrent());
            e.setSort(sort++);
            plan.getReceitas().add(e);
        }

        sort = 0;
        for (var f : body.fixos()) {
            BudgetFixo e = new BudgetFixo();
            e.setPlan(plan);
            e.setLabel(f.label());
            e.setAmount(f.amount());
            e.setDay(f.day());
            e.setCategory(f.category());
            e.setSort(sort++);
            plan.getFixos().add(e);
        }

        sort = 0;
        for (var c : body.categorias()) {
            BudgetCategoria e = new BudgetCategoria();
            e.setPlan(plan);
            e.setSlug(c.id());
            e.setLabel(c.label());
            e.setAmount(c.amount());
            e.setColor(c.color());
            e.setIcon(c.icon());
            e.setPriority(validPriority(c.priority()));
            e.setSort(sort++);
            plan.getCategorias().add(e);
        }

        sort = 0;
        for (var m : body.metas()) {
            BudgetMeta e = new BudgetMeta();
            e.setPlan(plan);
            e.setLabel(m.label());
            e.setContribuicao(m.contribuicao());
            e.setTarget(m.target());
            e.setCurrent(m.current());
            e.setSort(sort++);
            plan.getMetas().add(e);
        }

        return BudgetPlanDto.from(repository.save(plan));
    }

    /** Só o formato: um plano com mês inválido gravado antes da validação ainda pode ser apagado. */
    @DeleteMapping("/{monthKey}")
    public void delete(@PathVariable String monthKey) {
        validateFormat(monthKey);
        repository.deleteById(monthKey);
    }

    private void validateFormat(String monthKey) {
        if (!MONTH_KEY.matcher(monthKey).matches()) {
            throw new IllegalArgumentException("monthKey must be in format YYYY-MM");
        }
    }

    /** Formato e mês de verdade: "2026-13" passaria na regex e derrubaria a projeção. */
    private void validateMonth(String monthKey) {
        validateFormat(monthKey);
        try {
            YearMonth.parse(monthKey);
        } catch (DateTimeParseException e) {
            throw new IllegalArgumentException("monthKey must be a valid month (YYYY-MM)");
        }
    }

    private String validPriority(String priority) {
        return switch (priority == null ? "" : priority) {
            case "essencial", "superfluo" -> priority;
            default -> "flexivel";
        };
    }
}
