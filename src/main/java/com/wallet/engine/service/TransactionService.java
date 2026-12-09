package com.wallet.engine.service;

import com.wallet.engine.dto.MoneyRequest;
import com.wallet.engine.dto.TransactionResponse;
import com.wallet.engine.dto.TransferRequest;

public interface TransactionService {
    TransactionResponse deposit(Long walletId, MoneyRequest request, String idempotencyKey);
    TransactionResponse withdraw(Long walletId, MoneyRequest request, String idempotencyKey);
    TransactionResponse transfer(TransferRequest request, String idempotencyKey);
    TransactionResponse replay(String idempotencyKey, String requestHash);
}

