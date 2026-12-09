package com.wallet.engine.dto;

import com.wallet.engine.enums.TransactionStatus;
import com.wallet.engine.enums.TransactionType;
import java.math.BigDecimal;
import java.time.Instant;

public record TransactionResponse(
        Long id,
        String referenceId,
        Long sourceWalletId,
        Long destinationWalletId,
        BigDecimal amount,
        TransactionType type,
        TransactionStatus status,
        String description,
        Instant createdAt) {
}

