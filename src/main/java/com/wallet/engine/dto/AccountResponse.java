package com.wallet.engine.dto;

import java.time.Instant;

public record AccountResponse(
        Long userId,
        String fullName,
        String email,
        String phone,
        Instant createdAt,
        WalletResponse wallet) {
}

