package com.wallet.engine.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.wallet.engine.dto.MoneyRequest;
import com.wallet.engine.dto.TransactionResponse;
import com.wallet.engine.dto.TransferRequest;
import com.wallet.engine.entity.IdempotencyRecord;
import com.wallet.engine.entity.Wallet;
import com.wallet.engine.entity.WalletTransaction;
import com.wallet.engine.enums.TransactionType;
import com.wallet.engine.enums.WalletStatus;
import com.wallet.engine.exception.IdempotencyConflictException;
import com.wallet.engine.exception.InsufficientFundsException;
import com.wallet.engine.exception.InvalidTransactionException;
import com.wallet.engine.exception.ResourceNotFoundException;
import com.wallet.engine.exception.WalletFrozenException;
import com.wallet.engine.repository.IdempotencyRecordRepository;
import com.wallet.engine.repository.WalletRepository;
import com.wallet.engine.repository.WalletTransactionRepository;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.Objects;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
public class TransactionServiceImpl implements TransactionService {

    private final WalletRepository walletRepository;
    private final WalletTransactionRepository transactionRepository;
    private final IdempotencyRecordRepository idempotencyRepository;
    private final RequestHashService hashService;
    private final ObjectMapper objectMapper;

    public TransactionServiceImpl(WalletRepository walletRepository,
                                  WalletTransactionRepository transactionRepository,
                                  IdempotencyRecordRepository idempotencyRepository,
                                  RequestHashService hashService,
                                  ObjectMapper objectMapper) {
        this.walletRepository = walletRepository;
        this.transactionRepository = transactionRepository;
        this.idempotencyRepository = idempotencyRepository;
        this.hashService = hashService;
        this.objectMapper = objectMapper;
    }

    @Override
    @Transactional(isolation = Isolation.READ_COMMITTED)
    public TransactionResponse deposit(Long walletId, MoneyRequest request, String idempotencyKey) {
        String requestHash = hashService.hash("DEPOSIT", walletId.toString(), request);
        TransactionResponse replay = findReplay(idempotencyKey, requestHash);
        if (replay != null) return replay;

        BigDecimal amount = normalizedAmount(request.amount());
        Wallet wallet = lockWallet(walletId);
        replay = findReplay(idempotencyKey, requestHash);
        if (replay != null) return replay;
        ensureActive(wallet);
        wallet.setBalance(wallet.getBalance().add(amount));
        WalletTransaction transaction = transactionRepository.saveAndFlush(new WalletTransaction(
                null, wallet, amount, TransactionType.DEPOSIT, request.description(), idempotencyKey));
        return persistResponse(idempotencyKey, requestHash, transaction);
    }

    @Override
    @Transactional(isolation = Isolation.READ_COMMITTED)
    public TransactionResponse withdraw(Long walletId, MoneyRequest request, String idempotencyKey) {
        String requestHash = hashService.hash("WITHDRAWAL", walletId.toString(), request);
        TransactionResponse replay = findReplay(idempotencyKey, requestHash);
        if (replay != null) return replay;

        BigDecimal amount = normalizedAmount(request.amount());
        Wallet wallet = lockWallet(walletId);
        replay = findReplay(idempotencyKey, requestHash);
        if (replay != null) return replay;
        ensureActive(wallet);
        ensureFunds(wallet, amount);
        wallet.setBalance(wallet.getBalance().subtract(amount));
        WalletTransaction transaction = transactionRepository.saveAndFlush(new WalletTransaction(
                wallet, null, amount, TransactionType.WITHDRAWAL, request.description(), idempotencyKey));
        return persistResponse(idempotencyKey, requestHash, transaction);
    }

    @Override
    @Transactional(isolation = Isolation.READ_COMMITTED)
    public TransactionResponse transfer(TransferRequest request, String idempotencyKey) {
        String requestHash = hashService.hash("P2P_TRANSFER", "wallets", request);
        TransactionResponse replay = findReplay(idempotencyKey, requestHash);
        if (replay != null) return replay;
        if (Objects.equals(request.sourceWalletId(), request.destinationWalletId())) {
            throw new InvalidTransactionException("A wallet cannot transfer funds to itself.");
        }

        BigDecimal amount = normalizedAmount(request.amount());
        Long firstId = Math.min(request.sourceWalletId(), request.destinationWalletId());
        Long secondId = Math.max(request.sourceWalletId(), request.destinationWalletId());
        Wallet first = lockWallet(firstId);
        Wallet second = lockWallet(secondId);
        replay = findReplay(idempotencyKey, requestHash);
        if (replay != null) return replay;
        Wallet source = first.getId().equals(request.sourceWalletId()) ? first : second;
        Wallet destination = first.getId().equals(request.destinationWalletId()) ? first : second;

        ensureActive(source);
        ensureActive(destination);
        if (!source.getCurrency().equals(destination.getCurrency())) {
            throw new InvalidTransactionException("Transfers require both wallets to use the same currency.");
        }
        ensureFunds(source, amount);
        source.setBalance(source.getBalance().subtract(amount));
        destination.setBalance(destination.getBalance().add(amount));
        WalletTransaction transaction = transactionRepository.saveAndFlush(new WalletTransaction(
                source, destination, amount, TransactionType.P2P_TRANSFER, request.description(), idempotencyKey));
        return persistResponse(idempotencyKey, requestHash, transaction);
    }

    @Override
    @Transactional(readOnly = true)
    public TransactionResponse replay(String idempotencyKey, String requestHash) {
        IdempotencyRecord record = idempotencyRepository.findById(idempotencyKey)
                .orElseThrow(() -> new ResourceNotFoundException("No completed idempotent request was found."));
        return decodeResponse(record, requestHash);
    }

    private Wallet lockWallet(Long walletId) {
        return walletRepository.findByIdForUpdate(walletId)
                .orElseThrow(() -> new ResourceNotFoundException("Wallet " + walletId + " was not found."));
    }

    private BigDecimal normalizedAmount(BigDecimal amount) {
        if (amount == null) {
            throw new InvalidTransactionException("Transaction amount is required.");
        }
        BigDecimal normalized = amount.setScale(4, RoundingMode.HALF_UP);
        if (normalized.signum() <= 0) {
            throw new InvalidTransactionException("Transaction amount must be greater than zero after rounding.");
        }
        return normalized;
    }

    private void ensureActive(Wallet wallet) {
        if (wallet.getStatus() != WalletStatus.ACTIVE) {
            throw new WalletFrozenException("Wallet " + wallet.getId() + " is frozen.");
        }
    }

    private void ensureFunds(Wallet wallet, BigDecimal amount) {
        if (wallet.getBalance().compareTo(amount) < 0) {
            throw new InsufficientFundsException("Wallet " + wallet.getId() + " has insufficient funds.");
        }
    }

    private TransactionResponse findReplay(String key, String requestHash) {
        return idempotencyRepository.findById(key)
                .map(record -> decodeResponse(record, requestHash))
                .orElse(null);
    }

    private TransactionResponse decodeResponse(IdempotencyRecord record, String requestHash) {
        if (!record.getRequestHash().equals(requestHash)) {
            throw new IdempotencyConflictException("This Idempotency-Key was already used with a different request.");
        }
        try {
            return objectMapper.readValue(record.getResponseBody(), TransactionResponse.class);
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException("The saved idempotent response could not be decoded.", ex);
        }
    }

    private TransactionResponse persistResponse(String key, String requestHash, WalletTransaction transaction) {
        TransactionResponse response = WalletResponseMapper.toResponse(transaction);
        try {
            String responseBody = objectMapper.writeValueAsString(response);
            idempotencyRepository.saveAndFlush(new IdempotencyRecord(key, requestHash, 201, responseBody));
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException("The transaction response could not be stored for idempotent replay.", ex);
        }
        return response;
    }
}

