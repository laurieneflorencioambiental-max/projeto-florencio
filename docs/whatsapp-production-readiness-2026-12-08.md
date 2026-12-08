# Preparação da produção — CRM Grupo Florencio
Data: 08/12/2026. Preparação somente em código e documentação da branch de testes. Não constitui uma liberação.

## Estado verificado
- CRM 1.0: produção preservada em `main`, commit `38c4f4d8aee0c6918cdd67ce1f63a32763c91736`, último deployment READY `dpl_ErBjLM2UwWZqtY4cU8SKUnBqXzXW`.
- CRM 2.0: preview homologado `dpl_6Pzpddgo5cvY3DJJBMkYiadmgb2v`, commit `20f6eca56d3715cf790f616147047e980bcffaea`.
- Receptor dedicado de teste: `dpl_4DfhajqEtTZKyXAJV6yPPZPc9kx1`, READY. A classificação Production deste projeto separado não equivale à produção comercial.
- Inventário Vercel somente por metadados: 18 variáveis WhatsApp/Meta do CRM retornadas para Preview da branch de integração; 11 variáveis do receptor retornadas para seu ambiente dedicado de teste. Nenhum valor secreto lido ou alterado. O inventário não confirma variáveis eventualmente ocultas por permissões.
- 28 testes anteriormente homologados; quatro novos testes passaram de verificação estrutural da configuração futura. Suíte completa local com serviços simulados: 32/32.

## Decisão provisória — infraestrutura
Não reaproveitar credenciais, ativos, identidades ou coleções do piloto para processar clientes reais. As rotas e o receptor existentes continuam com bloqueios explícitos de teste; simplesmente remover esses bloqueios não torna o sistema pronto.
Proposta sujeita a aprovação: receptor separado de produção, banco nomeado distinto `crm-whatsapp-live` na região southamerica-east1, conta técnica específica com acesso somente à base live e acesso direto de clientes negado. O banco `crm-whatsapp` de testes e a base comercial original permanecem intactos. Não criar recursos ou modificar IAM sem aprovação. O novo banco nomeado tem custos por uso; não ativar backup, PITR, cartão ou TTL nesta preparação.

## Pré-verificação implementada
- `docs/whatsapp-live.env.example`: nomes e configurações conservadoras, sem valores secretos.
- `node scripts/whatsapp-production-preflight.mjs crm` e `node scripts/whatsapp-production-preflight.mjs receiver`: verificam configuração estrutural local, identificam campos ausentes/inválidos e nunca exibem valores. Não fazem chamadas à Meta, Vercel ou Firestore.
- Os dois perfis exigem módulo desativado durante preparação, chaves distintas quando aplicável, banco separado, rejeição de IDs de piloto e ausência de credenciais de teste. Não validam autenticidade dos tokens, IAM, elegibilidade, cobrança, estado da conta nem recursos reais.
- `activationAllowed` permanece false mesmo com configuração estrutural válida. Não existe adaptador comercial habilitado neste commit. O script não concede autorização, não é mecanismo de controle de envio em execução e não modifica configurações da Vercel.

## Implementação ainda necessária antes de clientes reais
1. Adaptar o receptor e as APIs do CRM para escopo live explícito por ambiente, WABA e Phone Number ID verificados. Separar namespaces, identidades e armazenamento; eliminar hardcodes de teste apenas na implementação live, não no piloto. Proteger as rotas com autenticação e autorização de gestor/atendente; verificar o responsável e estado da conversa na ação. Nenhuma ativação por padrão.
2. Implementar adaptador de persistência mínima com consultas por conversa e paginação, sem duplicar histórico de mensagens ou mídia. Não usar a validação de texto fictício do piloto para dados reais; definir regras operacionais e retenção com responsável. Não apagar registros existentes.
3. Implementar controle de custos antes do envio: reservar atomicamente uma tentativa por mensagem única no mês da conta, sem reenvios automáticos de resultados ambíguos. Proposta inicial conservadora: máximo de 900 tentativas/mês, bloqueando antes de exceder a reserva; sem campanhas/templates e sem respostas automáticas no primeiro piloto. Esse limite ainda não está integrado ao envio, não representa custo garantido e deverá ser aprovado. Confirmar a elegibilidade e franquia da conta, janela de atendimento, preços e regras de entrega no painel oficial.
4. Rever permissões e trilha de auditoria da base comercial separadamente. Validar consultas de histórico, concorrência, cancelamento, reativação e erros de entrega no ambiente isolado. Realizar piloto com dois contatos reais de teste previamente aprovados, sem dados de saúde.
5. Verificar requisitos da Meta para Embedded Signup v4/coexistência, conta elegível, permissões, revisão do app, configuração de cobrança e confirmação do número esperado. O endpoint de callback existente salva conexão como pending_activation; não assina webhooks automaticamente. Não iniciar onboarding sem aprovação específica.
6. Após autorização, configurar infraestrutura live e ativar integração inicialmente em modo de observação/controlado; mensagens de histórico e mídia não serão importadas. Confirmar no aplicativo que o WhatsApp Business continua operacional e validar envio manual em janela permitida com contatos autorizados.
7. Somente com evidências e aprovação de go-live, promover o CRM 2.0. Manter controle administrativo reversível; se necessário, pausar receptor/CRM, não excluir registro nem desconectar conta sem análise, e reverter o deployment para a referência de CRM 1.0. Preservar atendimentos no WhatsApp Business. O rollback de código não desfaz alterações realizadas pela Meta.

## Custos e fontes oficiais consultadas
A documentação da Meta consultada em 08/12/2026 informa que, desde 01/10/2026, a franquia mensal publicada de mensagens de serviço é de 1.000 por número, com cobrança após o limite, salvo condições/exceções aplicáveis à conta. Sem método de pagamento, a documentação indica entrega limitada à franquia aplicável. A cobrança depende de categoria, país e entrega; confirmar no Billing Hub antes de habilitar. Não cadastrar cartão nem autorizar gastos. Não assumir que mensagens dentro de 24h são sempre gratuitas.
- https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing
- https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users
- https://firebase.google.com/docs/firestore/pricing

## Bloqueios atuais
- A configuração live definitiva, IAM, segundo contato autorizado, conexão oficial, política operacional de retenção e aprovação de produção ainda não foram concluídos. Nenhuma alteração na produção nem conexão oficial neste estágio.

## Etapa de controle de custos e adaptador de envio — 08/12/2026

- Implementado módulo servidor `webhook-receiver/lib/production-budget.mjs`, ainda **não conectado a rotas live**. Reserva uma tentativa antes do envio. O contador por Phone Number ID e mês (horário de Brasília) e o marcador opaco por solicitação são escritos juntos, usando o commit atômico e precondições do Firestore. Nova chave exclusiva `WHATSAPP_LIVE_BUDGET_KEY` (não reutilizar a chave de conversa, sessão ou criptografia). A chave deve permanecer estável; rotação requer migração controlada dos contadores e marcadores antes de reativar para não zerar a contagem. Nenhuma chave real foi gerada ou salva.
- Teto inicial aprovado: 900 tentativas por mês no CRM (pode ser reduzido). Tentativa reservada não é devolvida se a resposta for rejeitada, incerta, ou se a autorização mudar. Duplicatas são bloqueadas também depois da virada do mês. A métrica é tentativa reservada, não cobrança ou entrega confirmada. Envio fora do adaptador, diferenças de horário/entrega e condições de conta exigem conferência na Meta; não garante custo zero.
- `webhook-receiver/lib/staged-service-adapter.mjs` orquestra envio manual de serviço **somente por simulação**, em conversa autorizada e ativa dentro da janela de atendimento de 24h, sem templates. Revalida autorização, período e módulo após a reserva. Usa dependências injetadas; não tem URL de envio para a Meta nem exposição HTTP. Nenhuma solicitação legítima fora da simulação é enviada.
- O armazenamento de orçamento proposto guarda somente mês, identificador derivado por chave, contador e marcador técnico. Não inclui texto, número bruto, mídia, UID ou credencial. A retenção dos marcadores deve ser definida antes da operação real; não excluir sem revisão, pois pode permitir duplicatas.
- Nove novos testes offline com Firestore e transporte simulados: limite concorrente, duplicata simultânea, mudança de mês, resultado ambíguo, rejeição de ativos de teste e estados inválidos, janela e permissão, reserva prévia, mudança de autorização e falta de reenvio. Suíte completa local: 41/41. O banco live não foi criado e nenhuma mensagem real foi enviada.
- Próxima implementação: conectar adaptadores ao fluxo real autenticado e ao armazenamento live autorizado; validar atomicidade e concorrência no ambiente isolado, criar configuração de produção somente com autorização, testar dois contatos reais aprovados e monitorar faturamento. Até então a pré-verificação mantém `activationAllowed:false`.

Referência técnica: https://docs.cloud.google.com/firestore/docs/reference/rest/v1/projects.databases.documents/commit

## Etapa de autorização e armazenamento do adaptador — 08/12/2026

- `live-draft-reader.mjs`: contrato somente leitura do banco futuro `crm-whatsapp-live`. Ausência da configuração ou erro bloqueia a operação. Carrega controle global, política de envio, conversa e, para atendentes, vínculo de setor e responsável derivado por chave. Gestores vêm de lista do servidor. Não busca números brutos de destinatários, texto, mídia ou histórico.
- `authenticated-staged-gateway.mjs`: handler interno de simulação. Valida origem, identidade verificada, tamanho e estrutura do corpo, texto fictício marcado TESTE e conversa selecionada. O cliente não define ator, cargo, destinatário, limite, modo live, template ou horário da última mensagem. Autorização é revalidada antes da simulação, com reserva de orçamento.
- `src/lib/whatsapp/live-draft.server.ts`: composição server-only com a verificação Firebase existente; somente Preview da branch de integração. Não registra rota HTTP, não conecta ao banco live e não expõe transporte oficial.
- 5 novos casos offline com serviços sintéticos, totalizando 46/46 testes do receptor em desenvolvimento. Fixture adicional do build usa a composição TypeScript e verificação Firebase com chamadas simuladas. Build Preview passa a executar toda a suíte do receptor isolando variáveis de credenciais do subprocesso. Status do build deve ser confirmado na Vercel.
- Dados esperados no futuro banco live: `whatsapp-live-control/module` e `send-policy`; `whatsapp-live-conversations/<chave opaca>`; `whatsapp-live-team/<chave opaca do colaborador>`; orçamento/marcadores já definidos. Documentos exigem environment=live e schemaVersion=1. Não foram criados documentos ou recursos live.
- Pendências reais: implementar entrada de eventos Meta e ciclo de conversas no armazenamento live; resolver destinatário validado com minimização de dados e proteção em repouso; integrar transporte oficial e autorização em rotas aprovadas; verificar IAM e custos e homologar segundo contato. Nenhuma ativação ou mudança de produção.
