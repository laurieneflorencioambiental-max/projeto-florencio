# Recebimento de teste no Spark

Esta etapa prepara uma rota independente em homologação. Ela não altera o receptor já implantado, o webhook em uso, o CRM 1.0 ou o fluxo de atendimento. O diagnóstico exige o login de gestor atual e não consulta automaticamente.

## O que é confirmado

| Evidência | O que prova |
| --- | --- |
| Teste automatizado com assinatura simulada e Firestore em memória | O código aceita o evento permitido, grava uma única vez e consegue consultar o comprovante. Não prova tráfego da Meta. |
| Verificação da URL da Meta | A Meta consegue alcançar a rota e recebe seu desafio de volta. Não é recebimento de mensagem. |
| Evento real do número de teste e comprovante com horário no CRM | O evento assinado do sandbox foi gravado na base Spark. Não é teste de envio nem de atendimento. |

O comprovante fica em `whatsapp-spark-recebimento/run-<identificador>`, na base `crm-grupo-florencio-whatsapp/(default)`. Contém só a classificação do teste e o horário. Não guarda telefone, ID da mensagem, texto, mídia nem históricos. Retransmissões não criam outro documento.

## Ativação temporária (autorização separada)

1. Confirme no painel da Meta que o ativo é exclusivamente de testes, quais eventos estão disponíveis no modo atual e se uma rota de teste separada é possível. Não troque o callback em uso sem aprovação específica; se não houver rota independente, mantenha o receptor desligado.
2. Na Vercel, use Preview da ramificação `feat/whatsapp-embedded-signup`, nunca produção. Configure pelo painel oficial apenas a janela temporária e o remetente previamente autorizado: `WHATSAPP_SPARK_INGRESS_ENABLED`, `WHATSAPP_SPARK_INGRESS_UNTIL` (UTC, até 30 minutos de janela), `WHATSAPP_SPARK_INGRESS_RUN` (12 caracteres hexadecimais minúsculos), `WHATSAPP_SPARK_INGRESS_SENDER`, `WHATSAPP_SPARK_INGRESS_APP_SECRET` e `WHATSAPP_SPARK_INGRESS_VERIFY_TOKEN`. Não coloque credenciais no repositório ou em mensagens. Não reduza a proteção geral do preview apenas para expor o callback.
3. Use a conta sem chave `crm-spark-test-ingress` somente para este teste. Restrinja a federação da Vercel ao identificador assinado do deploy, ao projeto, ao time e a Preview. Conceda exclusivamente `datastore.entities.create` e `datastore.entities.get` na base Spark `(default)`, com expiração. O aplicativo não precisa de listar, alterar ou excluir.
4. A rota de callback é `/api/whatsapp/spark-webhook`. Verifique o desafio e só então combine com o remetente de teste o texto exato e o envio ao número de sandbox. No CRM, abra **Gestão do atendimento → Diagnóstico → Recebimento de teste na base Spark**; compare o horário exibido com o envio de teste.
5. Ao terminar, remova a configuração temporária, revogue as permissões, desative a federação e apague somente o comprovante do teste como administrador. Preserve as configurações do receptor anterior, a produção e o faturamento.

## Prova sintética na base real (sem Meta)

Em **Gestão do atendimento → Diagnóstico → Recebimento de teste na base Spark**, o botão **Testar comprovante simulado** usa o mesmo adaptador do receptor, mas grava na coleção isolada `whatsapp-spark-recebimento-simulado`. O usuário não informa dados; o ID fixo por deploy impede registros extras. Só execute com autorização temporária de criar e ler, para um único Preview, via a conta de testes sem chave. Não configure segredos da Meta. Após confirmar a leitura, revogue a leitura/criação, desative a federação e exclua com uma conta administradora apenas o documento sintético criado. Não repita se a gravação ficou incerta sem conferir o banco primeiro.
