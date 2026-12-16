// Simula os serviços do Google (planilha, propriedades, cache…) para testar o Codigo.gs fora do Google.
const isD = v => Object.prototype.toString.call(v) === '[object Date]';
'use strict';
const vm = require('vm');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function colLetra(n) { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }
function a1(ref) { const m = ref.match(/^([A-Z]+)(\d+)$/); let c = 0; for (const ch of m[1]) c = c * 26 + ch.charCodeAt(0) - 64; return [+m[2], c]; }
function fmt(v) {
  if (isD(v)) return String(v.getDate()).padStart(2, '0') + '/' + String(v.getMonth() + 1).padStart(2, '0') + '/' + v.getFullYear();
  return v === null || v === undefined ? '' : String(v);
}

class Planilha {
  constructor(nome, cab, calc) { this.nome = nome; this.d = [cab.map(c => (typeof c === 'string' ? c : c.h))]; this.calc = {}; this.f = cab.map(c => typeof c === 'string' ? '' : '=F'); cab.forEach((c, i) => { if (typeof c !== 'string') this.calc[i] = c.fn; }); }
  recalc() {
    for (let r = 1; r < this.d.length; r++) for (const i in this.calc) { this.d[r][i] = this.calc[i](this.d[r], this) ?? ''; }
  }
  getLastRow() { for (let r = this.d.length; r > 0; r--) if (this.d[r - 1].some(v => v !== '' && v !== null && v !== undefined)) return r; return 0; }
  getLastColumn() { return Math.max(...this.d.map(l => l.length)); }
  cel(r, c) { while (this.d.length < r) this.d.push([]); const l = this.d[r - 1]; while (l.length < c) l.push(''); return l[c - 1]; }
  set(r, c, v) { this.cel(r, c); this.d[r - 1][c - 1] = v; }
  getRange(r, c, nr, nc) {
    if (typeof r === 'string') { const [rr, cc] = a1(r); return this.getRange(rr, cc, 1, 1); }
    nr = nr || 1; nc = nc || 1; const sh = this; sh.recalc();
    const grade = fn => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => fn(r + i, c + j)));
    const rg = {
      getValues: () => grade((a, b) => sh.cel(a, b)),
      getDisplayValues: () => grade((a, b) => fmt(sh.cel(a, b))),
      getFormulas: () => grade((a, b) => (a === 1 ? (sh.f[b - 1] || '') : '')),
      getValue: () => sh.cel(r, c), getFormula: () => (r === 1 ? sh.f[c - 1] || '' : ''),
      setValue: v => { sh.set(r, c, typeof v === 'string' && v[0] === "'" ? v.slice(1) : v); return rg; },
      setValues: vs => { vs.forEach((l, i) => l.forEach((v, j) => sh.set(r + i, c + j, typeof v === 'string' && v[0] === "'" ? v.slice(1) : v))); return rg; },
      setFontWeight: () => rg, setBackground: () => rg, setFontColor: () => rg
    };
    return rg;
  }
  appendRow(l) { this.d.splice(this.getLastRow(), 0, l.slice()); this.d.length = Math.max(this.getLastRow(), 1); }
  deleteRow(r) { this.d.splice(r - 1, 1); }
  deleteRows(r, n) { this.d.splice(r - 1, n); }
  setFrozenRows() {}
}

function hojeZero() { const d = new Date(); d.setHours(0, 0, 0, 0); return d; }

function criarPlanilhas() {
  const abas = {};
  const ss = {
    getSheetByName: n => abas[n] || null,
    insertSheet: n => (abas[n] = new Planilha(n, [])),
    abas
  };
  const add = (n, cab) => (abas[n] = new Planilha(n, cab));
  add('Planos', ['Plano', 'Download (Mbps)', 'Upload (Mbps)', 'Valor mensal (R$)', 'Tecnologia', { h: 'Clientes ativos', fn: () => '' }, { h: 'Receita mensal (R$)', fn: () => '' }]);
  abas.Planos.d.push(['Fibra 300 Mega', 300, 150, 99.9, 'Fibra'], ['Fibra 500 Mega', 500, 250, 119.9, 'Fibra']);
  const fatSit = (l) => !l[1] ? '' : l[7] === 'Sim' ? 'Cancelada' : l[4] ? 'Paga' : (isD(l[3]) && l[3] < hojeZero()) ? 'Vencida' : 'A vencer';
  add('Clientes', ['Nome', 'CPF/CNPJ', 'WhatsApp', 'E-mail', 'Endereço', 'Bairro', 'Cidade', 'Plano',
    { h: 'Valor do plano (R$)', fn: l => { if (!l[0]) return ''; const p = abas.Planos.d.find(x => x[0] === l[7]); return p ? p[3] : ''; } },
    'Dia de vencimento', 'Status', 'Login PPPoE', 'Equipamento', 'Data de instalação', 'Aceita mensagens', 'Observações',
    { h: 'Faturas vencidas', fn: l => l[0] ? abas.Faturas.d.slice(1).filter(f => f[1] === l[0] && fatSit(f) === 'Vencida').length : '' },
    { h: 'Valor em atraso (R$)', fn: l => l[0] ? abas.Faturas.d.slice(1).filter(f => f[1] === l[0] && fatSit(f) === 'Vencida').reduce((a, f) => a + f[2], 0) : '' },
    { h: 'Reparos nos últimos 90 dias', fn: () => '' }, { h: 'Pontos de risco', fn: () => '' },
    { h: 'Risco de perder o cliente', fn: l => l[0] ? 'Baixo' : '' }, { h: 'Ação sugerida', fn: l => l[0] ? 'Nenhuma' : '' }]);
  add('Faturas', ['Competência (mês/ano)', 'Cliente', 'Valor (R$)', 'Vencimento', 'Pago em', 'Valor pago (R$)', 'Forma de pagamento', 'Cancelada',
    { h: 'Situação', fn: fatSit }, { h: 'Dias em atraso', fn: l => fatSit(l) === 'Vencida' ? Math.round((hojeZero() - l[3]) / 864e5) : '' },
    { h: 'WhatsApp', fn: l => { const c = abas.Clientes.d.find(x => x[0] === l[1]); return c ? c[2] : ''; } }, { h: 'Cobrar pelo WhatsApp', fn: () => '' },
    { h: 'Mês do pagamento', fn: l => isD(l[4]) ? String(l[4].getMonth() + 1).padStart(2, '0') + '/' + l[4].getFullYear() : '' }]);
  add('Ordens de serviço', [{ h: 'Nº', fn: (l, sh) => l[1] ? sh.d.indexOf(l) : '' }, 'Cliente', 'Tipo', 'Prioridade', 'Status', 'Data de abertura', 'Agendada para', 'Técnico', 'Descrição do problema', 'Solução aplicada', 'Concluída em',
    { h: 'Dias em aberto', fn: () => '' }, { h: 'Pontuação de prioridade', fn: () => '' }, { h: 'Bairro', fn: () => '' }, { h: 'WhatsApp do cliente', fn: () => '' }]);
  add('Estoque', ['Código', 'Produto', 'Categoria', 'Unidade', 'Estoque mínimo', 'Custo unitário (R$)', { h: 'Entradas', fn: () => '' }, { h: 'Saídas', fn: () => '' }, { h: 'Ajustes', fn: () => '' },
    { h: 'Saldo atual', fn: l => l[0] ? abas['Movimentações'].d.slice(1).filter(m => m[2] === l[0]).reduce((a, m) => a + ({ 'Entrada': 1, 'Devolução': 1, 'Ajuste': 1, 'Saída': -1, 'Comodato': -1 }[m[1]] || 0) * m[4], 0) : '' },
    { h: 'Situação', fn: () => 'OK' }, { h: 'Saídas nos últimos 90 dias', fn: () => '' }, { h: 'Dias até acabar', fn: () => '' }, { h: 'Comprar (quantidade sugerida)', fn: () => 0 }, { h: 'Valor em estoque (R$)', fn: () => 0 }]);
  abas.Estoque.d.push(['ONU-WIFI6', 'ONU GPON Wi-Fi 6', 'ONU', 'un', 10, 189]);
  add('Movimentações', ['Data', 'Tipo', 'Código do produto', { h: 'Produto', fn: l => { if (!l[2]) return ''; const e = abas.Estoque.d.find(x => x[0] === l[2]); return e ? e[1] : 'Código não cadastrado'; } }, 'Quantidade', 'Cliente', 'Serial / MAC', 'Responsável', 'Fornecedor / nota fiscal', 'Observação']);
  add('Equipamentos', ['Nome', 'Tipo', 'Fabricante', 'Modelo', 'IP de gerência', 'Local / POP', 'Status', 'Última verificação', 'Observações', { h: 'Clientes ligados', fn: () => '' }]);
  abas.Equipamentos.d.push(['OLT Centro', 'OLT', 'Huawei', 'MA5608T', '10.0.0.2', 'POP Centro', 'Online', '', '']);
  add('Despesas', ['Descrição', 'Categoria', 'Valor (R$)', 'Vencimento', 'Pago em', { h: 'Situação', fn: l => l[0] ? (l[4] ? 'Paga' : 'Em aberto') : '' }, { h: 'Mês', fn: () => '' }]);
  add('Configurações', ['Configurações', '']);
  abas['Configurações'].d.push([], ['Nome do provedor', 'Provedor Teste'], ['Dias de tolerância antes do bloqueio', 15]);
  add('Painel', ['']); add('Contatos', ['']);
  return ss;
}

function criarGoogle(opcoes) {
  opcoes = opcoes || {};
  const ss = criarPlanilhas();
  const props = {}; const cache = {}; const gatilhos = []; const emails = []; const fetches = [];
  const g = {
    SpreadsheetApp: { openById: () => ss, flush: () => {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = String(v); }, deleteProperty: k => { delete props[k]; } }) },
    CacheService: { getScriptCache: () => ({ get: k => cache[k] ?? null, put: (k, v) => { cache[k] = v; }, remove: k => { delete cache[k]; } }) },
    LockService: { getScriptLock: () => ({ waitLock: () => {}, tryLock: () => true, releaseLock: () => {} }) },
    Utilities: {
      formatDate: (d, tz, f) => { const p = n => String(n).padStart(2, '0'); return f.replace('dd', p(d.getDate())).replace('MM', p(d.getMonth() + 1)).replace('yyyy', d.getFullYear()).replace('HH', p(d.getHours())).replace('mm', p(d.getMinutes())); },
      computeDigest: (alg, s) => Array.from(crypto.createHash('sha256').update(s, 'utf8').digest()).map(b => (b > 127 ? b - 256 : b)),
      getUuid: () => crypto.randomUUID(), base64Encode: s => Buffer.from(s).toString('base64'),
      DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' }
    },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'dono@exemplo.com' }) },
    ScriptApp: {
      getProjectTriggers: () => gatilhos, deleteTrigger: t => gatilhos.splice(gatilhos.indexOf(t), 1),
      newTrigger: fn => { const c = { timeBased: () => c, everyMinutes: () => c, atHour: () => c, everyDays: () => c, inTimezone: () => c, create: () => { gatilhos.push({ getHandlerFunction: () => fn }); } }; return c; },
      getService: () => ({ getUrl: () => 'https://script.google.com/macros/s/TESTE/exec' })
    },
    MailApp: { getRemainingDailyQuota: () => 100, sendEmail: (p, t, x) => emails.push({ p, t, x }) },
    UrlFetchApp: { fetch: (u, o) => { fetches.push({ u, o }); if (opcoes.fetch) return opcoes.fetch(u, o); return { getResponseCode: () => 200, getContentText: () => '{}' }; } },
    HtmlService: { createHtmlOutputFromFile: () => ({ setTitle() { return this; }, addMetaTag() { return this; }, setXFrameOptionsMode() { return this; } }), XFrameOptionsMode: { ALLOWALL: 1 } },
    ContentService: { createTextOutput: t => ({ t, setMimeType() { return this; } }), MimeType: { JSON: 'json' } },
    DriveApp: { getFolderById: () => { throw new Error('x'); }, createFolder: () => ({ getId: () => 'PASTA', createFile: b => ({ getUrl: () => 'https://drive.google.com/file/' + b.nome }) }) },
    console
  };
  g.Utilities.base64Decode = s => Array.from(Buffer.from(s, 'base64'));
  g.Utilities.newBlob = (b, t, nome) => ({ nome });
  const ctx = vm.createContext(g);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'Codigo.gs'), 'utf8'), ctx, { filename: 'Codigo.gs' });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'Estoque.gs'), 'utf8'), ctx, { filename: 'Estoque.gs' });
  return { ctx, ss, props, cache, gatilhos, emails, fetches };
}

module.exports = { criarGoogle };
