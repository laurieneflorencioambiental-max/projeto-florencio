# Homologação do CRM WhatsApp – 08/12/2026

## Escopo e isolamento
- Branch de testes: `feat/whatsapp-embedded-signup`.
- CRM comercial em produção preservado: `main`, commit `38c4f4d8aee0c6918cdd67ce1f63a32763c91736`.
- Referência do último deployment READY de produção na Vercel: `dpl_ErBjLM2UwWZqtY4cU8SKUnBqXzXW` (mesmo commit).
- Receptor de WhatsApp de testes: `dpl_4DfhajqEtTZKyXAJV6yPPZPc9kx1`, READY.
- Preview utilizado na validação visual: `dpl_FpB62VXLTSCgxZykzfGpZUsuX6JS`, READY.
- Banco dedicado `crm-whatsapp`. Não foram alterados o banco original, o número oficial, os identificadores de configuração ou a produção. Não foram ativados backups pagos nem políticas de exclusão.

## Evidências
- Teste real do painel gerencial, autenticado em ambiente de testes: módulo ativo → desativado → recarregamento da página confirmou desativado → reativado.
- Após reativar, estavam presentes os dois vínculos fictícios de equipe e os seis atendimentos encerrados registrados antes do teste. Nenhuma conversa ativa. Estado final do módulo: ativo.
- 28/28 testes do receptor executados offline com serviços simulados, incluindo triagem, roteamento, isolamento, desativação e envios manuais. A fixture antiga de triagem foi alinhada ao fluxo atual de confirmação do cliente e às leituras/escritas separadas no banco. Relógio da fixture fixado em horário comercial.
- A versão de testes recebe também a atualização de `src/components/kanban/add-lead-modal.tsx` do CRM 1.0, sem substituir código desenvolvido para WhatsApp.

## Pendências antes de produção
- Validar com um segundo destinatário de teste aprovado na Meta. A simultaneidade entre contatos distintos foi validada apenas por simulação; os testes reais anteriores utilizaram um destinatário autorizado.
- Obter aprovação específica para conectar o número oficial em coexistência e para qualquer alteração na produção. Os bloqueios de ambiente de teste não devem ser removidos sem revisão.
- Definir retenção operacional dos históricos sem apagar registros existentes nem habilitar serviços pagos sem autorização.
- Confirmar a estratégia de liberação, mantendo possibilidade de rollback para a referência do CRM 1.0 acima. Desativar o módulo não exige rollback nem desconecta o WhatsApp Business; eventos recebidos durante a pausa não são importados automaticamente ao reativar.
