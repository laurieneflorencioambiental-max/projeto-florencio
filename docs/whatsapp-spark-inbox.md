# Caixa de entrada Spark — homologação

Acesse **Gestão do atendimento → Diagnóstico → Caixa de entrada Spark** com o login de gestor do CRM. Esta é uma leitura separada da caixa atual: sem envio, transferência, automação, mídias ou migração; o webhook e o CRM 1.0 ficam como estão. Não há atualização automática. Carregar o catálogo ou abrir uma conversa requer apenas uma leitura de documento por ação.

## Dados descartáveis

Na base Spark `crm-grupo-florencio-whatsapp/(default)`, a coleção dedicada `whatsapp-spark-inbox-homologacao` contém exclusivamente os seguintes documentos fictícios durante a validação. Crie-os como proprietário apenas se não existirem; nunca sobrescreva outros dados.

| Documento | Campo `scenario` (string) |
| --- | --- |
| `catalog-v1` | `catalog-v1` |
| `sim-comercial` | `commercial-v1` |
| `sim-agendamento` | `schedule-v1` |

O painel só renderiza textos de exemplo vinculados a esses marcadores, nunca texto arbitrário do banco. Cada seleção lê exclusivamente o documento correspondente.

## Acesso temporário, sem chave

- Projeto Google Cloud: `crm-grupo-florencio-whatsapp`; pool `vercel-spark-inbox`; provedor `preview`; conta `crm-spark-inbox-reader`, sem chaves. Não use a conta do CRM antigo.
- Configure o emissor realmente usado pela Vercel e aceite apenas o audience do time. Mapeie `google.subject=assertion.sub`. Use uma condição de provedor que exija `owner_id` e `project_id` do CRM, `environment == 'preview'` e o **`deployment_id` exato** do deploy escolhido. Não prossiga se o token não oferecer esse último atributo.
- Conceda `roles/iam.workloadIdentityUser` à identidade federada exata somente sobre a conta nova. Conceda a essa conta um papel personalizado com apenas `datastore.entities.get`, condicionado a `resource.name == "projects/crm-grupo-florencio-whatsapp/databases/(default)"` e a uma expiração curta. Não dê acesso direto ao navegador nem mude as regras do Firestore.
- Valide com a conta de gestor: catálogo com dois itens, Comercial sem o texto de Agendamento, Agendamento sem o texto de Comercial, e nenhuma ação de envio ou transferência. Ao terminar, desabilite o provedor, remova os vínculos temporários e apague somente os três documentos fictícios criados para o teste. A expiração dos tokens não substitui a revogação.

Referências: [OIDC da Vercel](https://vercel.com/docs/oidc/reference), [Vercel e Google Cloud](https://vercel.com/docs/oidc/gcp) e [IAM do Firestore](https://docs.cloud.google.com/firestore/native/docs/security/iam).
