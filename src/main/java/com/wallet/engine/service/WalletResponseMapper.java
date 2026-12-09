package com.wallet.engine.service;

import com.wallet.engine.dto.TransactionResponse;
import com.wallet.engine.dto.WalletResponse;
import com.wallet.engine.entity.Wallet;
import com.wallet.engine.entity.WalletTransaction;

final class WalletResponseMapper {

    private WalletResponseMapper() {
    }

    static WalletResponse toResponse(Wallet wallet) {
        return new WalletResponse(wallet.getId(), wallet.getUser().getId(), wallet.getAccountNumber(),
                wallet.getBalance(), wallet.getCurrency(), wallet.getStatus(), wallet.getVersion(),
                wallet.getCreatedAt(), wallet.getUpdatedAt());
    }

    static TransactionResponse toResponse(WalletTransaction transaction) {
        return new TransactionResponse(transaction.getId(), transaction.getReferenceId(),
                transaction.getSourceWallet() == null ? null : transaction.getSourceWallet().getId(),
                transaction.getDestinationWallet() == null ? null : transaction.getDestinationWallet().getId(),
                transaction.getAmount(), transaction.getType(), transaction.getStatus(),
                transaction.getDescription(), transaction.getCreatedAt());
    }
}

