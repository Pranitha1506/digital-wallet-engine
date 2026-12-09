package com.wallet.engine.service;

import com.wallet.engine.dto.MoneyRequest;
import com.wallet.engine.dto.TransactionResponse;
import com.wallet.engine.dto.TransferRequest;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;

@Service
public class IdempotentTransactionProcessor {

    private final TransactionService transactionService;
    private final RequestHashService hashService;

    public IdempotentTransactionProcessor(TransactionService transactionService, RequestHashService hashService) {
        this.transactionService = transactionService;
        this.hashService = hashService;
    }

    public TransactionResponse deposit(Long walletId, MoneyRequest request, String key) {
        String hash = hashService.hash("DEPOSIT", walletId.toString(), request);
        try {
            return transactionService.deposit(walletId, request, key);
        } catch (DataIntegrityViolationException ex) {
            return replayOrRethrow(key, hash, ex);
        }
    }

    public TransactionResponse withdraw(Long walletId, MoneyRequest request, String key) {
        String hash = hashService.hash("WITHDRAWAL", walletId.toString(), request);
        try {
            return transactionService.withdraw(walletId, request, key);
        } catch (DataIntegrityViolationException ex) {
            return replayOrRethrow(key, hash, ex);
        }
    }

    public TransactionResponse transfer(TransferRequest request, String key) {
        String hash = hashService.hash("P2P_TRANSFER", "wallets", request);
        try {
            return transactionService.transfer(request, key);
        } catch (DataIntegrityViolationException ex) {
            return replayOrRethrow(key, hash, ex);
        }
    }

    private TransactionResponse replayOrRethrow(String key, String hash, DataIntegrityViolationException failure) {
        try {
            return transactionService.replay(key, hash);
        } catch (com.wallet.engine.exception.ResourceNotFoundException ex) {
            throw failure;
        }
    }
}

