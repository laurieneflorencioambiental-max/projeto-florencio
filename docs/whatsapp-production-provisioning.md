# Plano de provisionamento — WhatsApp CRM 2.0 (rascunho, 08/12/2026)

**Nenhuma etapa abaixo foi executada em produção.** Manter CRM 1.0 e receptor de testes operacionais. Não conectar o número oficial, criar banco ou ampliar IAM, habilitar backups/TTL, cadastrar cartão ou contratar serviços sem autorização específica.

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
