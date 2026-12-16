// Assistente virtual — papel de operador de NOC 24h.
// Lê a RB a cada ciclo do monitor, detecta problemas, abre incidentes, analisa a causa
// provável (com IA quando configurada), avisa o dono/equipe, prepara ou envia o aviso
// aos clientes afetados e abre ordem de serviço quando o problema persiste.
import { all, get, run } from './db.js';
import { coletarRB, loginsAtivos, equipamentoMikrotik } from './mikrotik.js';
import { criarAlerta, resolverAlertasPorReferencia, enviarCampanha } from './services.js';
import { cfg, cfgLigado, registrarAcao, notificarDono } from './notificar.js';
import { iaConfigurada, chamarClaude, textoDe, erroAmigavel } from './ai.js';

export const LIMITES = { cpu: 90, cpuVolta: 70, mem: 90, memVolta: 85, temp: 70, tempCritica: 80, tempVolta: 65, quedaPct: 0.7, voltaPct: 0.9, minSessoes: 10 };
const TIPOS_QUE_AFETAM_CLIENTES = new Set(['sem_resposta', 'queda_pppoe', 'interface_caiu']);

const parse = (t, padrao) => { try { return t ? JSON.parse(t) : padrao; } catch { return padrao; } };
const min = (a, b = new Date()) => Math.max(0, Math.round((b - new Date(String(a).replace(' ', 'T'))) / 60000));

// ---------------- Incidentes ----------------
export function abrirIncidente({ eq, tipo, referencia, severidade, titulo, detalhe, dados = {}, evento = false }) {
  if (referencia && get(`SELECT id FROM incidentes WHERE referencia=? AND status='aberto'`, referencia)) return null;
  const clientes = eq ? get(`SELECT COUNT(*) n FROM clientes WHERE equipamento_id=? AND status!='cancelado'`, eq.id).n : 0;
  const id = Number(run(
    `INSERT INTO incidentes (equipamento_id, tipo, referencia, severidade, titulo, detalhe, clientes_afetados, dados, status) VALUES (?,?,?,?,?,?,?,?,?)`,
    eq?.id ?? null, tipo, referencia ?? null, severidade, titulo, detalhe ?? null, dados.caidos ?? clientes, JSON.stringify(dados), 'aberto',
  ).lastInsertRowid);
  if (tipo !== 'sem_resposta') criarAlerta({ origem: 'monitoramento', severidade, titulo, detalhe, referencia: `inc:${referencia || id}` });
  registrarAcao('noc', 'abriu_incidente', `#${id} ${titulo}`);
  const p = tratarIncidente(id, { evento }).catch((e) => console.error('[noc]', e.message));
  pendentes.add(p); p.finally(() => pendentes.delete(p));
  return id;
}
const pendentes = new Set();
export const aguardarTratamentos = () => Promise.all([...pendentes]);

export async function resolverIncidente(referencia, motivo = 'normalizado') {
  const inc = get(`SELECT * FROM incidentes WHERE referencia=? AND status='aberto'`, referencia);
  if (!inc) return null;
  run(`UPDATE incidentes SET status='resolvido', resolvido_em=datetime('now','localtime') WHERE id=?`, inc.id);
  resolverAlertasPorReferencia(`inc:${referencia}`);
  const duracao = min(inc.criado_em);
  registrarAcao('noc', 'resolveu_incidente', `#${inc.id} ${inc.titulo} — ${motivo} após ${duracao} min`);
  const dados = parse(inc.dados, {});
  await notificarDono(`✅ Resolvido: ${inc.titulo}\n${motivo} após ${duracao} min.`);
  if (dados.campanha_id) {
    const c = get('SELECT * FROM campanhas WHERE id=?', dados.campanha_id);
    const filtro = c?.filtro || '{}';
    const id = Number(run(
      'INSERT INTO campanhas (titulo, canal, filtro, mensagem, total_destinatarios) VALUES (?,?,?,?,?)',
      `Normalizado: ${inc.titulo}`.slice(0, 120), 'whatsapp', filtro,
      `Olá {nome}! A instabilidade na sua região foi resolvida e a conexão já está normalizada. Se ainda tiver qualquer problema, desligue e ligue o roteador ou responda esta mensagem. Obrigado pela paciência!`, 0,
    ).lastInsertRowid);
    if (dados.avisou_clientes) { const r = await enviarCampanha(id, { nome: 'Assistente virtual' }); registrarAcao('noc', 'avisou_clientes', `Aviso de normalização para ${r.total} cliente(s)`); }
    else registrarAcao('noc', 'preparou_aviso', `Rascunho de aviso de normalização (campanha #${id})`);
  }
  return inc.id;
}

async function tratarIncidente(id, { evento }) {
  const inc = get('SELECT * FROM incidentes WHERE id=?', id);
  const eq = inc.equipamento_id ? get('SELECT * FROM equipamentos WHERE id=?', inc.equipamento_id) : null;
  const dados = parse(inc.dados, {});
  const analise = await analisarIncidente(inc, eq, dados);
  run('UPDATE incidentes SET analise=? WHERE id=?', analise, id);

  const icone = inc.severidade === 'critico' ? '🚨' : '⚠️';
  const aviso = await notificarDono(`${icone} ${inc.titulo}\n${inc.detalhe || ''}\n\n${analise.slice(0, 1500)}`);
  registrarAcao('noc', 'avisou_dono', `${inc.titulo} (Telegram: ${aviso.telegram ? 'sim' : 'não'}, WhatsApp: ${aviso.whatsapp ? 'sim' : 'não'})`);

  // aviso aos clientes da região afetada
  if (inc.severidade === 'critico' && TIPOS_QUE_AFETAM_CLIENTES.has(inc.tipo)) {
    const alvoEq = dados.equipamento_regiao_id || (eq && get(`SELECT COUNT(*) n FROM clientes WHERE equipamento_id=? AND status='ativo'`, eq.id).n ? eq.id : null);
    if (alvoEq) {
      const nomeEq = get('SELECT nome FROM equipamentos WHERE id=?', alvoEq)?.nome;
      const campanha = Number(run(
        'INSERT INTO campanhas (titulo, canal, filtro, mensagem, total_destinatarios) VALUES (?,?,?,?,?)',
        `Aviso de instabilidade — ${nomeEq}`.slice(0, 120), 'whatsapp', JSON.stringify({ equipamento_id: alvoEq, status: 'ativo' }),
        `Olá {nome}! Identificamos uma instabilidade na rede da sua região ({bairro}) e nossa equipe já está trabalhando para resolver. Avisaremos assim que normalizar. Pedimos desculpas pelo transtorno.`, 0,
      ).lastInsertRowid);
      dados.campanha_id = campanha;
      if (cfgLigado('avisar_clientes_auto')) {
        const r = await enviarCampanha(campanha, { nome: 'Assistente virtual' });
        dados.avisou_clientes = true;
        registrarAcao('noc', 'avisou_clientes', `Aviso de instabilidade enviado a ${r.total} cliente(s) de ${nomeEq}`);
      } else registrarAcao('noc', 'preparou_aviso', `Rascunho de aviso para os clientes de ${nomeEq} (campanha #${campanha}) — envie na tela Comunicação`);
    }
  }
  run('UPDATE incidentes SET dados=? WHERE id=?', JSON.stringify(dados), id);
  if (evento) run(`UPDATE incidentes SET status='resolvido', resolvido_em=datetime('now','localtime') WHERE id=?`, id);
}

// ---------------- Análise (IA ou regras) ----------------
function analiseRegras(inc, eq, d) {
  const mesmoLocal = eq?.local ? all(`SELECT nome FROM equipamentos WHERE local=? AND id!=? AND status='offline'`, eq.local, eq.id).map((e) => e.nome) : [];
  switch (inc.tipo) {
    case 'sem_resposta':
      return [mesmoLocal.length
        ? `Outros equipamentos do mesmo local (${eq.local}) também estão fora: ${mesmoLocal.join(', ')}. Causa mais provável: falta de energia ou queda do link que chega a esse POP.`
        : `Só este equipamento caiu. Causas prováveis: travamento, fonte/energia do próprio equipamento ou cabo/porta de gerência.`,
        'O que fazer:', '1. Ver se o nobreak/energia do POP está ok.', '2. Tentar acessar por outra rota (Winbox por MAC, outro IP).',
        `3. Se não voltar em ${cfg('os_apos_min')} minutos, o assistente abre uma ordem de serviço urgente para o técnico.`].join('\n');
    case 'queda_pppoe':
      return [`As sessões PPPoE caíram de ${d.base} para ${d.atual} (${d.caidos} clientes).`,
        d.regiao ? `A maioria dos que caíram está em ${d.regiao}. Causa provável: problema nessa parte da rede de acesso (PON da OLT, rompimento de fibra, energia em caixa/POP).` : 'Se o link da operadora e a CPU estão normais, a causa provável é na rede de acesso (OLT/PON, fibra, energia).',
        'O que fazer:', '1. Verificar a OLT/região indicada e os alarmes de LOS.', '2. Conferir se houve rompimento de fibra (obras, poste caído).', '3. Mandar técnico se não voltar em poucos minutos.'].join('\n');
    case 'interface_caiu':
      return [`A interface ${d.interface}${d.comentario ? ` (${d.comentario})` : ''} parou de funcionar.`,
        /uplink|link|operadora|wan|transit/i.test(`${d.interface} ${d.comentario}`) ? 'Parece ser o link de internet: os clientes podem ficar sem navegação. Abra chamado com a operadora e verifique o módulo SFP/fibra.' : 'Verifique cabo/fibra, módulo SFP e o equipamento do outro lado.',
        `Quedas registradas nessa porta: ${d.quedas ?? '—'}.`].join('\n');
    case 'cpu_alta':
      return `CPU em ${d.cpu}% há 3 leituras seguidas. Causas comuns: ataque (DDoS), regras de firewall/filas pesadas ou tráfego acima da capacidade da RB. Verifique com Tools > Torch e Profile; considere FastTrack e reduzir regras.`;
    case 'memoria_alta':
      return `Memória em ${d.mem}%. Pode ser excesso de conexões, logs ou tabela de rotas grande. Reiniciar em horário de baixo uso resolve no curto prazo; vale revisar a configuração.`;
    case 'temperatura':
      return `Temperatura em ${d.temperatura} °C. Verifique o ar-condicionado/ventilação do rack e se as ventoinhas da RB estão girando. Acima de 80 °C há risco de travamento.`;
    case 'reinicio':
      return 'A RB reiniciou. Causas comuns: queda de energia (verifique o nobreak), watchdog por travamento ou atualização. Se repetir, investigue a fonte e o log da RB.';
    default: return inc.detalhe || '';
  }
}

async function analisarIncidente(inc, eq, dados) {
  const base = analiseRegras(inc, eq, dados);
  if (!iaConfigurada()) return base;
  try {
    const coletas = eq ? all('SELECT cpu, mem_pct, temperatura, pppoe_ativos, coletado_em FROM rb_coletas WHERE equipamento_id=? ORDER BY id DESC LIMIT 12', eq.id) : [];
    const recentes = all(`SELECT tipo, titulo, criado_em, resolvido_em FROM incidentes WHERE id!=? AND criado_em >= datetime('now','-7 days','localtime') ORDER BY id DESC LIMIT 10`, inc.id);
    const resp = await chamarClaude({
      output_config: { effort: 'low' },
      messages: [{ role: 'user', content: `Você é o operador de NOC sênior de um provedor de internet brasileiro (MikroTik, OLT GPON, PPPoE). Analise o incidente e escreva para o dono do provedor, em português simples: causa mais provável (1-2 frases) e o que fazer agora (3 passos numerados, curtos). Máximo 120 palavras, sem markdown pesado.\n${JSON.stringify({ incidente: { tipo: inc.tipo, titulo: inc.titulo, detalhe: inc.detalhe, dados }, equipamento: eq && { nome: eq.nome, tipo: eq.tipo, modelo: eq.modelo, local: eq.local }, ultimas_coletas: coletas, incidentes_7_dias: recentes, analise_por_regras: base })}` }],
    });
    if (resp.stop_reason !== 'refusal') return textoDe(resp) || base;
  } catch (e) { console.error('[noc ia]', erroAmigavel(e)); }
  return base;
}

// ---------------- Leitura da RB e detecção ----------------
export async function analisarColeta(eq, c) {
  const historico = all('SELECT * FROM rb_coletas WHERE equipamento_id=? ORDER BY id DESC LIMIT 6', eq.id);
  const anterior = historico[0];
  run(`INSERT INTO rb_coletas (equipamento_id, cpu, mem_pct, temperatura, uptime_seg, pppoe_ativos, interfaces) VALUES (?,?,?,?,?,?,?)`,
    eq.id, c.cpu, c.mem_pct, c.temperatura, c.uptime_seg, c.pppoe_ativos, JSON.stringify(c.interfaces || []));
  const eventos = [];
  const abrir = (x) => { const id = abrirIncidente({ eq, ...x }); if (id) eventos.push(x.tipo); };

  if (anterior && c.uptime_seg + 120 < anterior.uptime_seg) {
    abrir({ tipo: 'reinicio', referencia: `reinicio:${eq.id}:${Date.now()}`, severidade: 'aviso', titulo: `${eq.nome} reiniciou`, detalhe: `Estava ligada havia ${Math.round(anterior.uptime_seg / 3600)} h; agora ${Math.round(c.uptime_seg / 60)} min.`, evento: true });
  }
  const cpus = [c.cpu, ...historico.slice(0, 2).map((h) => h.cpu)];
  if (cpus.length === 3 && cpus.every((v) => v >= LIMITES.cpu)) abrir({ tipo: 'cpu_alta', referencia: `cpu:${eq.id}`, severidade: 'aviso', titulo: `CPU alta em ${eq.nome}`, detalhe: `CPU ${c.cpu}% nas últimas 3 leituras.`, dados: { cpu: c.cpu } });
  else if (c.cpu < LIMITES.cpuVolta) await resolverIncidente(`cpu:${eq.id}`, `CPU voltou a ${c.cpu}%`);

  if (c.mem_pct != null) {
    if (c.mem_pct >= LIMITES.mem) abrir({ tipo: 'memoria_alta', referencia: `mem:${eq.id}`, severidade: 'aviso', titulo: `Memória alta em ${eq.nome}`, detalhe: `Uso de memória ${c.mem_pct}%.`, dados: { mem: c.mem_pct } });
    else if (c.mem_pct < LIMITES.memVolta) await resolverIncidente(`mem:${eq.id}`, `memória em ${c.mem_pct}%`);
  }
  if (c.temperatura != null) {
    if (c.temperatura >= LIMITES.temp) abrir({ tipo: 'temperatura', referencia: `temp:${eq.id}`, severidade: c.temperatura >= LIMITES.tempCritica ? 'critico' : 'aviso', titulo: `Temperatura alta em ${eq.nome}`, detalhe: `${c.temperatura} °C.`, dados: { temperatura: c.temperatura } });
    else if (c.temperatura < LIMITES.tempVolta) await resolverIncidente(`temp:${eq.id}`, `temperatura em ${c.temperatura} °C`);
  }

  const ifsAnt = Object.fromEntries(parse(anterior?.interfaces, []).map((i) => [i.nome, i]));
  for (const i of c.interfaces || []) {
    if (i.desabilitada) continue;
    const ref = `if:${eq.id}:${i.nome}`;
    if (ifsAnt[i.nome]?.ativa && !i.ativa) abrir({ tipo: 'interface_caiu', referencia: ref, severidade: 'critico', titulo: `Interface ${i.nome} caiu em ${eq.nome}`, detalhe: i.comentario ? `Porta "${i.comentario}" sem link.` : 'Porta sem link.', dados: { interface: i.nome, comentario: i.comentario, quedas: i.quedas } });
    else if (i.ativa) await resolverIncidente(ref, `interface ${i.nome} voltou`);
  }

  const refPpp = `ppp:${eq.id}`;
  const aberto = get(`SELECT dados FROM incidentes WHERE referencia=? AND status='aberto'`, refPpp);
  if (aberto) {
    const base = parse(aberto.dados, {}).base;
    if (c.pppoe_ativos >= base * LIMITES.voltaPct) await resolverIncidente(refPpp, `sessões PPPoE voltaram a ${c.pppoe_ativos}`);
  } else {
    const valores = historico.map((h) => h.pppoe_ativos).filter((v) => v != null);
    const base = valores.length >= 3 ? Math.round(valores.reduce((a, b) => a + b, 0) / valores.length) : null;
    if (base >= LIMITES.minSessoes && c.pppoe_ativos < base * LIMITES.quedaPct) {
      const dados = { base, atual: c.pppoe_ativos, caidos: base - c.pppoe_ativos, ...(await regiaoDaQueda(eq)) };
      abrir({ tipo: 'queda_pppoe', referencia: refPpp, severidade: 'critico', titulo: `Queda em massa: ${dados.caidos} clientes caíram em ${eq.nome}`, detalhe: `Sessões PPPoE de ${base} para ${c.pppoe_ativos} (−${Math.round((1 - c.pppoe_ativos / base) * 100)}%).${dados.regiao ? ` Concentrado em ${dados.regiao}.` : ''}`, dados });
    }
  }
  run(`DELETE FROM rb_coletas WHERE coletado_em < datetime('now','-30 days','localtime')`);
  return eventos;
}

// Descobre onde estão os clientes que caíram (OLT/região e bairros)
async function regiaoDaQueda(eq) {
  try {
    const ativos = new Set(await loginsAtivos(eq));
    const lista = all(`SELECT c.login_pppoe, c.bairro, c.equipamento_id, e.nome equipamento FROM clientes c LEFT JOIN equipamentos e ON e.id=c.equipamento_id
                       WHERE c.status='ativo' AND c.login_pppoe IS NOT NULL`).filter((c) => !ativos.has(c.login_pppoe));
    if (!lista.length) return {};
    const contar = (k) => Object.entries(lista.reduce((m, c) => ((m[c[k] || '—'] = (m[c[k] || '—'] || 0) + 1), m), {})).sort((a, b) => b[1] - a[1]);
    const porEq = contar('equipamento'), porBairro = contar('bairro');
    const [topEq, nTop] = porEq[0];
    const out = { por_equipamento: porEq.slice(0, 5), por_bairro: porBairro.slice(0, 5) };
    if (nTop / lista.length >= 0.6 && topEq !== '—') {
      out.regiao = `${topEq} (${Math.round((nTop / lista.length) * 100)}% dos clientes offline)`;
      out.equipamento_regiao_id = lista.find((c) => c.equipamento === topEq)?.equipamento_id;
    }
    return out;
  } catch { return {}; }
}

// Chamado pelo monitor para TODO equipamento após cada verificação
export async function aposVerificacao(eq, status) {
  const ref = `off:${eq.id}`;
  if (status === 'offline') abrirIncidente({ eq, tipo: 'sem_resposta', referencia: ref, severidade: 'critico', titulo: `${eq.nome} sem resposta`, detalhe: `${eq.tipo} ${eq.ip || ''} ${eq.local ? 'em ' + eq.local : ''} não responde.` });
  else await resolverIncidente(ref, `${eq.nome} voltou a responder`);
}

// Equipamento MikroTik: a coleta pela API também serve de teste de disponibilidade.
export async function coletarMikrotik(eq) {
  const t0 = performance.now();
  try {
    const c = await coletarRB(eq);
    return { ok: true, latencia: performance.now() - t0, coleta: c };
  } catch (e) { return { ok: false, erro: e.message }; }
}

// Pendências periódicas: OS automática quando o equipamento continua fora
export function verificarPendencias() {
  const limite = Number(cfg('os_apos_min')) || 10;
  for (const inc of all(`SELECT * FROM incidentes WHERE status='aberto' AND tipo IN ('sem_resposta','queda_pppoe','interface_caiu')`)) {
    const dados = parse(inc.dados, {});
    if (dados.os_id || min(inc.criado_em) < limite) continue;
    const eq = inc.equipamento_id ? get('SELECT * FROM equipamentos WHERE id=?', inc.equipamento_id) : null;
    const osId = Number(run(
      `INSERT INTO ordens_servico (cliente_id, tipo, prioridade, descricao) VALUES (NULL,'visita','urgente',?)`,
      `[Aberta pelo assistente virtual] ${inc.titulo} há ${min(inc.criado_em)} min${eq?.local ? ` — local: ${eq.local}` : ''}. ${inc.analise ? inc.analise.slice(0, 600) : ''}`,
    ).lastInsertRowid);
    dados.os_id = osId;
    run('UPDATE incidentes SET dados=? WHERE id=?', JSON.stringify(dados), inc.id);
    registrarAcao('noc', 'abriu_os', `OS #${osId} urgente: ${inc.titulo}`);
    notificarDono(`🛠️ Abri a OS #${osId} (urgente): ${inc.titulo} continua há ${min(inc.criado_em)} min.`).catch(() => {});
  }
}

export const ehMikrotik = equipamentoMikrotik;
