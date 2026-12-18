// IA generativa (Claude) integrada ao sistema: assistente com acesso aos dados,
// briefing executivo, redação de mensagens e diagnóstico de chamados.
// Sem credencial da API, tudo cai para respostas locais baseadas no motor preditivo.
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import Anthropic from '@anthropic-ai/sdk';
import { DB_PATH, get, run, audit } from './db.js';
import { painelIA, riscoClientes, previsaoEstoque, saudeRede, projecaoReceita, priorizarOS } from './insights.js';
import { resumoFinanceiro, filtrarContatos } from './services.js';

const MODEL = process.env.CLAUDE_MODEL || 'claude-opus-5-5';
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

let client = null;
function claude() {
  if (!client) client = new Anthropic();
  return client;
}
export function iaConfigurada() {
  return Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
}

export async function chamarClaude(params) {
  return claude().beta.messages.create({
    model: MODEL,
    max_tokens: 16000,
    betas: [FALLBACK_BETA],
    fallbacks: 'default', // se o modelo recusar por política, a API reprocessa em outro modelo automaticamente
    ...params,
  });
}

export function textoDe(resp) {
  return resp.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
}

export function erroAmigavel(e) {
  if (e instanceof Anthropic.AuthenticationError) return 'Credencial da API do Claude inválida. Verifique ANTHROPIC_API_KEY.';
  if (e instanceof Anthropic.RateLimitError) return 'Limite de uso da API atingido. Tente novamente em instantes.';
  if (e instanceof Anthropic.APIConnectionError) return 'Sem conexão com a API do Claude.';
  if (e instanceof Anthropic.APIError) return `Erro da API do Claude (${e.status}).`;
  return e?.message || 'Erro desconhecido';
}

// ---------------- Ferramentas que o assistente pode usar ----------------
const ESQUEMA = `Tabelas (SQLite):
planos(id,nome,download_mbps,upload_mbps,valor,tecnologia,ativo)
clientes(id,nome,cpf_cnpj,telefone,whatsapp,email,endereco,bairro,cidade,plano_id,dia_vencimento,status[ativo|bloqueado|suspenso|cancelado|prospecto],login_pppoe,equipamento_id,aceita_comunicacao,data_instalacao,criado_em)
equipamentos(id,nome,tipo[olt|roteador|switch|radio|servidor|concentrador],fabricante,modelo,ip,porta,local,status[online|degradado|offline],ultima_latencia_ms,ultima_verificacao)
metricas(equipamento_id,latencia_ms,perda_pct,online,coletado_em)
alertas(id,origem,severidade,titulo,detalhe,resolvido,criado_em)
produtos(id,nome,categoria,unidade,estoque_atual,estoque_minimo,custo_medio)
movimentacoes(id,produto_id,tipo[entrada|saida|ajuste|comodato|devolucao],quantidade,custo_unitario,serial,cliente_id,ordem_id,responsavel,fornecedor,criado_em)
faturas(id,cliente_id,competencia[AAAA-MM],valor,vencimento,status[aberta|paga|cancelada],pago_em,valor_pago,forma_pagamento)
despesas(id,descricao,categoria,valor,vencimento,pago,pago_em)
ordens_servico(id,cliente_id,tipo[instalacao|reparo|retirada|mudanca_endereco|upgrade|visita],prioridade,status[aberta|agendada|em_andamento|concluida|cancelada],descricao,tecnico,agendada_para,concluida_em,solucao,criado_em)
campanhas(id,titulo,canal,filtro,mensagem,total_destinatarios,status,enviada_em)
Datas em texto ISO (use date('now'), datetime('now','localtime')).`;

const FERRAMENTAS = [
  {
    name: 'consultar_banco',
    description: `Executa uma consulta SQL SOMENTE LEITURA (SELECT/WITH) no banco do provedor e devolve até 200 linhas em JSON. Use para qualquer pergunta sobre clientes, faturas, estoque, rede, OS etc.\n${ESQUEMA}`,
    input_schema: { type: 'object', properties: { sql: { type: 'string', description: 'Uma única instrução SELECT ou WITH' } }, required: ['sql'] },
  },
  {
    name: 'painel_inteligencia',
    description: 'Resumo preditivo completo: clientes com maior risco de cancelamento/inadimplência, estoque que vai acabar, equipamentos com anomalia, projeção de receita e OS priorizadas.',
    input_schema: { type: 'object', properties: {} },
  },
  {
    name: 'risco_clientes',
    description: 'Lista clientes ordenados por risco de cancelamento e de inadimplência (0-100), com os fatores e a ação sugerida.',
    input_schema: { type: 'object', properties: { limite: { type: 'integer', description: 'Quantos clientes retornar (padrão 15)' }, cliente_id: { type: 'integer' } } },
  },
  { name: 'previsao_estoque', description: 'Previsão de ruptura de estoque por produto: consumo médio diário, dias até zerar e compra sugerida.', input_schema: { type: 'object', properties: {} } },
  { name: 'saude_rede', description: 'Status de cada equipamento monitorado, disponibilidade 24h, latência e anomalias detectadas.', input_schema: { type: 'object', properties: {} } },
  { name: 'financeiro', description: 'Resumo financeiro: faturado x recebido x despesas dos últimos 6 meses, valores vencidos, MRR, ticket médio e projeção de receita.', input_schema: { type: 'object', properties: {} } },
  { name: 'ordens_priorizadas', description: 'Ordens de serviço abertas ordenadas por prioridade inteligente.', input_schema: { type: 'object', properties: {} } },
  {
    name: 'criar_ordem_servico',
    description: 'Abre uma nova ordem de serviço. Use apenas quando o usuário pedir para abrir/criar um chamado ou OS.',
    input_schema: {
      type: 'object',
      properties: {
        cliente_id: { type: 'integer' },
        tipo: { type: 'string', enum: ['instalacao', 'reparo', 'retirada', 'mudanca_endereco', 'upgrade', 'visita'] },
        prioridade: { type: 'string', enum: ['baixa', 'normal', 'alta', 'urgente'] },
        descricao: { type: 'string' },
        tecnico: { type: 'string' },
      },
      required: ['tipo', 'descricao'],
    },
  },
  {
    name: 'criar_campanha_rascunho',
    description: 'Cria uma campanha de comunicação em RASCUNHO (não envia). O usuário revisa e envia pela tela de Comunicação. Variáveis aceitas na mensagem: {nome}, {nome_completo}, {plano}, {valor_plano}, {valor_em_atraso}, {vencimento}, {bairro}.',
    input_schema: {
      type: 'object',
      properties: {
        titulo: { type: 'string' },
        canal: { type: 'string', enum: ['whatsapp', 'sms', 'email'] },
        mensagem: { type: 'string' },
        filtro: {
          type: 'object',
          properties: {
            status: { type: 'string' }, bairro: { type: 'string' }, cidade: { type: 'string' },
            plano_id: { type: 'integer' }, equipamento_id: { type: 'integer' }, inadimplente: { type: 'boolean' },
          },
        },
      },
      required: ['titulo', 'mensagem'],
    },
  },
];

let roDb = null;
function consultaSomenteLeitura(sql) {
  const s = String(sql || '').trim().replace(/;+\s*$/, '');
  if (!/^(select|with)\b/i.test(s) || s.includes(';')) throw new Error('Apenas uma instrução SELECT/WITH é permitida.');
  if (/api_senha|configuracoes|senha_hash|\bsessoes\b/i.test(s) || /(select|,)\s*(\w+\.)?\*/i.test(s)) throw new Error('Liste as colunas pelo nome (sem *); senhas e configurações não podem ser consultadas.');
  if (!roDb) roDb = new DatabaseSync(DB_PATH, { readOnly: true });
  const linhas = roDb.prepare(s).all().slice(0, 200).map((r) => ({ ...r }));
  return { total_linhas: linhas.length, linhas };
}

async function executarFerramenta(nome, input, usuario) {
  switch (nome) {
    case 'consultar_banco': return consultaSomenteLeitura(input.sql);
    case 'painel_inteligencia': return painelIA();
    case 'risco_clientes': return riscoClientes({ limite: input.limite || 15, cliente_id: input.cliente_id });
    case 'previsao_estoque': return previsaoEstoque();
    case 'saude_rede': return saudeRede();
    case 'financeiro': return { ...resumoFinanceiro(), projecao: projecaoReceita() };
    case 'ordens_priorizadas': return priorizarOS().slice(0, 20);
    case 'criar_ordem_servico': {
      if (input.cliente_id && !get('SELECT id FROM clientes WHERE id=?', input.cliente_id)) throw new Error('Cliente não encontrado');
      const id = Number(run(
        'INSERT INTO ordens_servico (cliente_id, tipo, prioridade, descricao, tecnico) VALUES (?,?,?,?,?)',
        input.cliente_id ?? null, input.tipo, input.prioridade || 'normal', input.descricao, input.tecnico ?? null,
      ).lastInsertRowid);
      audit(`${usuario?.nome} (via IA)`, 'criar_os', 'ordens_servico', id, input.descricao);
      return { ok: true, ordem_id: id };
    }
    case 'criar_campanha_rascunho': {
      const filtro = input.filtro || {};
      const total = filtrarContatos({ ...filtro, inadimplente: filtro.inadimplente ? '1' : undefined }).length;
      const id = Number(run(
        'INSERT INTO campanhas (titulo, canal, filtro, mensagem, total_destinatarios) VALUES (?,?,?,?,?)',
        input.titulo, input.canal || 'whatsapp', JSON.stringify({ ...filtro, inadimplente: filtro.inadimplente ? '1' : undefined }), input.mensagem, total,
      ).lastInsertRowid);
      audit(`${usuario?.nome} (via IA)`, 'criar_campanha', 'campanhas', id, input.titulo);
      return { ok: true, campanha_id: id, destinatarios_estimados: total, status: 'rascunho' };
    }
    default: throw new Error(`Ferramenta desconhecida: ${nome}`);
  }
}

const SISTEMA = `Você é o "Copiloto", a inteligência artificial do sistema de gestão de um provedor de internet (ISP) brasileiro.
Você tem acesso em tempo real aos dados do provedor por meio das ferramentas: clientes, planos, faturas, despesas, estoque, movimentações, equipamentos de rede, métricas, alertas e ordens de serviço.

Como trabalhar:
- Responda sempre em português do Brasil, de forma objetiva e prática, como um gerente de operações experiente.
- Baseie números e afirmações nos dados das ferramentas; nunca invente valores. Se faltar dado, diga o que falta.
- Quando fizer sentido, termine com recomendações acionáveis (quem contatar, o que comprar, qual equipamento verificar).
- Valores em reais no formato R$ 1.234,56. Use tabelas markdown curtas quando listar vários itens.
- Ações que alteram dados: você só pode abrir ordens de serviço e criar campanhas em rascunho, e somente quando o usuário pedir. Nunca envie mensagens a clientes; o envio é feito por um humano na tela de Comunicação.
- Respeite a LGPD: não exponha CPF/CNPJ completo sem necessidade.`;

// Conversas mantidas no servidor: o histórico vai de volta à API exatamente como veio.
const conversas = new Map();
const TTL_MS = 2 * 3600_000;

export async function chat({ conversa_id, mensagem }, usuario) {
  if (!mensagem || !String(mensagem).trim()) throw new Error('Mensagem vazia');
  for (const [k, v] of conversas) if (Date.now() - v.atualizada > TTL_MS) conversas.delete(k);
  let conv = conversa_id && conversas.get(conversa_id);
  if (!conv || conv.usuario_id !== usuario.id) {
    conversa_id = crypto.randomUUID();
    conv = { usuario_id: usuario.id, mensagens: [], atualizada: Date.now() };
    conversas.set(conversa_id, conv);
  }

  if (!iaConfigurada()) {
    return { conversa_id, resposta: respostaLocal(String(mensagem)), ferramentas: [], modo: 'local' };
  }

  const msgs = conv.mensagens;
  const tamanhoAntes = msgs.length;
  msgs.push({ role: 'user', content: String(mensagem) });
  const usadas = [];
  try {
    for (let passo = 0; passo < 12; passo++) {
      const resp = await chamarClaude({
        system: SISTEMA,
        tools: FERRAMENTAS,
        output_config: { effort: 'medium' },
        messages: msgs,
      });
      msgs.push({ role: 'assistant', content: resp.content });

      if (resp.stop_reason === 'refusal') {
        return { conversa_id, resposta: 'Não posso ajudar com esse pedido.', ferramentas: usadas, modo: 'claude' };
      }
      if (resp.stop_reason === 'pause_turn') continue;
      if (resp.stop_reason !== 'tool_use') {
        conv.atualizada = Date.now();
        return { conversa_id, resposta: textoDe(resp) || '(sem resposta)', ferramentas: usadas, modo: 'claude' };
      }

      const resultados = [];
      for (const b of resp.content) {
        if (b.type !== 'tool_use') continue;
        usadas.push(b.name);
        try {
          const out = await executarFerramenta(b.name, b.input || {}, usuario);
          resultados.push({ type: 'tool_result', tool_use_id: b.id, content: JSON.stringify(out).slice(0, 60_000) });
        } catch (e) {
          resultados.push({ type: 'tool_result', tool_use_id: b.id, content: `Erro: ${e.message}`, is_error: true });
        }
      }
      msgs.push({ role: 'user', content: resultados });
    }
    return { conversa_id, resposta: 'A análise ficou longa demais; tente uma pergunta mais específica.', ferramentas: usadas, modo: 'claude' };
  } catch (e) {
    msgs.length = tamanhoAntes; // descarta o turno com erro para não corromper o histórico
    return { conversa_id, resposta: `⚠️ ${erroAmigavel(e)}\n\n${respostaLocal(String(mensagem))}`, ferramentas: usadas, modo: 'local' };
  }
}

// ---------------- Respostas locais (sem API) ----------------
const brl = (v) => `R$ ${Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function respostaLocal(pergunta) {
  const q = pergunta.toLowerCase();
  const partes = [];
  if (/estoque|material|compra|onu|cabo/.test(q)) {
    const e = previsaoEstoque().filter((x) => x.situacao !== 'ok');
    partes.push('**Estoque com atenção:**\n' + (e.length ? e.map((x) => `- ${x.nome}: ${x.estoque_atual} ${x.unidade}, ${x.dias_ate_zerar ?? '—'} dias até zerar → comprar ${x.compra_sugerida}`).join('\n') : '- Tudo em ordem.'));
  }
  if (/rede|equipamento|olt|offline|lat[eê]ncia|queda/.test(q)) {
    const r = saudeRede().filter((x) => x.risco !== 'ok');
    partes.push('**Rede:**\n' + (r.length ? r.map((x) => `- ${x.nome} (${x.status}): ${x.anomalias.join('; ') || 'offline'} — ${x.clientes_afetados} clientes`).join('\n') : '- Todos os equipamentos normais.'));
  }
  if (/risco|cancel|churn|inadimpl|devedor|atras/.test(q)) {
    const r = riscoClientes({ limite: 8 });
    partes.push('**Clientes com maior risco:**\n' + r.map((x) => `- ${x.nome}: cancelamento ${x.risco_cancelamento}%, inadimplência ${x.risco_inadimplencia}% → ${x.acao_sugerida}`).join('\n'));
  }
  if (/financ|receita|fatur|caixa|dinheiro|mrr/.test(q)) {
    const f = resumoFinanceiro();
    partes.push(`**Financeiro:** MRR ${brl(f.mrr)} · ${f.clientes_pagantes} clientes · ticket médio ${brl(f.ticket_medio)} · vencido ${brl(f.vencido.total)} (${f.vencido.qtd} faturas).`);
  }
  if (!partes.length) {
    const p = painelIA();
    partes.push(`**Resumo de hoje:**\n- ${p.clientes_alto_risco_cancelamento} clientes com alto risco de cancelamento (${brl(p.receita_em_risco)}/mês em risco)\n- ${p.clientes_alto_risco_inadimplencia} clientes com alto risco de inadimplência\n- ${p.estoque_critico.length} itens de estoque em atenção\n- ${p.rede_com_problema.length} equipamentos com problema/anomalia\n- ${p.os_priorizadas.length} OS abertas priorizadas`);
  }
  if (!iaConfigurada()) partes.push('*Modo local (motor preditivo). Configure `ANTHROPIC_API_KEY` para conversar livremente com o Copiloto.*');
  return partes.join('\n\n');
}

// ---------------- Briefing executivo diário ----------------
let cacheBriefing = null;
export async function briefing({ forcar = false } = {}) {
  if (!forcar && cacheBriefing && Date.now() - cacheBriefing.em < 15 * 60_000) return cacheBriefing.dados;
  const p = painelIA();
  const f = resumoFinanceiro();
  let texto, modo = 'local';
  if (iaConfigurada()) {
    try {
      const resp = await chamarClaude({
        system: SISTEMA,
        output_config: { effort: 'low' },
        messages: [{
          role: 'user',
          content: `Escreva o briefing executivo de hoje para o dono do provedor (máx. 220 palavras): 1) situação geral em 1 frase, 2) os 3-5 pontos mais urgentes com números, 3) ações recomendadas para hoje em lista numerada. Dados:\n${JSON.stringify({ painel: p, financeiro: f })}`,
        }],
      });
      if (resp.stop_reason !== 'refusal') { texto = textoDe(resp); modo = 'claude'; }
    } catch (e) { console.error('[briefing]', erroAmigavel(e)); }
  }
  if (!texto) texto = respostaLocal('resumo');
  const dados = { texto, modo, gerado_em: new Date().toISOString() };
  cacheBriefing = { em: Date.now(), dados };
  return dados;
}

// ---------------- Redação de mensagens para clientes ----------------
const MODELOS = {
  cobranca: 'Olá {nome}! Tudo bem? Identificamos uma fatura em aberto no valor de {valor_em_atraso}. Para evitar a suspensão do serviço, você pode pagar via PIX ou boleto. Se já pagou, desconsidere. Qualquer dúvida, é só responder esta mensagem. 😊',
  manutencao: 'Olá {nome}! Informamos que haverá uma manutenção programada na rede da sua região ({bairro}). Pode haver instabilidade rápida na conexão. Agradecemos a compreensão!',
  queda: 'Olá {nome}! Identificamos uma instabilidade na rede da sua região e nossa equipe técnica já está trabalhando na solução. Avisaremos assim que normalizar. Pedimos desculpas pelo transtorno.',
  upgrade: 'Olá {nome}! Você é um cliente especial e preparamos uma condição exclusiva para aumentar a velocidade do seu plano {plano}. Responda "QUERO" para saber mais!',
  geral: 'Olá {nome}! Temos uma novidade para você. Responda esta mensagem para saber mais.',
};

export async function gerarMensagem({ objetivo, publico, canal = 'whatsapp', tom = 'cordial' }) {
  if (!objetivo) throw new Error('Informe o objetivo da mensagem');
  if (iaConfigurada()) {
    try {
      const resp = await chamarClaude({
        output_config: { effort: 'low' },
        messages: [{
          role: 'user',
          content: `Escreva UMA mensagem de ${canal} de um provedor de internet para seus clientes.
Objetivo: ${objetivo}
Público: ${publico || 'clientes em geral'}
Tom: ${tom}
Regras: português do Brasil, até ${canal === 'sms' ? 160 : 600} caracteres, comece com "Olá {nome}!", use as variáveis {nome}, {plano}, {valor_plano}, {valor_em_atraso}, {vencimento}, {bairro} apenas se fizerem sentido, sem links inventados, no máximo 1 emoji. Responda somente com o texto da mensagem.`,
        }],
      });
      if (resp.stop_reason !== 'refusal') return { mensagem: textoDe(resp), modo: 'claude' };
    } catch (e) { console.error('[mensagem]', erroAmigavel(e)); }
  }
  const o = objetivo.toLowerCase();
  const chave = /cobr|atras|pag|d[ée]bito/.test(o) ? 'cobranca' : /manuten/.test(o) ? 'manutencao' : /queda|instab|fora do ar|offline/.test(o) ? 'queda' : /upgrade|velocidade|oferta|promo/.test(o) ? 'upgrade' : 'geral';
  return { mensagem: MODELOS[chave], modo: 'local' };
}

// ---------------- Diagnóstico assistido de OS ----------------
export async function diagnosticoOS(id) {
  const os = get(`SELECT o.*, c.nome cliente, c.bairro, c.equipamento_id, p.nome plano FROM ordens_servico o
                  LEFT JOIN clientes c ON c.id=o.cliente_id LEFT JOIN planos p ON p.id=c.plano_id WHERE o.id=?`, Number(id));
  if (!os) throw new Error('OS não encontrada');
  const rede = os.equipamento_id ? saudeRede().find((r) => r.id === os.equipamento_id) : null;
  const historico = os.cliente_id ? consultaSomenteLeitura(`SELECT tipo, descricao, solucao, criado_em FROM ordens_servico WHERE cliente_id=${Number(os.cliente_id)} AND id != ${Number(os.id)} ORDER BY id DESC LIMIT 5`).linhas : [];
  const contexto = { os, equipamento_da_regiao: rede, historico_do_cliente: historico };
  if (iaConfigurada()) {
    try {
      const resp = await chamarClaude({
        system: SISTEMA,
        output_config: { effort: 'medium' },
        messages: [{ role: 'user', content: `Faça um diagnóstico técnico para esta ordem de serviço: causas prováveis (ordenadas), checklist de testes para o técnico (ONU/potência óptica, PPPoE, Wi-Fi, cabeamento), materiais que levar e tempo estimado. Seja conciso.\n${JSON.stringify(contexto)}` }],
      });
      if (resp.stop_reason !== 'refusal') return { texto: textoDe(resp), modo: 'claude' };
    } catch (e) { console.error('[diagnostico]', erroAmigavel(e)); }
  }
  const linhas = [`**OS #${os.id} — ${os.tipo}** (${os.cliente || 'sem cliente'})`];
  if (rede && rede.risco !== 'ok') linhas.push(`- ⚠️ O equipamento da região (${rede.nome}) está ${rede.status}: ${rede.anomalias.join('; ')}. Verifique a rede antes de deslocar o técnico.`);
  if (historico.length >= 2) linhas.push(`- Cliente com ${historico.length} chamados anteriores: considerar troca preventiva da ONU/roteador.`);
  if (os.tipo === 'reparo') linhas.push('- Checklist: potência óptica (−8 a −27 dBm), LEDs da ONU, autenticação PPPoE, canal/interferência Wi-Fi, conectores e drop.');
  if (os.tipo === 'instalacao') linhas.push('- Levar: ONU/roteador, drop, conectores SC/APC, esticadores, fixadores. Conferir viabilidade da CTO.');
  return { texto: linhas.join('\n'), modo: 'local' };
}
