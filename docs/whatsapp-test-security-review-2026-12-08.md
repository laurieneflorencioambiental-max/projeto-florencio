# Revisão de segurança e privacidade — WhatsApp de testes

Data: 08/12/2026. Escopo: branch feat/whatsapp-embedded-signup, receptor de testes e caixa de entrada. Não constitui certificação de segurança ou conformidade jurídica.

## Controles revisados
- APIs do CRM exigem identidade Firebase; operações mutáveis exigem origem configurada; rotas de atendimento ficam restritas ao preview e à branch de integração.
- O gestor é autorizado por lista dedicada; atendentes isolados têm identidade separada e acesso por setor e responsável.
- Histórico retorna somente registros identificados da conversa selecionada e não atribui registros legados sem identificação.
- Receptor limita ativos e destinatário à configuração de testes, valida assinatura de notificação e autorização do canal de envio; resposta manual valida conversa.
- Testes locais com dados sintéticos e serviços simulados: 16/16 aprovados (coexistência, histórico, envio, concorrência e desativação da rota antiga).
- A rota manual legada foi aposentada no código; a versão atual continua sendo a única rota de envio do CRM. Publicação do receptor deve ser confirmada separadamente.

## Pendências antes de dados reais
1. Confirmar regras em vigor e permissões IAM da base nomeada crm-whatsapp. O arquivo firestore.rules do repositório não prova o estado implantado dessa base. Preservar a base original.
2. Aplicar princípio do menor privilégio às credenciais de servidor e definir revisão/rotação segura das chaves, sem registrar valores em logs.
3. Definir retenção, descarte, tratamento de solicitação do titular, acesso e trilha de auditoria. As validações de texto fictício não são garantia de anonimização; proibir dados reais neste piloto.
4. Evoluir a leitura histórica para consulta restrita à conversa no armazenamento, com índice adequado e paginação; hoje o servidor filtra os resultados antes da resposta.
5. Confirmar que o envio autorizado verifica a situação e o responsável no momento da ação; reavaliar concorrência de mudanças de disponibilidade e de transferência.
6. Revisar separadamente as regras da base comercial: limitar permissões de leitura de orçamentos e campos editáveis em perfis. Não alterar regras da base original nesta etapa.
7. Homologar dois usuários e clientes fictícios em sessões simultâneas, e registrar evidências. Um único destinatário real de testes não comprova operação multicliente em produção.

## Critério de liberação
Piloto somente com dados fictícios, número de testes e equipe autorizada. Sem conectar o número oficial, sem promover a branch main e sem afirmar conformidade LGPD/ISO antes de revisão formal. A ativação em produção requer aprovação separada.
