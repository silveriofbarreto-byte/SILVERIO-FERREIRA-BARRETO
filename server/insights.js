// Inteligência preditiva local: roda no servidor, sem depender de API externa.
// Cada score vem com os fatores que o explicam, para a equipe saber POR QUE agir.
import { all, get } from './db.js';
import { hoje, criarAlerta } from './services.js';

const clamp = (v, a = 0, b = 100) => Math.max(a, Math.min(b, v));
const dias = (dataIso) => (Date.now() - new Date(dataIso).getTime()) / 86400_000;

// ---------- Risco de cancelamento (churn) e de inadimplência por cliente ----------
export function riscoClientes({ limite = 20, cliente_id } = {}) {
  const clientes = all(
    `SELECT c.id, c.nome, c.status, c.bairro, c.data_instalacao, c.equipamento_id, c.whatsapp, c.telefone,
            p.nome plano, p.valor
     FROM clientes c LEFT JOIN planos p ON p.id = c.plano_id
     WHERE c.status IN ('ativo','bloqueado','suspenso') ${cliente_id ? 'AND c.id = ?' : ''}`,
    ...(cliente_id ? [Number(cliente_id)] : []),
  );
  const h = hoje();
  // disponibilidade do equipamento de cada região (últimos 7 dias)
  const uptime = Object.fromEntries(all(
    `SELECT equipamento_id, AVG(online)*100 up FROM metricas WHERE coletado_em >= datetime('now','-7 days','localtime') GROUP BY equipamento_id`,
  ).map((r) => [r.equipamento_id, r.up]));

  const out = clientes.map((c) => {
    const fat = all(`SELECT status, vencimento, pago_em FROM faturas WHERE cliente_id = ? ORDER BY vencimento DESC LIMIT 6`, c.id);
    const vencidas = fat.filter((f) => f.status === 'aberta' && f.vencimento < h);
    const atrasosPagos = fat.filter((f) => f.status === 'paga' && f.pago_em && f.pago_em > f.vencimento)
      .map((f) => (new Date(f.pago_em) - new Date(f.vencimento)) / 86400_000);
    const mediaAtraso = atrasosPagos.length ? atrasosPagos.reduce((a, b) => a + b, 0) / atrasosPagos.length : 0;
    const reparos = get(
      `SELECT COUNT(*) n FROM ordens_servico WHERE cliente_id = ? AND tipo='reparo' AND criado_em >= datetime('now','-90 days','localtime')`, c.id,
    ).n;
    const mesesCasa = c.data_instalacao ? dias(c.data_instalacao) / 30 : 0;
    const up = c.equipamento_id != null ? uptime[c.equipamento_id] : undefined;

    const fatores = [];
    let churn = 10, inad = 5;
    if (vencidas.length) { churn += 15 * vencidas.length; inad += 30 * vencidas.length; fatores.push(`${vencidas.length} fatura(s) vencida(s)`); }
    if (mediaAtraso > 3) { inad += clamp(mediaAtraso * 2, 0, 30); fatores.push(`paga em média ${mediaAtraso.toFixed(0)} dias atrasado`); }
    if (reparos >= 2) { churn += 12 * reparos; fatores.push(`${reparos} chamados de reparo em 90 dias`); }
    else if (reparos === 1) { churn += 8; fatores.push('1 chamado de reparo recente'); }
    if (mesesCasa && mesesCasa < 6) { churn += 12; fatores.push(`cliente novo (${mesesCasa.toFixed(0)} meses)`); }
    if (mesesCasa > 24) { churn -= 8; }
    if (up !== undefined && up < 97) { churn += clamp((97 - up) * 4, 0, 30); fatores.push(`rede da região com ${up.toFixed(1)}% de disponibilidade`); }
    if (c.status === 'bloqueado') { churn += 20; fatores.push('conexão bloqueada'); }

    churn = Math.round(clamp(churn)); inad = Math.round(clamp(inad));
    let acao = 'Manter relacionamento';
    if (inad >= 60) acao = 'Contato de cobrança amigável + oferecer acordo/PIX';
    else if (churn >= 60 && reparos) acao = 'Visita técnica preventiva + ligação de retenção';
    else if (churn >= 60) acao = 'Ligação de retenção / oferta de upgrade';
    else if (churn >= 40) acao = 'Pesquisa de satisfação (NPS)';
    return { ...c, risco_cancelamento: churn, risco_inadimplencia: inad, fatores, acao_sugerida: acao, meses_de_casa: Math.round(mesesCasa) };
  });
  out.sort((a, b) => Math.max(b.risco_cancelamento, b.risco_inadimplencia) - Math.max(a.risco_cancelamento, a.risco_inadimplencia));
  return limite ? out.slice(0, limite) : out;
}

// ---------- Previsão de ruptura de estoque ----------
export function previsaoEstoque() {
  const produtos = all('SELECT * FROM produtos ORDER BY nome');
  return produtos.map((p) => {
    const consumo = get(
      `SELECT COALESCE(SUM(quantidade),0) q FROM movimentacoes WHERE produto_id = ? AND tipo IN ('saida','comodato')
       AND criado_em >= datetime('now','-90 days','localtime')`, p.id,
    ).q;
    const consumoDia = consumo / 90;
    const diasAteZerar = consumoDia > 0 ? p.estoque_atual / consumoDia : null;
    const cobertura = 30; // dias de cobertura desejados
    const sugerido = Math.max(0, Math.ceil(consumoDia * cobertura + p.estoque_minimo - p.estoque_atual));
    let situacao = 'ok';
    if (p.estoque_atual <= 0) situacao = 'zerado';
    else if (p.estoque_atual <= p.estoque_minimo || (diasAteZerar !== null && diasAteZerar < 10)) situacao = 'critico';
    else if (diasAteZerar !== null && diasAteZerar < 25) situacao = 'atencao';
    return {
      id: p.id, nome: p.nome, categoria: p.categoria, unidade: p.unidade, estoque_atual: p.estoque_atual, estoque_minimo: p.estoque_minimo,
      consumo_medio_dia: Math.round(consumoDia * 100) / 100,
      dias_ate_zerar: diasAteZerar === null ? null : Math.round(diasAteZerar),
      compra_sugerida: sugerido, custo_estimado_compra: Math.round(sugerido * p.custo_medio * 100) / 100, situacao,
    };
  }).sort((a, b) => (a.dias_ate_zerar ?? 1e9) - (b.dias_ate_zerar ?? 1e9));
}

// ---------- Saúde da rede e detecção de anomalias ----------
export function saudeRede() {
  const eqs = all('SELECT * FROM equipamentos WHERE monitorar = 1 ORDER BY nome');
  return eqs.map((e) => {
    const s = get(
      `SELECT AVG(latencia_ms) media, AVG(latencia_ms*latencia_ms) m2, AVG(online)*100 up, AVG(perda_pct) perda, COUNT(*) n
       FROM metricas WHERE equipamento_id = ? AND coletado_em >= datetime('now','-24 hours','localtime')`, e.id,
    );
    const recentes = all(
      `SELECT latencia_ms, perda_pct, online FROM metricas WHERE equipamento_id = ? ORDER BY id DESC LIMIT 5`, e.id,
    );
    const desvio = s.n > 1 ? Math.sqrt(Math.max(0, s.m2 - s.media * s.media)) : 0;
    const latRec = recentes.filter((r) => r.online && r.latencia_ms != null);
    const mediaRec = latRec.length ? latRec.reduce((a, r) => a + r.latencia_ms, 0) / latRec.length : null;
    const z = desvio > 0 && mediaRec != null ? (mediaRec - s.media) / desvio : 0;
    const clientes = get(`SELECT COUNT(*) n FROM clientes WHERE equipamento_id = ? AND status != 'cancelado'`, e.id).n;
    const anomalias = [];
    if (z > 2.5) anomalias.push(`latência ${z.toFixed(1)} desvios acima do normal (${mediaRec.toFixed(0)} ms vs média ${s.media.toFixed(0)} ms)`);
    const perdaRec = recentes.length ? recentes.reduce((a, r) => a + (r.perda_pct || 0), 0) / recentes.length : 0;
    if (perdaRec > 5) anomalias.push(`perda de pacotes recente de ${perdaRec.toFixed(0)}%`);
    if (s.up != null && s.up < 99) anomalias.push(`disponibilidade 24h de ${s.up.toFixed(1)}%`);
    // tendência: latência subindo nas últimas medições
    if (latRec.length >= 4) {
      const v = latRec.map((r) => r.latencia_ms).reverse();
      if (v.every((x, i) => i === 0 || x >= v[i - 1]) && v[v.length - 1] > v[0] * 1.5) anomalias.push('latência em tendência de alta contínua (possível saturação)');
    }
    return {
      id: e.id, nome: e.nome, tipo: e.tipo, ip: e.ip, local: e.local, status: e.status,
      latencia_atual: e.ultima_latencia_ms, latencia_media_24h: s.media ? Math.round(s.media * 10) / 10 : null,
      disponibilidade_24h: s.up != null ? Math.round(s.up * 100) / 100 : null, clientes_afetados: clientes,
      anomalias, risco: e.status === 'offline' ? 'critico' : anomalias.length ? 'atencao' : 'ok',
    };
  });
}

// ---------- Projeção de receita ----------
export function projecaoReceita() {
  const serie = all(
    `SELECT competencia, SUM(CASE WHEN status='paga' THEN valor_pago ELSE 0 END) recebido, SUM(valor) faturado
     FROM faturas WHERE status != 'cancelada' GROUP BY competencia ORDER BY competencia DESC LIMIT 6`,
  ).reverse();
  const n = serie.length;
  let proj = [];
  if (n >= 2) {
    const xs = serie.map((_, i) => i), ys = serie.map((s) => s.faturado);
    const mx = xs.reduce((a, b) => a + b) / n, my = ys.reduce((a, b) => a + b) / n;
    const b = xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0) / (xs.reduce((a, x) => a + (x - mx) ** 2, 0) || 1);
    const a = my - b * mx;
    // taxa de recebimento das competências já "maduras" (exclui a atual)
    const maduras = serie.slice(0, -1);
    const taxa = maduras.reduce((s, m) => s + m.recebido, 0) / (maduras.reduce((s, m) => s + m.faturado, 0) || 1);
    const ult = serie[n - 1].competencia;
    for (let k = 1; k <= 3; k++) {
      const [ano, mes] = ult.split('-').map(Number);
      const d = new Date(Date.UTC(ano, mes - 1 + k, 1)).toISOString().slice(0, 7);
      const fat = Math.max(0, a + b * (n - 1 + k));
      proj.push({ competencia: d, faturamento_previsto: Math.round(fat), recebimento_previsto: Math.round(fat * taxa) });
    }
    return { historico: serie, taxa_recebimento: Math.round(taxa * 1000) / 10, tendencia_mensal: Math.round(b), projecao: proj };
  }
  return { historico: serie, taxa_recebimento: null, tendencia_mensal: null, projecao: proj };
}

// ---------- Priorização inteligente de ordens de serviço ----------
export function priorizarOS() {
  const os = all(
    `SELECT o.*, c.nome cliente, c.equipamento_id, p.valor valor_plano FROM ordens_servico o
     LEFT JOIN clientes c ON c.id = o.cliente_id LEFT JOIN planos p ON p.id = c.plano_id
     WHERE o.status IN ('aberta','agendada','em_andamento')`,
  );
  const peso = { baixa: 0, normal: 15, alta: 30, urgente: 50 };
  const rede = Object.fromEntries(saudeRede().map((r) => [r.id, r]));
  return os.map((o) => {
    let score = peso[o.prioridade] ?? 15;
    const motivos = [];
    const idade = dias(o.criado_em);
    score += Math.min(25, idade * 3); if (idade > 2) motivos.push(`aberta há ${idade.toFixed(0)} dias`);
    if (o.tipo === 'instalacao') { score += 10; motivos.push('instalação = nova receita'); }
    if (o.tipo === 'reparo') { score += 15; motivos.push('cliente sem serviço / com problema'); }
    if (o.valor_plano >= 150) { score += 5; motivos.push('plano de alto valor'); }
    const r = o.equipamento_id ? rede[o.equipamento_id] : null;
    if (r && r.risco !== 'ok' && o.tipo === 'reparo') { score += 5; motivos.push(`possível relação com problema em ${r.nome}`); }
    return { ...o, score_prioridade: Math.round(clamp(score)), motivos };
  }).sort((a, b) => b.score_prioridade - a.score_prioridade);
}

export function painelIA() {
  const risco = riscoClientes({ limite: 0 });
  const estoque = previsaoEstoque();
  const rede = saudeRede();
  const receita = projecaoReceita();
  const os = priorizarOS();
  return {
    gerado_em: new Date().toISOString(),
    clientes_alto_risco_cancelamento: risco.filter((r) => r.risco_cancelamento >= 60).length,
    clientes_alto_risco_inadimplencia: risco.filter((r) => r.risco_inadimplencia >= 60).length,
    receita_em_risco: Math.round(risco.filter((r) => r.risco_cancelamento >= 60).reduce((a, r) => a + (r.valor || 0), 0)),
    top_risco: risco.slice(0, 10),
    estoque_critico: estoque.filter((e) => e.situacao !== 'ok'),
    rede_com_problema: rede.filter((r) => r.risco !== 'ok'),
    receita,
    os_priorizadas: os.slice(0, 10),
  };
}

// Gera alertas de IA (rodado periodicamente pelo agendador)
export function varreduraIA() {
  for (const e of previsaoEstoque()) {
    if (e.dias_ate_zerar !== null && e.dias_ate_zerar < 15 && e.estoque_atual > e.estoque_minimo) {
      criarAlerta({
        origem: 'ia', severidade: 'aviso', titulo: `Previsão: ${e.nome} acaba em ~${e.dias_ate_zerar} dias`,
        detalhe: `Consumo médio ${e.consumo_medio_dia}/dia. Compra sugerida: ${e.compra_sugerida} ${e.unidade}.`, referencia: `ia-estoque:${e.id}`,
      });
    }
  }
  for (const r of saudeRede()) {
    if (r.status !== 'offline' && r.anomalias.length) {
      criarAlerta({
        origem: 'ia', severidade: 'aviso', titulo: `Anomalia detectada em ${r.nome}`,
        detalhe: `${r.anomalias.join('; ')}. ${r.clientes_afetados} clientes conectados.`, referencia: `ia-rede:${r.id}`,
      });
    }
  }
}
