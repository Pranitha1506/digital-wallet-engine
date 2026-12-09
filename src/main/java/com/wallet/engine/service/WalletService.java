package com.wallet.engine.service;

import com.wallet.engine.dto.WalletResponse;
import com.wallet.engine.dto.WalletListItemResponse;
import com.wallet.engine.enums.TransactionStatus;
import com.wallet.engine.enums.TransactionType;
import com.wallet.engine.enums.WalletStatus;
import com.wallet.engine.dto.TransactionResponse;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import java.util.List;

public interface WalletService {
    List<WalletListItemResponse> getAllWallets();
    WalletResponse getWallet(Long walletId);
    WalletResponse updateStatus(Long walletId, WalletStatus status);
    Page<TransactionResponse> getTransactions(Long walletId, TransactionType type,
                                              TransactionStatus status, Pageable pageable);
}

