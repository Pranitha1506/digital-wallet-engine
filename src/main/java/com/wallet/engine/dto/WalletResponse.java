package com.wallet.engine.dto;

import com.wallet.engine.enums.WalletStatus;
import java.math.BigDecimal;
import java.time.Instant;

public record WalletResponse(
        Long id,
        Long userId,
        String accountNumber,
        BigDecimal balance,
        String currency,
        WalletStatus status,
        Long version,
        Instant createdAt,
        Instant updatedAt) {
}

