# Plano de provisionamento — WhatsApp CRM 2.0 (08/12/2026)

**Infraestrutura independente provisionada; nenhuma alteração no CRM 1.0 nem conexão com o número oficial.** Manter CRM 1.0 e receptor de testes operacionais. Não conectar o número oficial, criar banco ou ampliar IAM, habilitar backups/TTL, cadastrar cartão ou contratar serviços sem autorização específica.

| Ordem | Recurso ou verificação | Critério de avanço |
|---|---|---|
| 1 | Confirmar custo e aprovação da responsável | Projeto existente, permissão explícita para recursos adicionais e cobrança por uso; sem mudança de plano ou cartão. |
| 2 | Firestore | Criar somente após autorização base nomeada crm-whatsapp-live (região São Paulo, a confirmar); regras negam clientes diretos; conta técnica exclusiva limitada à base; nenhuma migração da base comercial ou de testes. |
| 3 | Receptor de produção | Projeto Vercel independente do receptor de testes; origem HTTPS, módulo, webhook, envio automático e rodízio inicialmente desativados; configurar somente após revisão de plano/limites. |
| 4 | Credenciais | Usar variáveis do rascunho whatsapp-live.env.example em ambiente autorizado; chaves independentes sem imprimir valores; IAM e origem revisados. Não copiar segredos do piloto. |
| 5 | Meta | Verificar disponibilidade de coexistência Embedded Signup v4, permissões, titularidade, cobrança e configuração de assinatura de webhooks. Não iniciar cadastro nem importação de histórico sem consentimento. |
| 6 | Implementação de transporte live | Integrar identidade verificada, armazenamento, reserva atômica, resolução de contato, janela de serviço, confirmação de entrega, métricas e controles de pausa. Pré-verificação mantém activationAllowed=false até revisão do código. |
| 7 | Homologação real | Dois contatos autorizados, recebimento e envio manual, transferência, encerramento, duplicidades, limites e recibos. Sem mensagens a clientes reais nessa etapa; não ativar automação. |
| 8 | Liberação | Aprovação explícita do número oficial e do go-live; manter referência de rollback, desligamento administrativo e plano de recuperação pelo WhatsApp Business. |

## Controle de custo
- Teto proposto/aprovado para o CRM: 900 tentativas reservadas por mês; o limite técnico não garante custo zero, pois cobrança/entrega e mensagens fora do CRM dependem da conta.
- Firestore nomeado tem cobrança por uso. O desenho não replica histórico integral, arquivos ou mídia, nem habilita backup pago. A política de retenção deve ser aprovada antes de excluir registros.
- Não habilitar campanhas, templates ou respostas automáticas no primeiro piloto. Verificar Billing Hub e franquia aplicável antes da operação.

## Referências oficiais
- https://developers.facebook.com/documentation/business-messaging/whatsapp/overview/
- https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users
- https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing
- https://firebase.google.com/docs/firestore/pricing

## Referência de rollback
CRM 1.0: main, commit 38c4f4d8aee0c6918cdd67ce1f63a32763c91736, deployment de produção dpl_ErBjLM2UwWZqtY4cU8SKUnBqXzXW. Receptor de testes dpl_4DfhajqEtTZKyXAJV6yPPZPc9kx1. Não promover a branch de integração automaticamente.

## Evidências — 08/12/2026
- Firestore `crm-whatsapp-live` criado em `southamerica-east1`, edição Standard, vazio; regras ativas negam toda leitura/gravação por clientes diretamente. Atualizações em tempo real, recuperação pontual e backups programados desativados. Nenhuma migração ou exclusão.
- Conta de serviço `crm-whatsapp-live` criada sem chave ou papel atribuído. Pendente exclusivamente `roles/datastore.user` condicionado a `resource.name == "projects/studio-4254367347-1a796/databases/crm-whatsapp-live"`. Não conceder papel sem condição.
- Projeto isolado Vercel `crm-florencio-whatsapp-live` (`prj_4LO7f5YBKdKRv8Euhu2NiAzKEumb`): deployment `dpl_5rzGmyaopALgj7JrhT6J8xYymDi7` READY. Stub sem conexão ao Firestore/Meta e sem variáveis secretas. GET `/api/webhook` e GET `/api/inbox-v2` validados: ambos HTTP 503, `{"status":"disabled","activationAllowed":false}`, `Cache-Control: no-store`. O stub nunca processa requisições. Não representa implementação do transporte real.
- Deployments preservados: CRM 1.0 `dpl_ErBjLM2UwWZqtY4cU8SKUnBqXzXW` READY, receptor de testes `dpl_4DfhajqEtTZKyXAJV6yPPZPc9kx1` READY. Sem alteração de plano/cartão.

## Evidências — 10/12/2026
- Autorização da responsável recebida; política IAM salva com sucesso no projeto Google Cloud. Conta `crm-whatsapp-live@studio-4254367347-1a796.iam.gserviceaccount.com` recebeu somente o papel `roles/datastore.user` com condição `resource.name == "projects/studio-4254367347-1a796/databases/crm-whatsapp-live"`, título `Acesso exclusivo ao WhatsApp Live`. Reaberta e conferida a expressão persistida no IAM; nenhum papel incondicional adicionado e nenhuma chave gerada. Validação de isolamento é de configuração, não teste autenticado em runtime; confirmação positiva/negativa via client/API permanece pendente após autorização da identidade do receptor.
- Vercel: deployments live `dpl_5rzGmyaopALgj7JrhT6J8xYymDi7`, CRM 1.0 `dpl_ErBjLM2UwWZqtY4cU8SKUnBqXzXW` e teste `dpl_4DfhajqEtTZKyXAJV6yPPZPc9kx1` continuam READY. Não houve alteração nesses deployments nesta etapa.
- Próxima decisão: preferir autenticação sem chave persistente por OIDC/Workload Identity Federation restrita ao receptor live e à conta técnica exclusiva. A configuração de confiança e concessão de impersonação requer autorização específica. Não ativar transporte real antes da validação da identidade e dos controles de custo. Referências: https://firebase.google.com/docs/firestore/manage-databases e https://vercel.com/docs/oidc/gcp.

## Evidências — 10/12/2026 — autenticação OIDC e isolamento real
- Autorização recebida para conexão Vercel-GCP sem chave persistente. Configurada OIDC no projeto Vercel `crm-florencio-whatsapp-live` (somente ele), emissor Team. Google Cloud: pool `crm-whatsapp-live-vercel` e provedor `vercel-crm-whatsapp-live`, ativos; emissor `https://oidc.vercel.com/laurienes-projects`, público-alvo padrão do provedor, mapeamento `google.subject = assertion.sub`.
- Condição de atributo exige sujeito exato `owner:laurienes-projects:project:crm-florencio-whatsapp-live:environment:production`, ID da equipe `team_2vJ3NjpZjHfaTnYboYUTKL7h`, ID do projeto `prj_4LO7f5YBKdKRv8Euhu2NiAzKEumb` e ambiente `production`. Somente esse subject vinculado à conta técnica `crm-whatsapp-live` (na aba Contas de serviço conectadas, conferida a expressão persistida). Nenhuma chave privada gerada; a conta continua restrita pelo IAM ao banco live.
- Variáveis de configuração não secretas adicionadas exclusivamente ao ambiente production do receptor live: GCP_PROJECT_ID, GCP_PROJECT_NUMBER, GCP_SERVICE_ACCOUNT_EMAIL, GCP_WORKLOAD_IDENTITY_POOL_ID, GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID, GCP_AUDIENCE e FIRESTORE_DATABASE_ID. Não foram alterados ambientes do CRM 1.0 nem de teste.
- Build Vercel `dpl_GXMy7DLmvc7petXNwKPM56BgLDo8`, READY, executou teste de troca de token com credencial de curta duração e GET de documento fictício inexistente, sem leitura de conversas ou gravação: troca PASS; `crm-whatsapp-live` HTTP 404; `crm-whatsapp` HTTP 403; `(default)` HTTP 403. Log final `CRM_WIF isolation: PASS; no data written or response contents logged`. Evidência de isolamento autenticado na API, em build de produção do receptor próprio, não integração do transporte em runtime.
- Endpoints do novo deployment validados: GET /api/webhook e GET /api/inbox-v2 retornam HTTP 503, activationAllowed=false e Cache-Control no-store. Sem conexão Meta, sem envio real. CRM 1.0 e receptor teste continuam nos deployments READY anteriores, inalterados. Próxima etapa: implementar transporte live atrás de controles de ativação, testar o uso do OIDC nas funções, persistência mínima e limites com dados sintéticos. Não ativar número oficial.

## Preparação do receptor com OIDC — 10/12/2026
- Nova composição interna `webhook-receiver/lib/live-runtime-oidc.mjs`, restrita aos identificadores provisionados, sem credencial persistente/fallback, com validação de env de produção do receptor isolado e escopo das requisições ao Firestore nomeado e coleções conhecidas. Adaptador de SDK `live-runtime-vercel.mjs` utiliza OIDC e ExternalAccountClient sob demanda, sem ler tokens no import.
- Conecta os componentes existentes de armazenamento mínimo, deduplicação atômica, leitura autorizada da conversa e reserva de orçamento. Rotas específicas do receptor independente ficam em `webhook-receiver/live-api` e SEMPRE retornam HTTP 503 com activationAllowed=false, inclusive com flag true. Não expõem a composição interna nem conectam a Meta. A construção separada usa `live-package.json`, mapeia live-api para api, e copia somente dependências necessárias de lib e tests; não usar as rotas de teste.
- Testes locais: 81/81 usando dados sintéticos, incluindo 4 novos testes OIDC (restrições, composição autenticada simulada, falha de troca de token, desativação). A composição de armazenamento e orçamento foi testada com Firestore simulado, sem escrita no banco real, nenhuma mensagem. A identidade autenticada de build já foi validada na etapa anterior. Ainda não há homologação autenticada da função em runtime nem ativação real. O preflight do receptor foi atualizado para validar OIDC e proibir chave privada; o perfil CRM legacy ainda precisa revisão antes de go-live.

- Deploy Vercel independente `dpl_5Wzpd4tS4V1tvQynjnUnDtbK7Ha9` READY, sourceCommit `d1c20cd587099ad2d32a69d5f5be319277fe2345`; build repetiu 4/4 testes e importou os SDKs oficiais. GET /api/webhook e /api/inbox-v2 validados: HTTP 503, activationAllowed=false, Cache-Control no-store. CRM 1.0 e receptor de testes permanecem READY nos mesmos deployments. Não houve acesso à Meta, alterações no banco real, cobrança contratada nem geração de chaves privadas. A suíte local também foi repetida após revisão do preflight: 81/81. Próximo passo: preparar o processador/transportador interno da Meta e homologar runtime com credenciais e dados sintéticos, ainda mantendo a ativação bloqueada.
