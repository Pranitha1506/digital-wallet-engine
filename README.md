# Digital Wallet & Transaction Processing Engine

A Java 17 / Spring Boot 3 backend for wallet accounts, balance mutations, and a queryable transaction ledger. Monetary values are represented as `BigDecimal` at four fractional digits; balance-changing operations are ACID transactions protected by pessimistic wallet locks.

## Architecture

The application is organized under `com.wallet.engine`:

- `controller`: versioned REST API endpoints and request validation.
- `dto`: validated request and response types.
- `entity`: JPA mappings for users, wallets, ledger transactions, and idempotency responses.
- `repository`: Spring Data repositories, including `PESSIMISTIC_WRITE` wallet lookup.
- `service`: account and wallet operations plus transactional deposit, withdrawal, and transfer processing.
- `exception`: domain exceptions and a uniform REST error response.
- `config`: OpenAPI metadata.

Transfers lock both wallet rows in ascending wallet ID order. A successful balance mutation and its immutable ledger entry and idempotency response commit together. The database's unique idempotency key handles concurrent submissions; matching requests replay the stored response, while a changed request receives HTTP 409.

## Database schema

`src/main/resources/schema.sql` creates the MySQL tables:

- `users`: unique email and phone.
- `wallets`: one wallet per user, unique account number, currency/status, four-place non-negative balance, and optimistic version.
- `transactions`: immutable successful/failed ledger records with source/destination foreign keys and reference UUID.
- `idempotency_records`: request hash, response status/body, and key.

The schema includes source/destination history indexes, balance/type/status checks, and `v_wallet_transaction_summary` with per-wallet credits, debits, and ledger count. The schema script runs on application startup; Hibernate validates entity mappings against it.

## Prerequisites and setup

- JDK 17 or newer.
- Maven 3.6+.
- MySQL 8+ running locally (or provide an alternate JDBC URL).

Create a database user with schema privileges, or use the local defaults. Credentials are environment-configurable and are not stored in the repository:

```powershell
$env:DB_URL = "jdbc:mysql://localhost:3306/digital_wallet_db?createDatabaseIfNotExist=true"
$env:DB_USER = "root"
$env:DB_PASSWORD = ""
mvn spring-boot:run
```

Default datasource URL and username are `jdbc:mysql://localhost:3306/digital_wallet_db?createDatabaseIfNotExist=true` and `root`; the default password is empty for local development. Set `DB_PASSWORD` (and preferably a restricted database user) outside local development.

Run the complete test suite using the in-memory H2 database:

```powershell
mvn clean test
```

The tests do not require a running MySQL server. To build a runnable jar, use `mvn clean package`, then `java -jar target/digital-wallet-engine-1.0.0.jar`.

## API

The web dashboard is served at `/` when the backend is running. It supports account creation, wallet lookup and status, deposits, withdrawals, transfers, and filtered transaction history. The dashboard calls this application's API directly; no separate frontend server is required.

Swagger UI: [http://localhost:8080/swagger-ui.html](http://localhost:8080/swagger-ui.html)  
OpenAPI document: [http://localhost:8080/v3/api-docs](http://localhost:8080/v3/api-docs)

Amounts are positive decimal values with no more than four decimal places. Deposit, withdrawal, and transfer requests require a unique `Idempotency-Key` header (up to 128 characters). Ledger results are paginated (`page`, `size`, maximum size 100) and can be filtered by `type` and `status`.

### Example requests

Create two accounts; the response includes each new wallet's ID:

```bash
curl -X POST http://localhost:8080/api/v1/accounts \
  -H "Content-Type: application/json" \
  -d '{"fullName":"Avery Example","email":"avery@example.com","phone":"+15551234567"}'

curl -X POST http://localhost:8080/api/v1/accounts \
  -H "Content-Type: application/json" \
  -d '{"fullName":"Jordan Example","email":"jordan@example.com","phone":"+15557654321"}'
```

Deposit and withdraw (replace `{walletId}` and use a fresh idempotency key per distinct operation):

```bash
curl -X POST http://localhost:8080/api/v1/wallets/{walletId}/deposit \
  -H "Content-Type: application/json" -H "Idempotency-Key: deposit-001" \
  -d '{"amount":250.0000,"description":"Initial funding"}'

curl -X POST http://localhost:8080/api/v1/wallets/{walletId}/withdraw \
  -H "Content-Type: application/json" -H "Idempotency-Key: withdrawal-001" \
  -d '{"amount":25.0000,"description":"Cash withdrawal"}'
```

Transfer between wallet IDs, read wallet details and filtered ledger history, or change wallet status:

```bash
curl -X POST http://localhost:8080/api/v1/transfers \
  -H "Content-Type: application/json" -H "Idempotency-Key: transfer-001" \
  -d '{"sourceWalletId":1,"destinationWalletId":2,"amount":50.0000,"description":"P2P payment"}'

curl "http://localhost:8080/api/v1/wallets/1"
curl "http://localhost:8080/api/v1/wallets/1/transactions?type=P2P_TRANSFER&status=SUCCESS&page=0&size=20"
curl -X PATCH http://localhost:8080/api/v1/wallets/1/status \
  -H "Content-Type: application/json" -d '{"status":"FROZEN"}'
```

Errors use a consistent JSON shape: `timestamp`, `status`, `error`, `message`, and `path`.

