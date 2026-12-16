// Monitoramento de equipamentos: teste TCP real (porta de gerência) ou modo simulado para demonstração.
import net from 'node:net';
import { all, get, run } from './db.js';
import { criarAlerta, resolverAlertasPorReferencia } from './services.js';
import { equipamentoMikrotik } from './mikrotik.js';
import { coletarMikrotik, aposVerificacao, analisarColeta, verificarPendencias } from './noc.js';

const TENTATIVAS = 3;
const TIMEOUT_MS = 2000;

function sondaTcp(host, porta) {
  return new Promise((resolve) => {
    const t0 = performance.now();
    const s = net.createConnection({ host, port: porta });
    const fim = (ok) => { s.destroy(); resolve(ok ? performance.now() - t0 : null); };
    s.setTimeout(TIMEOUT_MS, () => fim(false));
    s.once('connect', () => fim(true));
    s.once('error', () => fim(false));
  });
}

// Simulação com comportamento realista (base estável + picos ocasionais + quedas raras)
const estadoSim = new Map();
function sondaSimulada(eq) {
  const st = estadoSim.get(eq.id) || { base: 3 + (eq.id % 7) * 2.5, problema: 0 };
  if (st.problema <= 0 && Math.random() < 0.015) st.problema = 3 + Math.floor(Math.random() * 6);
  let lat = st.base + Math.random() * 3;
  let perda = Math.random() < 0.05 ? 33 : 0;
  let online = true;
  if (st.problema > 0) {
    st.problema--;
    if (eq.id % 3 === 0 && Math.random() < 0.5) online = false;
    lat *= 4 + Math.random() * 6;
    perda = 20 + Math.random() * 40;
  }
  estadoSim.set(eq.id, st);
  return { online, latencia: online ? lat : null, perda: online ? perda : 100 };
}

export async function verificarEquipamento(eq) {
  let online, latencia, perda, coleta = null, erroApi = null;
  if (equipamentoMikrotik(eq)) {
    // RB MikroTik: lê CPU, memória, interfaces e PPPoE pela API (também prova que está viva)
    const r = await coletarMikrotik(eq);
    if (!r.ok && eq.modo_monitor === 'mikrotik') {
      // API falhou: confirma com teste TCP antes de dar como fora do ar
      const t = await sondaTcp(eq.ip, eq.api_porta || 8728);
      online = t !== null; latencia = t; perda = online ? 0 : 100; erroApi = r.erro;
    } else {
      online = r.ok; latencia = r.ok ? r.latencia : null; perda = r.ok ? 0 : 100; coleta = r.coleta || null;
    }
  } else if (eq.modo_monitor === 'simulado' || !eq.ip) {
    ({ online, latencia, perda } = sondaSimulada(eq));
  } else {
    const resultados = [];
    for (let i = 0; i < TENTATIVAS; i++) resultados.push(await sondaTcp(eq.ip, eq.porta || 80));
    const ok = resultados.filter((r) => r !== null);
    online = ok.length > 0;
    latencia = online ? ok.reduce((a, b) => a + b, 0) / ok.length : null;
    perda = ((TENTATIVAS - ok.length) / TENTATIVAS) * 100;
  }
  const status = !online ? 'offline' : perda >= 20 || latencia > 150 ? 'degradado' : 'online';
  const anterior = eq.status;
  run('INSERT INTO metricas (equipamento_id, latencia_ms, perda_pct, online) VALUES (?,?,?,?)', eq.id, latencia, perda, online ? 1 : 0);
  run(`UPDATE equipamentos SET status=?, ultima_latencia_ms=?, ultima_verificacao=datetime('now','localtime') WHERE id=?`, status, latencia, eq.id);

  const ref = `rede:${eq.id}`;
  if (status === 'offline' && anterior !== 'offline') {
    const n = get(`SELECT COUNT(*) n FROM clientes WHERE equipamento_id=? AND status!='cancelado'`, eq.id).n;
    criarAlerta({
      origem: 'monitoramento', severidade: 'critico', titulo: `${eq.nome} OFFLINE`,
      detalhe: `${eq.tipo.toUpperCase()} ${eq.ip || ''} sem resposta. ${n} cliente(s) potencialmente afetado(s).`, referencia: ref,
    });
  } else if (status === 'degradado' && anterior === 'online') {
    criarAlerta({
      origem: 'monitoramento', severidade: 'aviso', titulo: `${eq.nome} degradado`,
      detalhe: `Latência ${latencia?.toFixed(0)} ms, perda ${perda.toFixed(0)}%.`, referencia: ref,
    });
  } else if (status === 'online' && anterior !== 'online') {
    resolverAlertasPorReferencia(ref);
  }
  // Assistente virtual (NOC): incidentes, análise e avisos
  try {
    await aposVerificacao(eq, status);
    if (coleta) await analisarColeta(eq, coleta);
  } catch (e) { console.error('[noc]', e.message); }
  return { id: eq.id, status, latencia, perda, coleta, erro_api: erroApi };
}

export async function verificarTodos() {
  const eqs = all('SELECT * FROM equipamentos WHERE monitorar = 1');
  const res = await Promise.all(eqs.map(verificarEquipamento));
  run(`DELETE FROM metricas WHERE coletado_em < datetime('now','-30 days','localtime')`);
  try { verificarPendencias(); } catch (e) { console.error('[noc]', e.message); }
  return res;
}

let timer = null;
export function iniciarMonitor(intervaloSeg = Number(process.env.MONITOR_INTERVALO_SEG || 60), aoCiclo) {
  if (timer) return;
  const ciclo = async () => {
    try { await verificarTodos(); aoCiclo?.(); } catch (e) { console.error('[monitor]', e.message); }
  };
  ciclo();
  timer = setInterval(ciclo, intervaloSeg * 1000);
  timer.unref?.();
}
