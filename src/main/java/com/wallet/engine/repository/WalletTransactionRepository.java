package com.wallet.engine.repository;

import com.wallet.engine.entity.WalletTransaction;
import com.wallet.engine.enums.TransactionStatus;
import com.wallet.engine.enums.TransactionType;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface WalletTransactionRepository extends JpaRepository<WalletTransaction, Long> {

    @Query("""
            select t from WalletTransaction t
            where (t.sourceWallet.id = :walletId or t.destinationWallet.id = :walletId)
              and (:type is null or t.type = :type)
              and (:status is null or t.status = :status)
            """)
    Page<WalletTransaction> findHistory(@Param("walletId") Long walletId,
                                        @Param("type") TransactionType type,
                                        @Param("status") TransactionStatus status,
                                        Pageable pageable);
}

