package com.wallet.engine.service;

import com.wallet.engine.dto.AccountResponse;
import com.wallet.engine.dto.CreateAccountRequest;
import com.wallet.engine.dto.WalletResponse;
import com.wallet.engine.entity.UserAccount;
import com.wallet.engine.entity.Wallet;
import com.wallet.engine.exception.DuplicateResourceException;
import com.wallet.engine.repository.UserAccountRepository;
import com.wallet.engine.repository.WalletRepository;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AccountServiceImpl implements AccountService {

    private final UserAccountRepository userRepository;
    private final WalletRepository walletRepository;

    public AccountServiceImpl(UserAccountRepository userRepository, WalletRepository walletRepository) {
        this.userRepository = userRepository;
        this.walletRepository = walletRepository;
    }

    @Override
    @Transactional
    public AccountResponse createAccount(CreateAccountRequest request) {
        if (userRepository.existsByEmailIgnoreCase(request.email())) {
            throw new DuplicateResourceException("An account with this email already exists.");
        }
        if (userRepository.existsByPhone(request.phone())) {
            throw new DuplicateResourceException("An account with this phone already exists.");
        }
        UserAccount user = userRepository.save(new UserAccount(
                request.fullName().trim(), request.email().trim().toLowerCase(), request.phone().trim()));
        Wallet wallet = walletRepository.save(new Wallet(user, UUID.randomUUID().toString()));
        user.setWallet(wallet);
        return new AccountResponse(user.getId(), user.getFullName(), user.getEmail(), user.getPhone(),
                user.getCreatedAt(), WalletResponseMapper.toResponse(wallet));
    }
}

