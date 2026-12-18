// Integração com MikroTik RouterOS pela API nativa (porta 8728, ou 8729 com TLS).
// Funciona no RouterOS v6 (6.43+ e anteriores) e v7.
// Recomendado: criar na RB um usuário só para o sistema, num grupo com as políticas
// "read, api, test" (somente leitura). Para o assistente poder reconectar PPPoE e
// bloquear/desbloquear clientes, o grupo também precisa de "write".
import net from 'node:net';
import tls from 'node:tls';
import crypto from 'node:crypto';
import { all, get } from './db.js';

// ---------------- Protocolo da API ----------------
export function codificarTamanho(n) {
  if (n < 0x80) return Buffer.from([n]);
  if (n < 0x4000) return Buffer.from([(n >> 8) | 0x80, n & 0xff]);
  if (n < 0x200000) return Buffer.from([(n >> 16) | 0xc0, (n >> 8) & 0xff, n & 0xff]);
  if (n < 0x10000000) return Buffer.from([(n >> 24) | 0xe0, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff]);
  return Buffer.from([0xf0, (n >>> 24) & 0xff, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff]);
}

// Lê uma palavra do buffer a partir de pos. Devolve [palavra, novaPos] ou null se faltar dado.
export function lerPalavra(buf, pos) {
  if (pos >= buf.length) return null;
  const b = buf[pos];
  let len, cab;
  if ((b & 0x80) === 0) { len = b; cab = 1; }
  else if ((b & 0xc0) === 0x80) { cab = 2; if (pos + 2 > buf.length) return null; len = ((b & 0x3f) << 8) | buf[pos + 1]; }
  else if ((b & 0xe0) === 0xc0) { cab = 3; if (pos + 3 > buf.length) return null; len = ((b & 0x1f) << 16) | (buf[pos + 1] << 8) | buf[pos + 2]; }
  else if ((b & 0xf0) === 0xe0) { cab = 4; if (pos + 4 > buf.length) return null; len = ((b & 0x0f) << 24) | (buf[pos + 1] << 16) | (buf[pos + 2] << 8) | buf[pos + 3]; }
  else { cab = 5; if (pos + 5 > buf.length) return null; len = buf.readUInt32BE(pos + 1); }
  if (pos + cab + len > buf.length) return null;
  return [buf.subarray(pos + cab, pos + cab + len).toString('utf8'), pos + cab + len];
}

export function codificarSentenca(palavras) {
  const partes = [];
  for (const p of palavras) { const b = Buffer.from(p, 'utf8'); partes.push(codificarTamanho(b.length), b); }
  partes.push(Buffer.from([0]));
  return Buffer.concat(partes);
}

export class RouterOS {
  constructor({ host, porta = 8728, tls: usarTls = false, usuario, senha, timeoutMs = 8000 }) {
    Object.assign(this, { host, porta: Number(porta) || (usarTls ? 8729 : 8728), usarTls: Boolean(Number(usarTls)), usuario, senha: senha || '', timeoutMs });
    this.buf = Buffer.alloc(0);
    this.sentenca = [];
    this.fila = [];
    this.atual = null;
  }

  conectar() {
    return new Promise((resolve, reject) => {
      const opcoes = { host: this.host, port: this.porta };
      const s = this.usarTls ? tls.connect({ ...opcoes, rejectUnauthorized: false }) : net.createConnection(opcoes);
      this.sock = s;
      const falha = (e) => { reject(e); this.encerrar(e); };
      s.setTimeout(this.timeoutMs, () => falha(new Error(`Tempo esgotado falando com ${this.host}:${this.porta}`)));
      s.once(this.usarTls ? 'secureConnect' : 'connect', async () => {
        try { await this.login(); resolve(this); } catch (e) { falha(e); }
      });
      s.on('data', (d) => this.receber(d));
      s.on('error', (e) => falha(new Error(`Sem conexão com a API da RB (${this.host}:${this.porta}): ${e.code || e.message}`)));
      s.on('close', () => this.encerrar(new Error('Conexão com a RB fechada')));
    });
  }

  async login() {
    const r = await this.comando(['/login', `=name=${this.usuario}`, `=password=${this.senha}`]);
    const ret = r.done?.ret;
    if (ret) { // RouterOS anterior à 6.43: desafio MD5
      const md5 = crypto.createHash('md5').update(Buffer.concat([Buffer.from([0]), Buffer.from(this.senha, 'utf8'), Buffer.from(ret, 'hex')])).digest('hex');
      await this.comando(['/login', `=name=${this.usuario}`, `=response=00${md5}`]);
    }
  }

  receber(d) {
    this.buf = Buffer.concat([this.buf, d]);
    let pos = 0, r;
    while ((r = lerPalavra(this.buf, pos))) {
      const [palavra, prox] = r;
      pos = prox;
      if (palavra === '') { const s = this.sentenca; this.sentenca = []; this.tratarSentenca(s); }
      else this.sentenca.push(palavra);
    }
    this.buf = this.buf.subarray(pos);
  }

  tratarSentenca([tipo, ...attrs]) {
    const obj = {};
    for (const a of attrs) {
      if (!a.startsWith('=')) continue;
      const i = a.indexOf('=', 1);
      obj[a.slice(1, i)] = a.slice(i + 1);
    }
    const c = this.atual;
    if (!c) return;
    if (tipo === '!re') c.linhas.push(obj);
    else if (tipo === '!trap') c.erro = obj.message || 'Erro da RB';
    else if (tipo === '!fatal') { c.erro = attrs.join(' ') || 'Erro fatal da RB'; this.finalizar({ done: obj }); this.encerrar(new Error(c.erro)); }
    else if (tipo === '!done') this.finalizar({ done: obj });
  }

  finalizar({ done }) {
    const c = this.atual;
    this.atual = null;
    if (c) {
      clearTimeout(c.timer);
      if (c.erro) c.reject(new Error(c.erro.includes('cannot log in') || c.erro.includes('invalid user') ? 'Usuário ou senha da API da RB inválidos' : c.erro));
      else c.resolve({ linhas: c.linhas, done });
    }
    this.proximo();
  }

  proximo() {
    if (this.atual || !this.fila.length || !this.sock) return;
    this.atual = this.fila.shift();
    this.atual.timer = setTimeout(() => { const c = this.atual; if (c) { c.erro = 'A RB não respondeu ao comando a tempo'; this.finalizar({}); } }, this.timeoutMs);
    this.sock.write(codificarSentenca(this.atual.palavras));
  }

  comando(palavras) {
    return new Promise((resolve, reject) => {
      if (this.fechado) return reject(new Error('Conexão com a RB fechada'));
      this.fila.push({ palavras, linhas: [], resolve, reject });
      this.proximo();
    });
  }

  async print(caminho, { campos, filtros = {} } = {}) {
    const palavras = [caminho];
    if (campos) palavras.push(`=.proplist=${campos.join(',')}`);
    for (const [k, v] of Object.entries(filtros)) palavras.push(`?${k}=${v}`);
    return (await this.comando(palavras)).linhas;
  }

  encerrar(erro) {
    if (this.fechado) return;
    this.fechado = true;
    for (const c of [this.atual, ...this.fila].filter(Boolean)) { clearTimeout(c.timer); c.reject(erro || new Error('Conexão encerrada')); }
    this.atual = null; this.fila = [];
    try { this.sock?.destroy(); } catch { /* ignora */ }
  }

  fechar() { try { this.sock?.write(codificarSentenca(['/quit'])); } catch { /* ignora */ } this.encerrar(new Error('Conexão encerrada')); }
}

// ---------------- Utilidades ----------------
// "1w2d03:04:05", "2d3h4m5s", "45s" -> segundos
export function uptimeSegundos(txt) {
  const s = String(txt || '');
  let total = 0;
  const hms = s.match(/(\d+):(\d+):(\d+)$/);
  if (hms) total += +hms[1] * 3600 + +hms[2] * 60 + +hms[3];
  const mult = { w: 604800, d: 86400, h: 3600, m: 60, s: 1 };
  for (const [, n, u] of s.replace(/(\d+):(\d+):(\d+)$/, '').matchAll(/(\d+)([wdhms])/g)) total += +n * mult[u];
  return total;
}

const verdadeiro = (v) => v === 'true' || v === 'yes' || v === true;
const ehDinamica = (i) => /^<.*>$/.test(i.name) || /pppoe-in|l2tp-in|pptp-in|sstp-in|ovpn-in/.test(i.type || '');

export function credenciaisDe(eq) {
  return { host: eq.ip, porta: eq.api_porta || (Number(eq.api_tls) ? 8729 : 8728), tls: eq.api_tls, usuario: eq.api_usuario, senha: eq.api_senha };
}

export async function comRB(eq, fn) {
  if (eq.modo_monitor === 'simulado' || !eq.ip) return fn(rbSimulada(eq));
  if (!eq.api_usuario) throw new Error(`Usuário da API não configurado em ${eq.nome}`);
  const rb = new RouterOS(credenciaisDe(eq));
  await rb.conectar();
  try { return await fn(rb); } finally { rb.fechar(); }
}

// Coleta completa de uma RB: recursos, saúde, interfaces e sessões PPPoE.
export async function coletarRB(eq) {
  return comRB(eq, async (rb) => {
    const [res] = await rb.print('/system/resource/print');
    let temperatura = null;
    try {
      const saude = await rb.print('/system/health/print');
      for (const h of saude) {
        if (h.temperature != null) temperatura = Number(h.temperature);
        if (/temperature/.test(h.name || '') && temperatura == null) temperatura = Number(h.value);
        if (h['cpu-temperature'] != null && temperatura == null) temperatura = Number(h['cpu-temperature']);
      }
    } catch { /* placa sem sensor */ }
    const interfaces = (await rb.print('/interface/print', { campos: ['name', 'type', 'running', 'disabled', 'rx-byte', 'tx-byte', 'link-downs', 'comment'] }))
      .filter((i) => !ehDinamica(i))
      .map((i) => ({ nome: i.name, tipo: i.type, ativa: verdadeiro(i.running), desabilitada: verdadeiro(i.disabled), rx: Number(i['rx-byte'] || 0), tx: Number(i['tx-byte'] || 0), quedas: Number(i['link-downs'] || 0), comentario: i.comment || '' }));
    let pppoe = 0;
    try {
      const r = await rb.comando(['/ppp/active/print', '=count-only=']);
      pppoe = Number(r.done?.ret ?? r.linhas.length);
    } catch { pppoe = (await rb.print('/ppp/active/print', { campos: ['name'] })).length; }
    const memTotal = Number(res['total-memory'] || 0), memLivre = Number(res['free-memory'] || 0);
    return {
      cpu: Number(res['cpu-load'] || 0),
      mem_pct: memTotal ? Math.round((1 - memLivre / memTotal) * 100) : null,
      temperatura,
      uptime_seg: uptimeSegundos(res.uptime),
      versao: res.version || '',
      placa: res['board-name'] || '',
      pppoe_ativos: pppoe,
      interfaces,
    };
  });
}

// Sessão PPPoE de um cliente (online/offline, IP, tempo conectado)
export async function sessaoPPPoE(eq, login) {
  return comRB(eq, async (rb) => {
    const [s] = await rb.print('/ppp/active/print', { filtros: { name: login } });
    if (!s) return { online: false };
    return { online: true, ip: s.address, uptime: s.uptime, uptime_seg: uptimeSegundos(s.uptime), mac: s['caller-id'], id: s['.id'] };
  });
}

export async function loginsAtivos(eq) {
  return comRB(eq, async (rb) => (await rb.print('/ppp/active/print', { campos: ['name'] })).map((s) => s.name));
}

export async function pingDaRB(eq, endereco, vezes = 4) {
  return comRB(eq, async (rb) => {
    const r = await rb.comando(['/ping', `=address=${endereco}`, `=count=${Math.min(10, vezes)}`]);
    const tempos = r.linhas.map((l) => l.time).filter(Boolean).map((t) => uptimeMs(t));
    const recebidos = tempos.length;
    return { endereco, enviados: vezes, recebidos, perda_pct: Math.round((1 - recebidos / vezes) * 100), media_ms: recebidos ? Math.round(tempos.reduce((a, b) => a + b, 0) / recebidos) : null };
  });
}
function uptimeMs(t) { // "12ms", "1ms250us", "00:00:00.012"
  const m = String(t).match(/(\d+)ms/); const us = String(t).match(/(\d+)us/);
  if (m || us) return (m ? +m[1] : 0) + (us ? +us[1] / 1000 : 0);
  const p = String(t).match(/(\d+):(\d+):(\d+)\.?(\d*)/);
  return p ? (+p[1] * 3600 + +p[2] * 60 + +p[3]) * 1000 + Number('0.' + (p[4] || 0)) * 1000 : 0;
}

export async function reconectarPPPoE(eq, login) {
  return comRB(eq, async (rb) => {
    const sessoes = await rb.print('/ppp/active/print', { filtros: { name: login } });
    for (const s of sessoes) await rb.comando(['/ppp/active/remove', `=.id=${s['.id']}`]);
    return { derrubadas: sessoes.length };
  });
}

const LISTA_BLOQUEIO = process.env.MIKROTIK_LISTA_BLOQUEIO || 'bloqueados';
// Bloqueio por address-list: a RB precisa de uma regra que redirecione/derrube a lista "bloqueados".
export async function bloquearNaRB(eq, cliente) {
  return comRB(eq, async (rb) => {
    const [s] = await rb.print('/ppp/active/print', { filtros: { name: cliente.login_pppoe } });
    let ip = s?.address;
    if (!ip) { const [sec] = await rb.print('/ppp/secret/print', { filtros: { name: cliente.login_pppoe } }); ip = sec?.['remote-address']; }
    if (!ip) return { ok: false, motivo: 'Cliente sem IP conhecido (offline e sem IP fixo no secret)' };
    const comentario = `provedor-ia:cliente:${cliente.id}`;
    const ja = await rb.print('/ip/firewall/address-list/print', { filtros: { comment: comentario } });
    if (!ja.length) await rb.comando(['/ip/firewall/address-list/add', `=list=${LISTA_BLOQUEIO}`, `=address=${ip}`, `=comment=${comentario}`]);
    return { ok: true, ip, lista: LISTA_BLOQUEIO };
  });
}
export async function desbloquearNaRB(eq, cliente) {
  return comRB(eq, async (rb) => {
    const itens = await rb.print('/ip/firewall/address-list/print', { filtros: { comment: `provedor-ia:cliente:${cliente.id}` } });
    for (const i of itens) await rb.comando(['/ip/firewall/address-list/remove', `=.id=${i['.id']}`]);
    return { ok: true, removidos: itens.length };
  });
}

// ---------------- RB simulada (demonstração) ----------------
const estadoSim = new Map();
function rbSimulada(eq) {
  const st = estadoSim.get(eq.id) || { boot: Date.now() - (5 + (eq.id % 9)) * 86400_000, evento: 0, tipoEvento: null, rx: 1e12, tx: 4e11 };
  estadoSim.set(eq.id, st);
  // o concentrador (BNG) autentica todos os clientes; outras RBs, só os ligados nelas
  const clientes = () => (eq.tipo === 'concentrador'
    ? all(`SELECT login_pppoe FROM clientes WHERE status='ativo' AND login_pppoe IS NOT NULL ORDER BY id`)
    : all(`SELECT login_pppoe FROM clientes WHERE equipamento_id=? AND status='ativo' AND login_pppoe IS NOT NULL ORDER BY id`, eq.id));
  const sim = {
    async print(caminho, { filtros = {} } = {}) {
      if (caminho === '/ppp/active/print') {
        let lista = clientes();
        if (st.tipoEvento === 'queda') lista = lista.slice(0, Math.floor(lista.length * 0.35));
        else lista = lista.filter((c, i) => (i * 7 + eq.id) % 23 !== 0); // alguns clientes desligados
        if (filtros.name) lista = lista.filter((c) => c.login_pppoe === filtros.name);
        return lista.map((c, i) => ({ '.id': `*${i + 1}`, name: c.login_pppoe, address: `100.64.${eq.id}.${(i % 250) + 2}`, uptime: `${1 + (i % 6)}d${i % 24}h${i % 60}m`, 'caller-id': `AA:BB:CC:${String(eq.id).padStart(2, '0')}:${(i % 99).toString().padStart(2, '0')}:01` }));
      }
      return [];
    },
    async comando(palavras) {
      const cmd = palavras[0];
      if (cmd === '/ppp/active/print') return { linhas: [], done: { ret: String((await sim.print(cmd)).length) } };
      if (cmd === '/ping') { const n = Number((palavras.find((p) => p.startsWith('=count=')) || '=count=4').split('=')[2]); return { linhas: Array.from({ length: n }, () => ({ time: `${3 + Math.floor(Math.random() * 9)}ms` })), done: {} }; }
      if (cmd === '/ppp/active/remove' || cmd.startsWith('/ip/firewall/address-list')) return { linhas: [], done: {} };
      return { linhas: [], done: {} };
    },
  };
  // coletarRB usa estas chamadas; a simulação responde direto
  return new Proxy(sim, {
    get(alvo, k) {
      if (k !== 'print') return alvo[k];
      return async (caminho, op) => {
        if (caminho === '/system/resource/print') {
          if (st.evento <= 0 && Math.random() < 0.01) { st.evento = 3 + Math.floor(Math.random() * 3); st.tipoEvento = Math.random() < 0.5 ? 'queda' : 'cpu'; }
          if (st.evento > 0 && --st.evento === 0) st.tipoEvento = null;
          const cpu = st.tipoEvento === 'cpu' ? 92 + Math.floor(Math.random() * 7) : 6 + Math.floor(Math.random() * 25);
          return [{ 'cpu-load': String(cpu), 'total-memory': '1073741824', 'free-memory': String(Math.floor(1073741824 * (0.45 + Math.random() * 0.1))), uptime: `${Math.floor((Date.now() - st.boot) / 1000)}s`, version: '7.16.2 (stable)', 'board-name': eq.modelo || 'CCR2004-1G-12S+2XS' }];
        }
        if (caminho === '/system/health/print') return [{ name: 'temperature', value: String(44 + Math.floor(Math.random() * 6)) }];
        if (caminho === '/interface/print') {
          st.rx += 4e9 + Math.random() * 2e9; st.tx += 1e9 + Math.random() * 5e8;
          return [
            { name: 'sfp-uplink', type: 'ether', running: 'true', disabled: 'false', 'rx-byte': String(Math.floor(st.rx)), 'tx-byte': String(Math.floor(st.tx)), 'link-downs': '1', comment: 'Link operadora' },
            { name: 'sfp-olt', type: 'ether', running: 'true', disabled: 'false', 'rx-byte': String(Math.floor(st.tx)), 'tx-byte': String(Math.floor(st.rx)), 'link-downs': '0', comment: 'OLT' },
            { name: 'ether-gerencia', type: 'ether', running: 'true', disabled: 'false', 'rx-byte': '123456', 'tx-byte': '654321', 'link-downs': '2', comment: '' },
          ];
        }
        return alvo.print(caminho, op);
      };
    },
  });
}

export const equipamentoMikrotik = (eq) => eq && (eq.modo_monitor === 'mikrotik' || (eq.modo_monitor === 'simulado' && ['concentrador', 'roteador'].includes(eq.tipo)));
export const equipamentoDoCliente = (cliente) => {
  if (!cliente?.equipamento_id) return null;
  const eq = get('SELECT * FROM equipamentos WHERE id=?', cliente.equipamento_id);
  if (equipamentoMikrotik(eq)) return eq;
  // cliente ligado numa OLT: procura o concentrador PPPoE (primeira RB monitorada)
  return get(`SELECT * FROM equipamentos WHERE monitorar=1 AND (modo_monitor='mikrotik' OR (modo_monitor='simulado' AND tipo IN ('concentrador','roteador'))) ORDER BY tipo='concentrador' DESC, id LIMIT 1`) || null;
};
