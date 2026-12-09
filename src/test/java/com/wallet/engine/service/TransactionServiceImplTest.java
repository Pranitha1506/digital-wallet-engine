package com.wallet.engine.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.wallet.engine.dto.MoneyRequest;
import com.wallet.engine.dto.TransferRequest;
import com.wallet.engine.entity.UserAccount;
import com.wallet.engine.entity.Wallet;
import com.wallet.engine.enums.WalletStatus;
import com.wallet.engine.exception.InsufficientFundsException;
import com.wallet.engine.exception.InvalidTransactionException;
import com.wallet.engine.exception.WalletFrozenException;
import com.wallet.engine.repository.IdempotencyRecordRepository;
import com.wallet.engine.repository.WalletRepository;
import com.wallet.engine.repository.WalletTransactionRepository;
import java.math.BigDecimal;
import java.util.Optional;
import org.mockito.ArgumentMatchers;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.InOrder;
import org.mockito.Mockito;

class TransactionServiceImplTest {

    private WalletRepository walletRepository;
    private WalletTransactionRepository transactionRepository;
    private IdempotencyRecordRepository idempotencyRepository;
    private TransactionServiceImpl service;

    @BeforeEach
    void setUp() {
        walletRepository = Mockito.mock(WalletRepository.class);
        transactionRepository = Mockito.mock(WalletTransactionRepository.class);
        idempotencyRepository = Mockito.mock(IdempotencyRecordRepository.class);
        ObjectMapper objectMapper = new ObjectMapper().findAndRegisterModules();
        service = new TransactionServiceImpl(walletRepository, transactionRepository,
                idempotencyRepository, new RequestHashService(objectMapper), objectMapper);
    }

    @Test
    void rejectsSelfTransferBeforeLockingWallets() {
        TransferRequest request = new TransferRequest(7L, 7L, new BigDecimal("1.0000"), "self");

        assertThrows(InvalidTransactionException.class, () -> service.transfer(request, "key"));

        verify(walletRepository, never()).findByIdForUpdate(7L);
    }

    @Test
    void rejectsTransferWhenFundsAreInsufficient() {
        Wallet source = wallet(1L, "100.0000", WalletStatus.ACTIVE);
        Wallet destination = wallet(2L, "0.0000", WalletStatus.ACTIVE);
        when(walletRepository.findByIdForUpdate(1L)).thenReturn(Optional.of(source));
        when(walletRepository.findByIdForUpdate(2L)).thenReturn(Optional.of(destination));

        assertThrows(InsufficientFundsException.class, () -> service.transfer(
                new TransferRequest(1L, 2L, new BigDecimal("200.0000"), null), "transfer-key"));

        assertEquals(new BigDecimal("100.0000"), source.getBalance());
        assertEquals(new BigDecimal("0.0000"), destination.getBalance());
        verify(transactionRepository, never()).saveAndFlush(Mockito.any());
    }

    @Test
    void rejectsDepositIntoFrozenWallet() {
        Wallet wallet = wallet(4L, "0.0000", WalletStatus.FROZEN);
        when(walletRepository.findByIdForUpdate(4L)).thenReturn(Optional.of(wallet));

        assertThrows(WalletFrozenException.class, () -> service.deposit(
                4L, new MoneyRequest(new BigDecimal("10.0000"), "deposit"), "deposit-key"));
        verify(transactionRepository, never()).saveAndFlush(Mockito.any());
    }

    @Test
    void rejectsTransferWhenEitherWalletIsFrozen() {
        Wallet source = wallet(1L, "100.0000", WalletStatus.ACTIVE);
        Wallet destination = wallet(2L, "0.0000", WalletStatus.FROZEN);
        when(walletRepository.findByIdForUpdate(1L)).thenReturn(Optional.of(source));
        when(walletRepository.findByIdForUpdate(2L)).thenReturn(Optional.of(destination));

        assertThrows(WalletFrozenException.class, () -> service.transfer(
                new TransferRequest(1L, 2L, new BigDecimal("10.0000"), "frozen destination"), "frozen-key"));

        assertEquals(new BigDecimal("100.0000"), source.getBalance());
        assertEquals(new BigDecimal("0.0000"), destination.getBalance());
        verify(transactionRepository, never()).saveAndFlush(Mockito.any());
    }

    @Test
    void rejectsZeroTransferAmount() {
        assertThrows(InvalidTransactionException.class, () -> service.transfer(
                new TransferRequest(1L, 2L, new BigDecimal("0.00001"), null), "zero-key"));
    }

    @Test
    void locksTransferWalletsInAscendingIdOrder() {
        Wallet lowerIdWallet = wallet(3L, "0.0000", WalletStatus.ACTIVE);
        Wallet higherIdWallet = wallet(9L, "100.0000", WalletStatus.ACTIVE);
        when(walletRepository.findByIdForUpdate(3L)).thenReturn(Optional.of(lowerIdWallet));
        when(walletRepository.findByIdForUpdate(9L)).thenReturn(Optional.of(higherIdWallet));
        when(transactionRepository.saveAndFlush(ArgumentMatchers.any())).thenAnswer(invocation -> {
            com.wallet.engine.entity.WalletTransaction transaction = invocation.getArgument(0);
            transaction.setId(1L);
            return transaction;
        });
        when(idempotencyRepository.saveAndFlush(ArgumentMatchers.any())).thenAnswer(invocation -> invocation.getArgument(0));

        service.transfer(new TransferRequest(9L, 3L, new BigDecimal("25.0000"), null), "ordered-key");

        InOrder locks = Mockito.inOrder(walletRepository);
        locks.verify(walletRepository).findByIdForUpdate(3L);
        locks.verify(walletRepository).findByIdForUpdate(9L);
        assertEquals(new BigDecimal("75.0000"), higherIdWallet.getBalance());
        assertEquals(new BigDecimal("25.0000"), lowerIdWallet.getBalance());
    }

    private Wallet wallet(Long id, String balance, WalletStatus status) {
        UserAccount user = new UserAccount("Test User", id + "@example.test", "+12345678");
        user.setId(id);
        Wallet wallet = new Wallet(user, "account-" + id);
        wallet.setId(id);
        wallet.setBalance(new BigDecimal(balance));
        wallet.setStatus(status);
        return wallet;
    }
}

