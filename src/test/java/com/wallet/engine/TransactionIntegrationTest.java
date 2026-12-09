package com.wallet.engine;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.wallet.engine.dto.AccountResponse;
import com.wallet.engine.dto.CreateAccountRequest;
import com.wallet.engine.dto.MoneyRequest;
import com.wallet.engine.dto.TransferRequest;
import com.wallet.engine.entity.Wallet;
import com.wallet.engine.enums.TransactionStatus;
import com.wallet.engine.exception.InsufficientFundsException;
import com.wallet.engine.repository.IdempotencyRecordRepository;
import com.wallet.engine.repository.UserAccountRepository;
import com.wallet.engine.repository.WalletRepository;
import com.wallet.engine.repository.WalletTransactionRepository;
import com.wallet.engine.service.AccountService;
import com.wallet.engine.service.IdempotentTransactionProcessor;
import com.wallet.engine.service.TransactionService;
import com.wallet.engine.service.WalletService;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:wallet-tests;DB_CLOSE_DELAY=-1;LOCK_TIMEOUT=15000",
        "spring.datasource.username=sa",
        "spring.datasource.password=",
        "spring.datasource.driver-class-name=org.h2.Driver",
        "spring.jpa.hibernate.ddl-auto=create-drop",
        "spring.sql.init.mode=never"
})
@AutoConfigureMockMvc
class TransactionIntegrationTest {

    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private AccountService accountService;
    @Autowired private WalletService walletService;
    @Autowired private TransactionService transactionService;
    @Autowired private IdempotentTransactionProcessor transactionProcessor;
    @Autowired private UserAccountRepository userRepository;
    @Autowired private WalletRepository walletRepository;
    @Autowired private WalletTransactionRepository transactionRepository;
    @Autowired private IdempotencyRecordRepository idempotencyRepository;

    @BeforeEach
    void cleanDatabase() {
        transactionRepository.deleteAll();
        idempotencyRepository.deleteAll();
        walletRepository.deleteAll();
        userRepository.deleteAll();
    }

    @Test
    void listWalletsReturnsNamesAndAccountDetails() throws Exception {
        AccountResponse account = createAccount("listed-wallet");

        MvcResult result = mockMvc.perform(get("/api/v1/wallets"))
                .andExpect(status().isOk())
                .andReturn();

        JsonNode wallets = objectMapper.readTree(result.getResponse().getContentAsString());
        assertEquals(1, wallets.size());
        assertEquals(account.wallet().id(), wallets.get(0).get("id").asLong());
        assertEquals(account.fullName(), wallets.get(0).get("fullName").asText());
        assertEquals(account.wallet().accountNumber(), wallets.get(0).get("accountNumber").asText());
    }

    @Test
    void repeatedTransferRequestReturnsSameReferenceAndDebitsOnlyOnce() throws Exception {
        AccountResponse sender = createAccount("sender");
        AccountResponse recipient = createAccount("recipient");
        transactionService.deposit(sender.wallet().id(), new MoneyRequest(new BigDecimal("1000.0000"), "funding"),
                "fund-" + UUID.randomUUID());

        TransferRequest transfer = new TransferRequest(sender.wallet().id(), recipient.wallet().id(),
                new BigDecimal("125.2500"), "same request");
        String requestJson = objectMapper.writeValueAsString(transfer);
        String key = "transfer-" + UUID.randomUUID();

        MvcResult firstResult = mockMvc.perform(post("/api/v1/transfers")
                        .header("Idempotency-Key", key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(requestJson))
                .andExpect(status().isCreated())
                .andReturn();
        MvcResult replayResult = mockMvc.perform(post("/api/v1/transfers")
                        .header("Idempotency-Key", key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(requestJson))
                .andExpect(status().isCreated())
                .andReturn();

        JsonNode first = objectMapper.readTree(firstResult.getResponse().getContentAsString());
        JsonNode replay = objectMapper.readTree(replayResult.getResponse().getContentAsString());
        assertEquals(first.get("referenceId").asText(), replay.get("referenceId").asText());
        assertEquals(new BigDecimal("874.7500"), walletService.getWallet(sender.wallet().id()).balance());
        assertEquals(1, transactionRepository.findAll().stream()
                .filter(transaction -> transaction.getType() == com.wallet.engine.enums.TransactionType.P2P_TRANSFER)
                .count());
    }

    @Test
    void concurrentTransfersCannotSpendWalletBalanceTwice() throws Exception {
        AccountResponse sender = createAccount("concurrent-sender");
        AccountResponse recipient = createAccount("concurrent-recipient");
        Wallet fundedSender = walletRepository.findById(sender.wallet().id()).orElseThrow();
        fundedSender.setBalance(new BigDecimal("1000.0000"));
        walletRepository.saveAndFlush(fundedSender);

        int requestCount = 10;
        ExecutorService executor = Executors.newFixedThreadPool(requestCount);
        CountDownLatch ready = new CountDownLatch(requestCount);
        CountDownLatch start = new CountDownLatch(1);
        AtomicInteger successes = new AtomicInteger();
        AtomicInteger insufficientFunds = new AtomicInteger();
        List<Future<?>> futures = new ArrayList<>();

        try {
            for (int i = 0; i < requestCount; i++) {
                final int index = i;
                futures.add(executor.submit(() -> {
                    ready.countDown();
                    if (!start.await(10, TimeUnit.SECONDS)) {
                        throw new IllegalStateException("Timed out waiting to start concurrent transfers.");
                    }
                    try {
                        transactionProcessor.transfer(new TransferRequest(sender.wallet().id(),
                                recipient.wallet().id(), new BigDecimal("200.0000"), "concurrent transfer"),
                                "concurrent-" + index + "-" + UUID.randomUUID());
                        successes.incrementAndGet();
                    } catch (InsufficientFundsException ex) {
                        insufficientFunds.incrementAndGet();
                    }
                    return null;
                }));
            }
            assertTrue(ready.await(10, TimeUnit.SECONDS), "All transfer threads should be ready.");
            start.countDown();
            for (Future<?> future : futures) {
                future.get(30, TimeUnit.SECONDS);
            }
        } finally {
            start.countDown();
            executor.shutdownNow();
            assertTrue(executor.awaitTermination(10, TimeUnit.SECONDS));
        }

        assertEquals(5, successes.get());
        assertEquals(5, insufficientFunds.get());
        assertEquals(new BigDecimal("0.0000"), walletService.getWallet(sender.wallet().id()).balance());
        assertEquals(5, transactionRepository.count());
        assertNotNull(walletService.getWallet(recipient.wallet().id()));
    }

    @Test
    void conflictingRequestBodyWithSameKeyReturnsConflict() throws Exception {
        AccountResponse sender = createAccount("conflict-sender");
        AccountResponse recipient = createAccount("conflict-recipient");
        transactionService.deposit(sender.wallet().id(), new MoneyRequest(new BigDecimal("100.0000"), null),
                "initial-" + UUID.randomUUID());

        mockMvc.perform(post("/api/v1/transfers")
                        .header("Idempotency-Key", "conflict-key")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new TransferRequest(sender.wallet().id(),
                                recipient.wallet().id(), new BigDecimal("10.0000"), null))))
                .andExpect(status().isCreated());

        MvcResult conflict = mockMvc.perform(post("/api/v1/transfers")
                        .header("Idempotency-Key", "conflict-key")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new TransferRequest(sender.wallet().id(),
                                recipient.wallet().id(), new BigDecimal("11.0000"), null))))
                .andExpect(status().isConflict())
                .andReturn();
        assertEquals(409, objectMapper.readTree(conflict.getResponse().getContentAsString()).get("status").asInt());
        assertEquals(TransactionStatus.SUCCESS, transactionRepository.findAll().get(1).getStatus());
    }

    private AccountResponse createAccount(String prefix) {
        String unique = prefix + "-" + UUID.randomUUID();
        return accountService.createAccount(new CreateAccountRequest(
                "Test " + prefix, unique + "@example.test", "+1" + Math.abs(unique.hashCode()) + "00"));
    }
}

