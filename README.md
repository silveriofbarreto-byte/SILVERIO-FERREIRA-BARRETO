# ⚡ Provedor IA — sistema de gestão para provedores de internet

Sistema completo de controle para ISP, com inteligência artificial em todos os módulos:
clientes, monitoramento de rede, ordens de serviço, estoque (entrada/saída/comodato),
financeiro, comunicação com clientes e um **Copiloto de IA** que conversa com os dados do provedor.

## Módulos

| Módulo | O que faz |
|---|---|
| **Painel** | KPIs em tempo real (clientes, MRR, inadimplência, rede, OS, estoque), alertas ativos e **briefing diário escrito pela IA**. |
| **🤖 Copiloto IA** | Chat em português com acesso aos dados (consulta SQL somente leitura + análises). Responde perguntas, recomenda ações, **abre OS** e **cria campanhas em rascunho** quando você pede. |
| **🧠 Inteligência** | Motor preditivo local: **risco de cancelamento e de inadimplência** por cliente (com os motivos), **previsão de ruptura de estoque** e compra sugerida, **detecção de anomalias na rede**, **projeção de receita** e **priorização inteligente de OS**. |
| **Clientes** | Cadastro, plano, PPPoE, equipamento onde está conectado, LGPD (opt-in). Ficha 360°: faturas, OS, equipamentos em comodato, risco da IA e atalho para WhatsApp. |
| **Rede / Monitoramento** | Teste automático a cada minuto (TCP na porta de gerência: SSH, Winbox, HTTP…), latência, perda, disponibilidade 24h, gráfico, alertas de queda com nº de clientes afetados e atalho para avisar a região. |
| **Ordens de serviço** | Instalação, reparo, retirada etc. Prioridade calculada pela IA, **diagnóstico assistido por IA** e conclusão com **baixa automática de material no estoque**. |
| **Estoque** | Produtos, entradas (com custo médio ponderado), saídas, comodato com serial, devoluções, ajustes, alertas de mínimo e previsão de compra. |
| **Financeiro** | Geração de mensalidades, baixa de pagamento (desbloqueio automático), bloqueio automático de inadimplentes, despesas e fluxo de caixa. |
| **Comunicação** | Lista de contatos segmentada (status, bairro, plano, equipamento, inadimplentes), exportação CSV, **mensagens escritas pela IA**, variáveis personalizadas e campanhas por WhatsApp/SMS/e-mail. |
| **Alertas** | Rede, estoque e previsões da IA em um só lugar. |
| **Configurações** | Usuários com perfis (admin, financeiro, técnico, operador) e **auditoria** de tudo que é feito. |

## Instalação fácil no Windows (notebook)

1. Instale o **Node.js LTS** em https://nodejs.org (só uma vez).
2. Baixe o sistema em ZIP pelo GitHub e descompacte numa pasta (ex.: `C:\\ProvedorIA`).
3. Dê **dois cliques em `INICIAR.bat`**. Na primeira vez ele instala os componentes (1–2 min) e abre o navegador em `http://localhost:3000`.
4. A senha inicial do administrador fica no arquivo `data\\SENHA-INICIAL-ADMIN.txt`. Entre, troque a senha em *Configurações* e apague o arquivo.

Deixe a janela preta aberta enquanto usa o sistema; fechá-la desliga o sistema. Faça cópia do arquivo `data\\provedor.db` (é o seu banco de dados).

## Como rodar

Requisitos: **Node.js 22.13 ou superior** (usa o SQLite embutido do Node, sem instalar banco de dados).

```bash
npm install
npm start
```

Acesse `http://localhost:3000`. Na primeira execução o sistema cria o banco em `data/provedor.db`,
um usuário administrador e uma **base de demonstração** (120 clientes, 8 equipamentos, estoque,
financeiro e OS). A senha do admin aparece no terminal — troque em *Configurações*.

### Variáveis de ambiente

| Variável | Para quê |
|---|---|
| `ANTHROPIC_API_KEY` | Liga a IA generativa (Claude): Copiloto, briefing, mensagens e diagnóstico. Sem ela, o motor preditivo local continua funcionando. |
| `CLAUDE_MODEL` | Modelo usado (padrão `claude-opus-5-5`). |
| `PORT` | Porta HTTP (padrão 3000). |
| `ADMIN_EMAIL` / `ADMIN_SENHA` | Credenciais do admin criado na primeira execução. |
| `SEM_DEMO=1` | Inicia com banco vazio (produção), sem dados de demonstração. |
| `MONITOR_INTERVALO_SEG` | Intervalo do monitoramento (padrão 60). |
| `WHATSAPP_WEBHOOK_URL` / `WHATSAPP_WEBHOOK_TOKEN` | Envio automático das campanhas via gateway (Z-API, Evolution API, gateway SMS…). O sistema faz `POST {to, message}`. Sem isso, as campanhas geram links `wa.me` para envio manual. |
| `DB_PATH` | Caminho do arquivo do banco. |

## Como a IA funciona

- **Motor preditivo local** (`server/insights.js`): roda no seu servidor, sem custo de API.
  Cada número vem acompanhado dos fatores que o explicam (ex.: “2 faturas vencidas · 3 chamados em 90 dias · rede da região com 96% de disponibilidade”).
- **IA generativa — Claude** (`server/ai.js`): o Copiloto usa *tool use* para consultar o banco
  (somente leitura, conexão separada), chamar o motor preditivo e executar apenas duas ações:
  abrir OS e criar campanha **em rascunho**. Envio de mensagens a clientes é sempre feito por uma pessoa.
  Usa *fallback* automático no servidor da API caso o modelo recuse uma solicitação.

## Monitoramento

Cada equipamento tem o modo **TCP** (real: tenta conectar 3x na porta informada e mede latência/perda)
ou **simulado** (para demonstração). Os equipamentos da base demo vêm em modo simulado — ao cadastrar
os seus, escolha *TCP real* e informe o IP de gerência e uma porta aberta (22, 80, 443, 8291…).
O servidor precisa alcançar esses IPs (rode-o dentro da sua rede ou via VPN).

## Testes

```bash
npm test
```

## Próximos passos sugeridos

- Integração com RADIUS/MikroTik API para bloquear/desbloquear automaticamente no concentrador.
- SNMP e leitura de potência óptica das ONUs direto na OLT.
- Emissão de boleto/PIX via gateway bancário e conciliação automática.
- Mapa de rede (CTOs, caixas e clientes) e app do técnico.
- Nota fiscal de serviço de comunicação (NFCom).
