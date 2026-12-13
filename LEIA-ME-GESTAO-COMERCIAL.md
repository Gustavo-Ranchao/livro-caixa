# Ranchão Bebidas • Gestão comercial

Esta atualização é para validação em `desenvolvimento-gestao-comercial`. A base conferida foi a versão 1.2.78 da `main` (`8bb6fce`) mais as alterações de rentabilidade até `5e9576a`. As mudanças de banco estão em `2b49638` e as do aplicativo em `cf0ee21`. A versão de publicação não foi incrementada.

## Atualizar o projeto

Escolha uma das duas formas de obter o código. A etapa do banco é necessária em ambos os casos.

* **Pelo Git**, use a ramificação `desenvolvimento-gestao-comercial`. Ela já contém o código sincronizado. Pule a preparação do ZIP.
* **Pelo ZIP**, use uma cópia separada do projeto existente a partir de `8bb6fce` ou `5e9576a`. O pacote é incremental. Mantenha as bibliotecas, os demais arquivos e a configuração que já estão no projeto.

### Preparar o ZIP sem distribuir chaves

1. Extraia o ZIP em uma pasta vazia **fora** da pasta do projeto. Não copie os arquivos brutos sobre o projeto. Os dois `renderer.js` do pacote têm a configuração de conexão removida.
2. Com Node.js 22 ou posterior, abra o terminal na pasta extraída e execute o comando abaixo, substituindo o caminho pelo da cópia atual do repositório.

   ```sh
   node preparar.cjs "C:/Projetos/livro-caixa"
   ```

3. O preparador verifica os arquivos e cria uma pasta nova `pronto` ao lado de `preparar.cjs`. Ele reutiliza as duas linhas públicas de conexão de cada `renderer.js` do projeto local. Recusa credenciais privadas ou configurações divergentes. Não imprime chaves, não altera a origem, não acessa a rede e não executa SQL.
4. Depois de testar a migração em uma base de validação, copie **o conteúdo de `pronto`** para a raiz da cópia de desenvolvimento. Mescle as pastas, inclusive `assets/modulos` e `ranchao-bebidas-desktop`. Mantenha os arquivos existentes que não constam do pacote. Se houver alterações locais nesses arquivos, faça a conciliação pelo Git antes de substituir.
5. Se precisar repetir a preparação, extraia em outra pasta vazia. Não redistribua a pasta preparada com a sua configuração.

## Banco de dados

O banco de produção foi consultado apenas para conferência. O SQL ainda precisa ser aplicado no ambiente escolhido. O aplicativo usa o projeto definido no `renderer.js`. Antes de validar com gravações, confirme que **as duas cópias** desse arquivo apontam para um ambiente de testes com chave pública e que a política de segurança de conteúdo dos dois `index.html` permite o endereço correspondente. Nunca coloque chaves privadas no aplicativo.

1. Faça um backup consistente do banco e teste a recuperação em uma cópia isolada. Confira a existência das tabelas `clientes_vendas`, `produtos_estoque`, `vendas_produtos`, `vendas_produtos_itens` e `vendas_produtos_sequencias`, com RLS ativa e a política de proprietário `erp_owner_only`. O usuário autorizado do ERP opera nas duas lojas. A política aplicada às novas tabelas segue a mesma regra da tabela de clientes.
2. Feche os editores de venda antigos. Abra o SQL Editor do projeto de validação como administrador. Execute **por inteiro e uma única vez** o arquivo abaixo. A migração é transacional e pode ser reaplicada. Se falhar, desfaça a transação aberta com `ROLLBACK`, corrija a condição indicada e repita. Mantenha a RLS ativa.

   `supabase/migrations/20261213230952_gestao_comercial.sql`

3. Não reaplique as migrações antigas de criação do catálogo. O script de 1.2.52 contém políticas mais permissivas que as usadas atualmente. O novo script interrompe a operação se não reconhecer a regra de proprietário de `clientes_vendas`.
4. Compare as contagens de clientes, notas, itens e orçamentos antes e depois. Verifique se cada loja recebeu as quatro tabelas de origem. Sem recebimentos anteriores na nova estrutura, `pagamentos_vendas` começa vazia. Use estas consultas para conferir o resultado.

   ```sql
   select loja, status, count(*) from public.vendas_produtos group by loja, status;
   select loja, count(*) from public.clientes_vendas group by loja;
   select loja, chave, nome from public.tabelas_vendas order by loja, chave;
   select count(*) from public.vendas_produtos_itens;
   select count(*) from public.orcamentos;
   select loja, count(*) from public.pagamentos_vendas group by loja;
   ```

5. Valide o fluxo completo antes de qualquer implantação. Atualize web e desktop em conjunto para evitar gravações por versões antigas. Em caso de falha após a migração, interrompa as gravações e preserve a base atual. Recupere a cópia validada em ambiente separado e reconcilie os registros novos antes de trocar de base. Não apague colunas ou tabelas para retornar à versão antiga.

## Operação e critérios de cálculo

* Loja 01 corresponde a Curvelo e loja 02 a Inimutaba. Os cadastros e tabelas comerciais ficam separados por loja. A comparação anterior está em **Compras e Estoque → Comparar Preços entre Lojas**. O menu de orçamentos foi retirado e os registros continuam no banco e no backup.
* O cadastro de cliente aceita todos os campos vazios. Para identificar cadastros sem nome, a interface usa o nome fantasia ou parte do identificador. O botão **Novo cliente** em Cadastrar Venda mantém os itens em andamento.
* Padrão, Atacado, Revenda e Especial conservam os valores do catálogo. Alterar o nome não muda a chave da tabela. Preços específicos vazios usam o preço padrão. A importação de estoque preserva as tabelas extras e atualiza o padrão quando a planilha informa preço.
* A nota guarda o endereço da entrega, os preços e o custo de cada item. Alterar quantidade ou preço na edição mantém o custo histórico. Na duplicação, o custo vem do catálogo atual quando disponível. A cópia recebe nova numeração e não herda parcelas nem vencimento.
* O lucro é o subtotal dos produtos menos desconto e custo. Markup e margem dividem o lucro pelo custo e pelos produtos líquidos, respectivamente. Divisor zero resulta em 0%. A entrega entra no total a pagar, nas compras e no ticket, sem afetar a rentabilidade. Os percentuais agregados são calculados sobre os totais.
* Em **Gerenciar Vendas**, abra a nota para converter, registrar ou corrigir parcelas, editar, duplicar, cancelar, excluir ou imprimir. O vencimento de hoje entra em **A vencer**. Datas comerciais seguem o horário de Minas Gerais.
* Uma venda confirmada com saldo permanece pendente. A quitação, inclusive o total zero, finaliza a venda. A correção de uma parcela pode reabri-la. Pagamentos iguais em data, forma e valor no mesmo dia exigem observações distintas. Para cancelar ou voltar à cotação, confira e corrija os pagamentos primeiro. A exclusão confirmada remove também itens e pagamentos. Para conservar o histórico, prefira cancelar.
* Os cartões e relatórios se referem ao conjunto filtrado inteiro. Só pendentes e finalizadas entram nas compras e vendas confirmadas. Cotações e cancelamentos têm totais próprios. Notas antigas com status `concluida` permanecem como **Concluída (legado)**, fora do recebido e do saldo até conferência. Use **Confirmar venda** e registre apenas os pagamentos comprovados.
* O controle de parcelas é exclusivamente comercial. Não registra lançamentos no Financeiro, no Fluxo de Caixa ou em Pagamentos. Também não baixa estoque.
* O PDF, a planilha e a impressão de uma nota são documentos de cliente. As observações da nota e da entrega são visíveis ao cliente. Os relatórios de Gerenciar Vendas e da ficha do cliente são internos e contêm custos e rentabilidade. A impressão direta usa o diálogo do navegador ou do Electron, com limite de 50 páginas e, no desktop, o limite de tamanho do aplicativo.

## Verificação reproduzível

Na raiz, em uma cópia de testes, use os comandos seguintes. O segundo comando valida as cópias web e desktop. A instalação de PGlite é só para os testes do banco e não altera os manifestos nem a aplicação distribuída.

```sh
npm run check:modules
node --test scripts/testar-comercial.cjs
npm --prefix ranchao-bebidas-desktop run check:modules
npm install --no-save --package-lock=false --ignore-scripts @electric-sql/pglite@0.6.3
node scripts/testar-banco-comercial.mjs
```

O teste do banco cria uma base em memória com dados fictícios, executa as migrações e verifica rollback, RLS, isolamento, registros antigos, paginação, pagamentos, custos e restauração. Ele não lê dados de conexão do projeto.

Na validação da entrega foram usados Chromium e Electron em Linux, com sessão de teste e PostgreSQL/PostgREST locais. Foram conferidos o fluxo comercial completo, os documentos gerados, a chamada de impressão e a abertura das telas existentes com respostas de teste. A validação não utilizou impressora física, instalador Windows nem escrita em produção. A abertura das outras telas não substitui um teste de todas as operações internas de cada módulo.
