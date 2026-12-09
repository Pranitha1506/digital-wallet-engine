package com.wallet.engine.controller;

import com.wallet.engine.dto.MoneyRequest;
import com.wallet.engine.dto.TransactionResponse;
import com.wallet.engine.dto.WalletResponse;
import com.wallet.engine.dto.WalletListItemResponse;
import com.wallet.engine.dto.WalletStatusRequest;
import com.wallet.engine.enums.TransactionStatus;
import com.wallet.engine.enums.TransactionType;
import com.wallet.engine.service.IdempotentTransactionProcessor;
import com.wallet.engine.service.WalletService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import java.util.List;

@Validated
@RestController
@RequestMapping("/api/v1/wallets")
public class WalletController {

    private final WalletService walletService;
    private final IdempotentTransactionProcessor transactionProcessor;

    public WalletController(WalletService walletService, IdempotentTransactionProcessor transactionProcessor) {
        this.walletService = walletService;
        this.transactionProcessor = transactionProcessor;
    }

    @GetMapping
    public List<WalletListItemResponse> getAllWallets() {
        return walletService.getAllWallets();
    }

    @GetMapping("/{walletId}")
    public WalletResponse getWallet(@PathVariable Long walletId) {
        return walletService.getWallet(walletId);
    }

    @PatchMapping("/{walletId}/status")
    public WalletResponse updateStatus(@PathVariable Long walletId,
                                       @Valid @RequestBody WalletStatusRequest request) {
        return walletService.updateStatus(walletId, request.status());
    }

    @PostMapping("/{walletId}/deposit")
    public ResponseEntity<TransactionResponse> deposit(
            @PathVariable Long walletId,
            @RequestHeader("Idempotency-Key") @NotBlank @Size(max = 128) String idempotencyKey,
            @Valid @RequestBody MoneyRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(transactionProcessor.deposit(walletId, request, idempotencyKey));
    }

    @PostMapping("/{walletId}/withdraw")
    public ResponseEntity<TransactionResponse> withdraw(
            @PathVariable Long walletId,
            @RequestHeader("Idempotency-Key") @NotBlank @Size(max = 128) String idempotencyKey,
            @Valid @RequestBody MoneyRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(transactionProcessor.withdraw(walletId, request, idempotencyKey));
    }

    @GetMapping("/{walletId}/transactions")
    public Page<TransactionResponse> transactions(
            @PathVariable Long walletId,
            @RequestParam(required = false) TransactionType type,
            @RequestParam(required = false) TransactionStatus status,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        if (page < 0 || size < 1 || size > 100) {
            throw new com.wallet.engine.exception.InvalidTransactionException(
                    "Page must be non-negative and size must be between 1 and 100.");
        }
        return walletService.getTransactions(walletId, type, status,
                PageRequest.of(page, size, Sort.by(Sort.Direction.DESC, "createdAt")));
    }
}

