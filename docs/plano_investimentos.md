# Plano — Carteira de investimentos (`/investments`)

> **Criado em:** 2026-12-09 · **Status:** plano fechado com o dono, implementação começando pelo front (mock).
> **Objetivo:** cadastrar os investimentos uma vez (ativo, instituição, aportes e resgates) e ver o patrimônio
> crescer sozinho, com uma rotina diária que atualiza cotações e índices. Visão geral = gráfico de evolução
> com filtro por instituição.

## Decisões do dono (2026-12-09)

| Tema | Decisão |
| --- | --- |
| Atualização | Alimentar tudo no cadastro inicial; depois **automático**, por uma rotina à **meia-noite** (não precisa ser tempo real). |
| Tipos da v1 | **Renda fixa** (CDB, LCI, LCA, Tesouro Direto) e **renda variável da B3** (ações, FIIs, ETFs, BDRs). |
| Moeda | **Só real na v1.** Dólar (conta em dólar, exterior, cripto) fica para depois; a coluna `currency` já nasce com `BRL`. |
| Cadastro de ativo com cotação | **Quantidade + preço médio** (ex.: 100 cotas de HGLG11 a R$ 160). |
| Movimentos | **Aportes e resgates/vendas** por ativo, com histórico; quantidade, preço médio e valor aportado são recalculados. |
| Instituição | **Bancos do usuário** (`user_banks`, Configurações) **+ cadastrar nova** na hora (corretoras). |
| Tesouro Direto | **Preço oficial do Tesouro** publicado todo dia (o valor de venda hoje, igual ao extrato). |
| IR | **Bruto, com líquido estimado** pela tabela regressiva (LCI/LCA isentas; IOF fora). |
| Visão geral | **Gráfico de evolução** (aportado × valor atual) **com filtro por instituição**. |
| Layout | Variação **"A"** do protótipo (esqueleto antigo com as regras da dataviz) **com o histórico de aportes na coluna lateral** (2026-12-09). Variações descartadas na branch `prototype/investments-layout`. |
| Ligação com o Financeiro | **Separado por enquanto.** Aporte da carteira não cria lançamento; ligar no futuro (intenção do dono). |
| Acesso | **Só admin** por enquanto (como as outras implementações em andamento). |
| Vencimento | A rotina da meia-noite lança sozinha o **resgate no vencimento** com o valor **líquido estimado** (bruto − IR; LCI/LCA isentas), editável depois. O ativo vira **Encerrado**: sai do patrimônio aplicado, mas fica com aportes, resgate e resultado na aba **Encerrados** (2026-12-09). Vender tudo de um ativo da B3 também encerra. |
| Caixa | Dinheiro que voltou e ainda não foi reaplicado. Guardado **por instituição**, mostrado como **um cartão só** ("Caixa"); clicar abre o saldo banco a banco. Resgates (manuais ou no vencimento) entram no caixa da instituição do ativo. Movimentos próprios: **depositar**, **retirar** e **ajustar saldo**. Entra no **patrimônio** e no gráfico; sem rendimento por enquanto (2026-12-09). |
| Resgatar tudo | Botão **"Tudo"** no resgate: toda a quantidade (B3/Tesouro) ou o líquido estimado (CDB/LCI/LCA); o ativo **encerra** como no vencimento (2026-12-09). |
| Origem do aporte | O aporte pergunta **"De onde vem o dinheiro?"**: do **caixa** da instituição (baixa o caixa; não pode passar do saldo) ou **dinheiro novo**. Vem marcado "caixa" quando há saldo (2026-12-09). |
| Cartões do histórico | **Aportes** (total aportado no filtro) e **Caixa** (saldo atual, clicável), no lugar de aportado/resgatado/líquido (2026-12-09). |

## Fontes de dados (todas gratuitas)

| Dado | Fonte | Chave | Observação |
| --- | --- | --- | --- |
| CDI diário | Banco Central, SGS série 12 (`api.bcb.gov.br/dados/serie/bcdata.sgs.12/dados`) | não | Janela máxima de 10 anos por consulta. |
| IPCA mensal | Banco Central, SGS série 433 | não | Pro rata nos dias úteis do mês corrente. |
| Preço do Tesouro | Tesouro Transparente (CSV diário de preços e taxas do Tesouro Direto) | não | Confirmar o endereço atual na implementação. |
| Cotação B3 | brapi.dev `GET /api/v2/stocks/quote?symbols=` (cliente `app/services/brapi_client.py`) | **sim** (`BRAPI_TOKEN`, header `Authorization: Bearer`) | Plano gratuito (conferido em 2026-12-09 no `llms.txt`): **1.000 consultas/mês**, **1 ticker por consulta** (`BRAPI_MAX_SYMBOLS`), dados a cada 30 min. Uma consulta por ticker por dia ⇒ até ~30 tickers no gratuito. 401/403 param a rotina; 404 = sem cotação; 429 espera `Retry-After` (até 60 s) e tenta uma vez. |

O token da brapi (`BRAPI_TOKEN`) vai no **EnvVault**, criado pelo Raul; nunca em código, `.env` versionado ou log.

## Como cada tipo é avaliado

- **CDB / LCI / LCA:** cada aporte rende desde a data dele até hoje.
  - `% do CDI`: produto de `(1 + CDI_dia × percentual)` nos dias úteis.
  - `IPCA + taxa`: IPCA mensal (pro rata no mês corrente) composto com a taxa real anual em base 252.
  - `Prefixado`: `(1 + taxa)^(dias_úteis/252)`.
  - Resgate reduz a posição proporcionalmente ao valor da data do resgate.
- **Tesouro Direto:** quantidade de títulos × preço unitário de venda (PU) do dia publicado pelo Tesouro.
- **B3:** quantidade × cotação de fechamento da brapi.
- **IR estimado (renda fixa):** por aporte, 22,5% até 180 dias, 20% até 360, 17,5% até 720, 15% acima, sobre o
  rendimento. LCI e LCA isentas. Tesouro segue a mesma tabela.

## Rotina da meia-noite

- Roda às 00:00 de `America/Sao_Paulo`, reusando o padrão do job de limites (`limit_alert_job` + `advisory_lock`,
  só uma réplica por vez). Avalia o **dia anterior** (último fechamento).
- Busca uma vez por dia: CDI e IPCA novos, CSV do Tesouro, e uma cotação por ticker distinto da carteira
  (não por usuário). Grava em tabelas de mercado e depois uma **foto diária** por ativo (valor bruto e aportado).
- Fonte fora do ar: guarda o último valor e marca a data da cotação; a tela mostra "cotação de dd/mm".
  Nada de valor inventado. A falha é logada (sem token na mensagem).
- O gráfico começa no dia do cadastro do ativo (o primeiro ponto é o valor no cadastro). Reconstruir o passado
  a partir dos índices fica como melhoria (a brapi gratuita só tem 3 meses de histórico).

## Modelo de dados (proposta)

| Tabela | Conteúdo |
| --- | --- |
| `investment_assets` | `user_id`, `user_bank_id` (instituição), `kind` (`cdb`, `lci`, `lca`, `tesouro`, `stock`, `fii`, `etf`, `bdr`), `name`, `ticker` ou título do Tesouro, `indexer` (`cdi`, `ipca`, `prefixed`), `rate`, `maturity_date`, `currency` (`BRL`). |
| `investment_movements` | `asset_id`, `kind` (`contribution`, `redemption`), `date`, `quantity`, `unit_price`, `amount`. |
| `market_quotes` | `source`, `symbol`, `date`, `price` (B3 e Tesouro). Compartilhada, sem `user_id` (dado público). |
| `index_rates` | `series` (`cdi`, `ipca`), `date`, `value`. Compartilhada. |
| `investment_snapshots` | `asset_id`, `date`, `gross_value`, `invested_value`. |

Tudo filtrado por `user_id` nos repositórios (as tabelas de mercado são públicas e só de leitura para o usuário).
Instituição nova: cria um `user_banks` do usuário (sem código Febraban quando for corretora; validar o modelo).

## Contrato da tela (BFF)

- `GET /investments/overview?institution=&period=` — totais (aportado, bruto, líquido estimado, ganho R$ e %, renda fixa e
  variável), alocação por tipo (`allocation`: grupo, rótulo, valor e % já ordenados),
  série do gráfico (`date`, `invested`, `gross`), lista de ativos com rentabilidade e data da cotação, e as
  instituições do filtro. Uma chamada por tela.
- `POST/PUT/DELETE /investments/assets`, `POST/DELETE /investments/assets/{id}/movements`.
- `GET /investments/movements?institution=&kind=&period=&cursor=&limit=` — histórico de aportes e resgates de todos
  os ativos (mais novo primeiro, página por cursor), com totais (aportado, resgatado, líquido, quantidade) e somas
  por mês de **todo o filtro**, incluindo meses zerados (decisão do dono, 2026-12-09: "tabela de aportes" com
  aportes e resgates juntos).
- `GET /investments/lookup?kind=&q=` — busca de ticker (B3) e lista de títulos do Tesouro para o cadastro.

## Ordem de entrega (front primeiro)

1. Tela com **mock tipado** (gráfico com filtro, lista de ativos, cadastro e movimentos) → **Raul valida layout e dados**.
2. Backend do contrato aprovado: models + migration, repositórios, serviços (avaliação com TDD), rotas.
3. Clientes das fontes (BCB, Tesouro, brapi) e rotina da meia-noite.
4. Trocar o mock pela API; docs vivas (`lineage_data`, `arvore_arquivos`, `regras_negocio`, `components`, `comandos`).

## Caixa e encerramento: como os números se comportam

- **Patrimônio** = valor bruto das posições ativas + caixa.
- **Aportado (linha do gráfico)** = dinheiro novo que entrou na carteira: aportes com origem "dinheiro novo" +
  depósitos no caixa − retiradas do caixa. Um aporte feito com dinheiro do caixa não muda essa linha (o dinheiro só
  trocou de lugar dentro da carteira); um vencimento também não.
- **Ajuste de saldo**: informa o saldo correto do caixa de uma instituição; o backend grava a diferença como
  movimento "ajuste".
- **Encerrado**: guarda total aportado, total devolvido, ganho realizado (R$ e %), IR estimado retido e dias aplicado.

## Fora da v1
- Dólar (conta, exterior, cripto) e conversão por PTAX.
- Ligar aporte/resgate ao lançamento de investimento do Financeiro.
- Reconstruir o histórico anterior ao cadastro; dividendos/proventos; IOF.
- Liberar para todo usuário.
