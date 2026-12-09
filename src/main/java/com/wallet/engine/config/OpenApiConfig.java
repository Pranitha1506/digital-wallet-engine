package com.wallet.engine.config;

import io.swagger.v3.oas.models.OpenAPI;
import io.swagger.v3.oas.models.info.Info;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
public class OpenApiConfig {

    @Bean
    public OpenAPI digitalWalletOpenApi() {
        return new OpenAPI().info(new Info()
                .title("Digital Wallet & Transaction Processing Engine")
                .version("v1")
                .description("REST API for wallet account, balance, and ledger operations."));
    }
}

