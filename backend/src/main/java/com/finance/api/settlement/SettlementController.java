package com.finance.api.settlement;

import java.util.List;

import org.springframework.http.HttpStatus;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import com.finance.api.settlement.dto.SettlementConfirmRequest;
import com.finance.api.settlement.dto.SettlementMonthDto;
import com.finance.api.settlement.dto.SettlementSummaryDto;

import jakarta.validation.Valid;

@RestController
@RequestMapping("/settlements")
public class SettlementController {

    private final SettlementService service;

    public SettlementController(SettlementService service) {
        this.service = service;
    }

    @GetMapping
    public List<SettlementSummaryDto> list() {
        return service.listAll().stream().map(SettlementSummaryDto::from).toList();
    }

    @GetMapping("/{monthKey}")
    @Transactional(readOnly = true)
    public SettlementMonthDto month(@PathVariable String monthKey) {
        Settlement confirmed = service.findConfirmed(monthKey);
        if (confirmed != null) {
            return SettlementMonthDto.confirmed(confirmed);
        }
        return SettlementMonthDto.preview(
                monthKey,
                service.pendingDebitInstallments(monthKey),
                service.unsettledCredits(monthKey)
        );
    }

    @PostMapping("/{monthKey}/confirm")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    public SettlementMonthDto confirm(
            @PathVariable String monthKey,
            @Valid @RequestBody SettlementConfirmRequest body) {
        return SettlementMonthDto.confirmed(
                service.confirm(monthKey, body.date(), body.adjustment(), body.adjustmentLabel()));
    }

    @DeleteMapping("/{monthKey}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void undo(@PathVariable String monthKey) {
        service.undo(monthKey);
    }
}
