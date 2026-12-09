package com.wallet.engine.dto;

import com.wallet.engine.enums.WalletStatus;
import jakarta.validation.constraints.NotNull;

public record WalletStatusRequest(@NotNull WalletStatus status) {
}

