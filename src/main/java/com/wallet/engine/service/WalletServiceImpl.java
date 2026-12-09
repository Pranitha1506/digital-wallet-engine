package com.wallet.engine.service;

import com.wallet.engine.dto.TransactionResponse;
import com.wallet.engine.dto.WalletListItemResponse;
import com.wallet.engine.dto.WalletResponse;
import com.wallet.engine.entity.Wallet;
import com.wallet.engine.enums.TransactionStatus;
import com.wallet.engine.enums.TransactionType;
import com.wallet.engine.enums.WalletStatus;
import com.wallet.engine.exception.ResourceNotFoundException;
import com.wallet.engine.repository.WalletRepository;
import com.wallet.engine.repository.WalletTransactionRepository;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.util.List;

@Service
public class WalletServiceImpl implements WalletService {

    private final WalletRepository walletRepository;
    private final WalletTransactionRepository transactionRepository;

    public WalletServiceImpl(WalletRepository walletRepository, WalletTransactionRepository transactionRepository) {
        this.walletRepository = walletRepository;
        this.transactionRepository = transactionRepository;
    }

    @Override
    @Transactional(readOnly = true)
    public List<WalletListItemResponse> getAllWallets() {
        return walletRepository.findAll(Sort.by(Sort.Direction.ASC, "id")).stream()
                .map(wallet -> new WalletListItemResponse(wallet.getId(), wallet.getUser().getId(),
                        wallet.getUser().getFullName(), wallet.getAccountNumber(), wallet.getBalance(),
                        wallet.getCurrency(), wallet.getStatus()))
                .toList();
    }

    @Override
    @Transactional(readOnly = true)
    public WalletResponse getWallet(Long walletId) {
        Wallet wallet = walletRepository.findById(walletId)
                .orElseThrow(() -> new ResourceNotFoundException("Wallet " + walletId + " was not found."));
        return WalletResponseMapper.toResponse(wallet);
    }

    @Override
    @Transactional
    public WalletResponse updateStatus(Long walletId, WalletStatus status) {
        Wallet wallet = walletRepository.findByIdForUpdate(walletId)
                .orElseThrow(() -> new ResourceNotFoundException("Wallet " + walletId + " was not found."));
        wallet.setStatus(status);
        return WalletResponseMapper.toResponse(wallet);
    }

    @Override
    @Transactional(readOnly = true)
    public Page<TransactionResponse> getTransactions(Long walletId, TransactionType type,
                                                       TransactionStatus status, Pageable pageable) {
        if (!walletRepository.existsById(walletId)) {
            throw new ResourceNotFoundException("Wallet " + walletId + " was not found.");
        }
        return transactionRepository.findHistory(walletId, type, status, pageable)
                .map(WalletResponseMapper::toResponse);
    }
}

