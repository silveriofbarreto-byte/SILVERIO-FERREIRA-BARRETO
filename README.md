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
2. Baixe o sistema em ZIP pelo GitHub e descompacte numa pasta (ex.: `C:\ProvedorIA`).
3. Dê **dois cliques em `INICIAR.bat`**. Na primeira vez ele instala os componentes (1–2 min) e abre o navegador em `http://localhost:3000`.
4. A senha inicial do administrador fica no arquivo `data\SENHA-INICIAL-ADMIN.txt`. Entre, troque a senha em *Configurações* e apague o arquivo.

Deixe a janela preta aberta enquanto usa o sistema; fechá-la desliga o sistema. Faça cópia do arquivo `data\provedor.db` (é o seu banco de dados).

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

## Assistente virtual (NOC 24h + atendente de WhatsApp)

Tela **🛰️ Assistente virtual**. Faz o trabalho de várias pessoas:

- **NOC 24h**: lê cada RB MikroTik pela API do RouterOS (CPU, memória, temperatura, uptime,
  interfaces, clientes PPPoE). Detecta reinício, CPU/memória/temperatura alta, interface caída,
  **queda em massa de PPPoE** (descobre a região/OLT afetada) e equipamento fora do ar.
  Abre o incidente, escreve a análise, avisa o dono (Telegram/WhatsApp), prepara (ou envia) o
  aviso aos clientes da região e abre OS urgente se o problema durar mais de N minutos.
- **Atendente de WhatsApp**: identifica o cliente pelo telefone (ou CPF), informa faturas,
  verifica a conexão na RB, reconecta o PPPoE, faz desbloqueio de confiança (3 dias),
  abre chamado técnico e passa para uma pessoa quando necessário.
- **Financeiro**: bloqueio/desbloqueio automático na RB via address-list `bloqueados`.

### Ligando na RB

1. No MikroTik, crie um grupo e um usuário só para o sistema:
   ```
   /user group add name=provedoria policy=read,api,test,write
   /user add name=provedoria group=provedoria password=SENHA-FORTE
   /ip service set api address=IP-DO-SERVIDOR/32 disabled=no
   ```
   Sem `write` o assistente só lê (não reconecta nem bloqueia).
2. Para o bloqueio funcionar, uma regra de firewall que barre a lista:
   ```
   /ip firewall filter add chain=forward src-address-list=bloqueados action=drop comment="provedor-ia"
   ```
   (Ou redirecione para uma página de aviso, se preferir.)
3. No sistema: **Rede → editar equipamento → Modo: MikroTik (API)**, informe IP, usuário,
   senha e porta (8728, ou 8729 com TLS). Clique em **Ler agora** na tela do assistente.
4. Em **Assistente virtual → Configurar**: ligue as ações na RB, o bloqueio na RB,
   Telegram (token do bot + chat) e o gateway de WhatsApp.

### WhatsApp

Precisa de um gateway (Evolution API, Z-API ou similar). Aponte o webhook de mensagens
recebidas para a URL mostrada em *Configurar* (`/api/whatsapp/entrada/<token>`). Para enviar,
informe a URL e o token do gateway. Sem gateway, use **Testar atendimento** para ver como responde.

Sem `ANTHROPIC_API_KEY` o atendente funciona por regras (menu e palavras-chave);
com a chave ele conversa livremente usando a IA. A senha da API das RBs nunca volta para o navegador.

## Versão Google (sem servidor)

A pasta `google-apps-script/` tem o mesmo sistema rodando no Google Apps Script, gravando na planilha
"Sistema do Provedor": painel, RBs (API REST do RouterOS 7, vigia a cada 5 min), incidentes, OS automática,
atendente de WhatsApp, financeiro, estoque, comunicação e copiloto. Para instalar, cole
`ProvedorIA-completo.gs` (gerado por `montar.sh`) em script.new e implante como App da Web — as instruções
estão no começo do arquivo. Testes: `node --test google-apps-script/teste/`.

### Estoque rígido (`Estoque.gs`)

- Cada movimento recebe um protocolo (`MOV-000001`) e um selo SHA-256 encadeado. Editar, apagar ou
  inserir linhas na aba Movimentações é detectado pela verificação de integridade (todo dia às 7h).
- Retirada e devolução exigem o PIN do técnico. ONU e roteador são controlados por serial.
- Instalação exige foto (salva no Drive) e, se ligado, GPS. Estorno exige motivo e avisa o dono.
- Bloqueio do técnico por material parado há muitos dias ou acima do limite em R$; conferência física;
  alerta de consumo fora do normal; pedidos de material; relatório do mês por técnico.
- App do técnico no celular: o mesmo link `/exec` com `?app=tecnico` (entra com nome e PIN).
- Compra na loja: quem foi buscar material (dono, escritório ou técnico) tira foto da nota/orçamento, diz para
  onde vai (OS, cliente, rede, estoque) e por quê. Compra de técnico fica "A conferir" até o escritório aprovar;
  aí o material entra no estoque, fica no nome do técnico e pode virar despesa paga. Com a chave da IA, a foto
  da nota é lida automaticamente.

## Testes

```bash
npm test
```

## Próximos passos sugeridos

- Integração com RADIUS (o bloqueio via API MikroTik já existe).
- SNMP e leitura de potência óptica das ONUs direto na OLT.
- Emissão de boleto/PIX via gateway bancário e conciliação automática.
- Mapa de rede (CTOs, caixas e clientes) e app do técnico.
- Nota fiscal de serviço de comunicação (NFCom).
