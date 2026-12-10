package com.finance.api.config;

import java.util.Map;
import java.util.UUID;
import org.springframework.boot.actuate.info.Info;
import org.springframework.boot.actuate.info.InfoContributor;
import org.springframework.stereotype.Component;

/**
 * Põe em {@code /api/actuator/info} um id sorteado a cada subida do app:
 * {@code {"instance":{"id":"..."}}}.
 *
 * <p>O workflow de deploy lê o id antes de chamar o Render e espera ele mudar.
 * Só a versão não basta num redeploy da mesma versão (variável nova no
 * Environment Group): a instância antiga já responde com esse número. Um UUID
 * aleatório não revela nada, ao contrário do horário de subida.
 */
@Component
class InstanceInfoContributor implements InfoContributor {

    private final String id = UUID.randomUUID().toString();

    @Override
    public void contribute(Info.Builder builder) {
        builder.withDetail("instance", Map.of("id", id));
    }
}
