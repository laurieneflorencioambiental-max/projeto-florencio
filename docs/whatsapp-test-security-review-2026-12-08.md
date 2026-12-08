# Revisão de segurança e privacidade — WhatsApp de testes

Data: 08/12/2026. Escopo: branch feat/whatsapp-embedded-signup, receptor de testes e caixa de entrada. Não constitui certificação de segurança ou conformidade jurídica.

## Controles revisados
- APIs do CRM exigem identidade Firebase; operações mutáveis exigem origem configurada; rotas de atendimento ficam restritas ao preview e à branch de integração.
- O gestor é autorizado por lista dedicada; atendentes isolados têm identidade separada e acesso por setor e responsável.
- Histórico retorna somente registros identificados da conversa selecionada e não atribui registros legados sem identificação.
- Receptor limita ativos e destinatário à configuração de testes, valida assinatura de notificação e autorização do canal de envio; resposta manual valida conversa.
- Testes locais com dados sintéticos e serviços simulados: 16/16 aprovados (coexistência, histórico, envio, concorrência e desativação da rota antiga).
- A rota manual legada foi aposentada no código; a versão atual continua sendo a única rota de envio do CRM. Publicação do receptor confirmada na Vercel: READY em 08/12/2026.

## Pendências antes de dados reais
1. Verificação efetuada em 08/12/2026 nos consoles Firebase e Google Cloud: a base nomeada crm-whatsapp está ativa, região southamerica-east1, e suas regras vigentes negam leitura e gravação direta de clientes. A conta técnica CRM WhatsApp tem papel Usuário do Cloud Datastore com condição de acesso exclusiva a essa base. Confirmar separadamente a identidade efetivamente usada pelos deployments e manter revisão de menor privilégio. Não foram alteradas regras ou permissões.
2. Aplicar princípio do menor privilégio às credenciais de servidor e definir revisão/rotação segura das chaves, sem registrar valores em logs.
3. Definir retenção, descarte, tratamento de solicitação do titular, acesso e trilha de auditoria. As validações de texto fictício não são garantia de anonimização; proibir dados reais neste piloto.
4. Evoluir a leitura histórica para consulta restrita à conversa no armazenamento, com índice adequado e paginação; hoje o servidor filtra os resultados antes da resposta.
5. Confirmar que o envio autorizado verifica a situação e o responsável no momento da ação; reavaliar concorrência de mudanças de disponibilidade e de transferência.
6. Revisar separadamente as regras da base comercial: limitar permissões de leitura de orçamentos e campos editáveis em perfis. Não alterar regras da base original nesta etapa.
7. Homologar dois usuários e clientes fictícios em sessões simultâneas, e registrar evidências. Um único destinatário real de testes não comprova operação multicliente em produção.

## Critério de liberação
Piloto somente com dados fictícios, número de testes e equipe autorizada. Sem conectar o número oficial, sem promover a branch main e sem afirmar conformidade LGPD/ISO antes de revisão formal. A ativação em produção requer aprovação separada.

## Observação de infraestrutura
O console IAM sinalizou quatro contas de serviço com papéis privilegiados em âmbito de projeto. A redução dessas permissões requer avaliação separada de dependências para não interromper sistemas existentes. Backups programados da base de testes estão desativados; avaliar recuperação antes de dados reais.
