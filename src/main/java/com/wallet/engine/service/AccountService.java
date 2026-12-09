package com.wallet.engine.service;

import com.wallet.engine.dto.AccountResponse;
import com.wallet.engine.dto.CreateAccountRequest;

public interface AccountService {
    AccountResponse createAccount(CreateAccountRequest request);
}

