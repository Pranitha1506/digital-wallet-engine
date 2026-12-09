package com.wallet.engine.dto;

import com.wallet.engine.enums.WalletStatus;
import java.math.BigDecimal;

public record WalletListItemResponse(
        Long id,
        Long userId,
        String fullName,
        String accountNumber,
        BigDecimal balance,
        String currency,
        WalletStatus status) {
}
