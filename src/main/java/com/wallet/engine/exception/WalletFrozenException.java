package com.wallet.engine.exception;

public class WalletFrozenException extends RuntimeException {
    public WalletFrozenException(String message) { super(message); }
}

