CREATE TABLE IF NOT EXISTS users (
    id BIGINT NOT NULL AUTO_INCREMENT,
    full_name VARCHAR(150) NOT NULL,
    email VARCHAR(254) NOT NULL,
    phone VARCHAR(32) NOT NULL,
    created_at TIMESTAMP(6) NOT NULL,
    CONSTRAINT pk_users PRIMARY KEY (id),
    CONSTRAINT uq_users_email UNIQUE (email),
    CONSTRAINT uq_users_phone UNIQUE (phone)
);

CREATE TABLE IF NOT EXISTS wallets (
    id BIGINT NOT NULL AUTO_INCREMENT,
    user_id BIGINT NOT NULL,
    account_number VARCHAR(36) NOT NULL,
    balance DECIMAL(19,4) NOT NULL DEFAULT 0.0000,
    currency VARCHAR(3) NOT NULL DEFAULT 'INR',
    status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE',
    version BIGINT NOT NULL DEFAULT 0,
    created_at TIMESTAMP(6) NOT NULL,
    updated_at TIMESTAMP(6) NOT NULL,
    CONSTRAINT pk_wallets PRIMARY KEY (id),
    CONSTRAINT uq_wallets_user UNIQUE (user_id),
    CONSTRAINT fk_wallets_user FOREIGN KEY (user_id) REFERENCES users (id),
    CONSTRAINT ck_wallets_non_negative_balance CHECK (balance >= 0),
    CONSTRAINT ck_wallets_status CHECK (status IN ('ACTIVE', 'FROZEN')),
    UNIQUE INDEX idx_wallets_account_number (account_number)
);

CREATE TABLE IF NOT EXISTS transactions (
    id BIGINT NOT NULL AUTO_INCREMENT,
    reference_id VARCHAR(36) NOT NULL,
    source_wallet_id BIGINT NULL,
    destination_wallet_id BIGINT NULL,
    amount DECIMAL(19,4) NOT NULL,
    type VARCHAR(20) NOT NULL,
    status VARCHAR(16) NOT NULL,
    description VARCHAR(500) NULL,
    idempotency_key VARCHAR(128) NULL,
    created_at TIMESTAMP(6) NOT NULL,
    CONSTRAINT pk_transactions PRIMARY KEY (id),
    CONSTRAINT uq_transactions_reference UNIQUE (reference_id),
    CONSTRAINT fk_transactions_source FOREIGN KEY (source_wallet_id) REFERENCES wallets (id),
    CONSTRAINT fk_transactions_destination FOREIGN KEY (destination_wallet_id) REFERENCES wallets (id),
    CONSTRAINT ck_transactions_positive_amount CHECK (amount > 0),
    CONSTRAINT ck_transactions_type CHECK (type IN ('DEPOSIT', 'WITHDRAWAL', 'P2P_TRANSFER')),
    CONSTRAINT ck_transactions_status CHECK (status IN ('SUCCESS', 'FAILED')),
    INDEX idx_transactions_source_created (source_wallet_id, created_at),
    INDEX idx_transactions_destination_created (destination_wallet_id, created_at)
);

CREATE TABLE IF NOT EXISTS idempotency_records (
    idempotency_key VARCHAR(128) NOT NULL,
    request_hash CHAR(64) NOT NULL,
    http_status INTEGER NOT NULL,
    response_body TEXT NOT NULL,
    created_at TIMESTAMP(6) NOT NULL,
    CONSTRAINT pk_idempotency_records PRIMARY KEY (idempotency_key)
);

CREATE OR REPLACE VIEW v_wallet_transaction_summary AS
SELECT
    u.id AS user_id,
    w.id AS wallet_id,
    w.account_number,
    COALESCE(SUM(CASE
        WHEN t.destination_wallet_id = w.id AND t.status = 'SUCCESS' THEN t.amount
        ELSE 0
    END), 0) AS total_credits,
    COALESCE(SUM(CASE
        WHEN t.source_wallet_id = w.id AND t.status = 'SUCCESS' THEN t.amount
        ELSE 0
    END), 0) AS total_debits,
    COUNT(DISTINCT t.id) AS transaction_count
FROM users u
JOIN wallets w ON w.user_id = u.id
LEFT JOIN transactions t
    ON t.source_wallet_id = w.id OR t.destination_wallet_id = w.id
GROUP BY u.id, w.id, w.account_number;

