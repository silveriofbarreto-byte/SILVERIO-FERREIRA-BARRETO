'use strict';
// ====================== Utilitários ======================
const $ = (s, el = document) => el.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const brl = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const num = (v, d = 0) => Number(v || 0).toLocaleString('pt-BR', { maximumFractionDigits: d });
const data = (v) => (v ? new Date(String(v).length <= 10 ? v + 'T12:00:00' : v.replace(' ', 'T')).toLocaleDateString('pt-BR') : '—');
const dataHora = (v) => (v ? new Date(v.replace(' ', 'T')).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—');
const hojeISO = () => new Date().toISOString().slice(0, 10);

let token = localStorage.getItem('token');
let usuario = null;

async function api(caminho, { method = 'GET', body } = {}) {
  const r = await fetch('/api' + caminho, {
    method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (r.status === 401 && caminho !== '/login') { sair(); throw new Error('Sessão expirada'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.erro || 'Erro ' + r.status);
  return j;
}

function toast(msg, erro = false) {
  const t = $('#toast');
  t.textContent = msg; t.className = 'toast' + (erro ? ' erro' : '');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.add('hidden'), 4500);
}
async function acao(fn, msgOk) {
  try { const r = await fn(); if (msgOk) toast(msgOk); return r; } catch (e) { toast(e.message, true); throw e; }
}

const STATUS_TAG = {
  ativo: 'ok', online: 'ok', paga: 'ok', concluida: 'ok', enviada: 'ok', enviado: 'ok', ok: 'ok',
  bloqueado: 'critico', offline: 'critico', critico: 'critico', urgente: 'critico', cancelado: 'critico', falhou: 'critico', zerado: 'critico',
  degradado: 'aviso', aviso: 'aviso', aberta: 'aviso', suspenso: 'aviso', alta: 'aviso', atencao: 'aviso', em_andamento: 'aviso', pendente: 'aviso', vencida: 'critico',
};
const tag = (s) => `<span class="tag ${STATUS_TAG[s] || ''}">${esc(String(s ?? '—').replace('_', ' '))}</span>`;
const barraRisco = (v) => {
  const cor = v >= 60 ? 'var(--critico)' : v >= 40 ? 'var(--aviso)' : 'var(--ok)';
  return `<div style="display:flex;gap:6px;align-items:center"><div class="barra-risco"><i style="width:${v}%;background:${cor}"></i></div><b>${v}</b></div>`;
};

// Markdown simples (seguro: escapa primeiro) para respostas da IA
function md(texto) {
  const linhas = esc(texto).split('\n');
  let html = '', lista = null, tabela = [];
  const inline = (s) => s.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*(?!\s)(.+?)\*/g, '$1<i>$2</i>').replace(/(^|[^\w])_([^_]+?)_(?![\w])/g, '$1<i>$2</i>').replace(/`(.+?)`/g, '<code>$1</code>');
  const fecharLista = () => { if (lista) { html += `</${lista}>`; lista = null; } };
  const fecharTabela = () => {
    if (!tabela.length) return;
    const linhasT = tabela.filter((l) => !/^\|?\s*:?-{2,}/.test(l));
    const cel = (l) => l.replace(/^\||\|$/g, '').split('|').map((c) => inline(c.trim()));
    html += '<div class="tabela-wrap"><table><thead><tr>' + cel(linhasT[0]).map((c) => `<th>${c}</th>`).join('') + '</tr></thead><tbody>' +
      linhasT.slice(1).map((l) => '<tr>' + cel(l).map((c) => `<td>${c}</td>`).join('') + '</tr>').join('') + '</tbody></table></div>';
    tabela = [];
  };
  for (const l of linhas) {
    if (/^\s*\|.*\|\s*$/.test(l)) { fecharLista(); tabela.push(l.trim()); continue; }
    fecharTabela();
    let m;
    if ((m = l.match(/^#{1,4}\s+(.*)/))) { fecharLista(); html += `<h4>${inline(m[1])}</h4>`; }
    else if ((m = l.match(/^\s*[-*•]\s+(.*)/))) { if (lista !== 'ul') { fecharLista(); html += '<ul>'; lista = 'ul'; } html += `<li>${inline(m[1])}</li>`; }
    else if ((m = l.match(/^\s*\d+[.)]\s+(.*)/))) { if (lista !== 'ol') { fecharLista(); html += '<ol>'; lista = 'ol'; } html += `<li>${inline(m[1])}</li>`; }
    else if (!l.trim()) { fecharLista(); }
    else { fecharLista(); html += `<p>${inline(l)}</p>`; }
  }
  fecharLista(); fecharTabela();
  return `<div class="md">${html}</div>`;
}

// ====================== Gráficos (SVG) ======================
const tip = $('#tip');
document.addEventListener('mousemove', (e) => {
  const alvo = e.target.closest?.('[data-tip]');
  if (!alvo) return tip.classList.add('hidden');
  tip.textContent = alvo.dataset.tip; tip.classList.remove('hidden');
  tip.style.left = e.clientX + 12 + 'px'; tip.style.top = e.clientY + 12 + 'px';
});

function graficoBarras(rotulos, series, { altura = 280, formato = brl } = {}) {
  const W = 1100, H = altura, pad = { l: 72, r: 8, t: 10, b: 26 };
  const max = Math.max(1, ...series.flatMap((s) => s.valores));
  const escala = (v) => H - pad.b - (v / max) * (H - pad.t - pad.b);
  const grupo = (W - pad.l - pad.r) / rotulos.length;
  const larg = Math.min(26, (grupo - 12) / series.length - 2);
  let svg = `<svg viewBox="0 0 ${W} ${H}" width="100%" style="max-height:${H * 1.15}px" role="img">`;
  for (let i = 0; i <= 4; i++) {
    const v = (max / 4) * i, y = escala(v);
    svg += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y}" y2="${y}" stroke="#2e323a" stroke-width="1"/><text x="${pad.l - 6}" y="${y + 4}" text-anchor="end">${esc(formato(v).replace(/,\d+$/, ''))}</text>`;
  }
  rotulos.forEach((r, i) => {
    const x0 = pad.l + i * grupo + (grupo - series.length * (larg + 2)) / 2;
    series.forEach((s, k) => {
      const v = s.valores[i], y = escala(v), x = x0 + k * (larg + 2), h = Math.max(0, H - pad.b - y);
      const rr = Math.min(4, h / 2, larg / 2);
      svg += `<path d="M${x},${H - pad.b} V${y + rr} Q${x},${y} ${x + rr},${y} H${x + larg - rr} Q${x + larg},${y} ${x + larg},${y + rr} V${H - pad.b} Z" fill="${s.cor}"/>`;
      svg += `<rect x="${x - 1}" y="${pad.t}" width="${larg + 2}" height="${H - pad.t - pad.b}" fill="transparent" data-tip="${esc(r)} · ${esc(s.nome)}: ${esc(formato(v))}"/>`;
    });
    svg += `<text x="${pad.l + i * grupo + grupo / 2}" y="${H - 8}" text-anchor="middle">${esc(r)}</text>`;
  });
  const legenda = series.length > 1 ? `<div class="legenda">${series.map((s) => `<span><i style="background:${s.cor}"></i>${esc(s.nome)}</span>`).join('')}</div>` : '';
  return legenda + svg + '</svg>';
}

function graficoLinha(pontos, { altura = 160, unidade = 'ms' } = {}) {
  if (!pontos.length) return '<p class="muted">Sem métricas ainda.</p>';
  const W = 1000, H = altura, pad = { l: 44, r: 8, t: 10, b: 22 };
  const vals = pontos.map((p) => p.v ?? 0);
  const max = Math.max(1, ...vals) * 1.1;
  const x = (i) => pad.l + (i / Math.max(1, pontos.length - 1)) * (W - pad.l - pad.r);
  const y = (v) => H - pad.b - (v / max) * (H - pad.t - pad.b);
  let svg = `<svg viewBox="0 0 ${W} ${H}" width="100%" style="max-height:${H * 1.15}px" role="img">`;
  for (let i = 0; i <= 3; i++) { const v = (max / 3) * i; svg += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(v)}" y2="${y(v)}" stroke="#2e323a"/><text x="${pad.l - 6}" y="${y(v) + 4}" text-anchor="end">${num(v)}</text>`; }
  // quedas (offline) como faixas
  pontos.forEach((p, i) => { if (p.off) svg += `<rect x="${x(i) - 2}" y="${pad.t}" width="4" height="${H - pad.t - pad.b}" fill="#eb626355"/>`; });
  svg += `<path d="${pontos.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.v ?? 0).toFixed(1)}`).join(' ')}" fill="none" stroke="var(--series-1)" stroke-width="2" stroke-linejoin="round"/>`;
  const passo = (W - pad.l - pad.r) / pontos.length;
  pontos.forEach((p, i) => { svg += `<rect x="${x(i) - passo / 2}" y="${pad.t}" width="${passo}" height="${H - pad.t - pad.b}" fill="transparent" data-tip="${esc(p.t)}\n${p.off ? 'OFFLINE' : num(p.v, 1) + ' ' + unidade}"/>`; });
  [0, pontos.length - 1].forEach((i) => { svg += `<text x="${x(i)}" y="${H - 6}" text-anchor="${i ? 'end' : 'start'}">${esc(pontos[i].t)}</text>`; });
  return svg + '</svg>';
}

// ====================== Tabelas e formulários ======================
function tabela(linhas, colunas, { onClick, vazio = 'Nenhum registro.' } = {}) {
  if (!linhas.length) return `<p class="muted">${vazio}</p>`;
  const id = 't' + Math.random().toString(36).slice(2);
  setTimeout(() => {
    const el = document.getElementById(id);
    if (el && onClick) el.querySelectorAll('tr[data-i]').forEach((tr) => tr.addEventListener('click', (e) => { if (!e.target.closest('button,a')) onClick(linhas[tr.dataset.i]); }));
  });
  return `<div class="tabela-wrap"><table id="${id}"><thead><tr>${colunas.map((c) => `<th class="${c.num ? 'num' : ''}">${esc(c.t)}</th>`).join('')}</tr></thead><tbody>` +
    linhas.map((l, i) => `<tr data-i="${i}" class="${onClick ? 'clicavel' : ''}">${colunas.map((c) => `<td class="${c.num ? 'num' : ''}">${c.f ? c.f(l) : esc(l[c.k] ?? '—')}</td>`).join('')}</tr>`).join('') +
    '</tbody></table></div>';
}

function fecharModal() { $('#modal').classList.add('hidden'); }
$('#modal').addEventListener('mousedown', (e) => { if (e.target.id === 'modal') fecharModal(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') fecharModal(); });

function abrirModal(html) {
  $('#modal-card').innerHTML = html;
  $('#modal').classList.remove('hidden');
  return $('#modal-card');
}

// campos: [{k, t, tipo: text|number|date|select|textarea|checkbox, opcoes:[[v,t]], full}]
function formulario({ titulo, campos, valores = {}, salvar, extra = '' }) {
  const card = abrirModal(`<h2>${esc(titulo)}</h2><form id="frm"><div class="form-grid">${campos.map((c) => {
    const v = valores[c.k] ?? c.padrao ?? '';
    let input;
    if (c.tipo === 'select') input = `<select name="${c.k}">${(c.opcoes || []).map(([ov, ot]) => `<option value="${esc(ov)}" ${String(ov) === String(v) ? 'selected' : ''}>${esc(ot)}</option>`).join('')}</select>`;
    else if (c.tipo === 'textarea') input = `<textarea name="${c.k}">${esc(v)}</textarea>`;
    else input = `<input name="${c.k}" type="${c.tipo || 'text'}" ${c.tipo === 'number' ? 'step="any"' : ''} value="${esc(v)}" ${c.req ? 'required' : ''}>`;
    return `<label class="${c.full ? 'full' : ''}">${esc(c.t)}${input}</label>`;
  }).join('')}</div>${extra}<div class="acoes"><button class="btn primary" type="submit">Salvar</button><button class="btn" type="button" onclick="fecharModal()">Cancelar</button></div></form>`);
  $('#frm', card).addEventListener('submit', async (e) => {
    e.preventDefault();
    const dados = Object.fromEntries(new FormData(e.target));
    const b = e.target.querySelector('[type=submit]'); b.disabled = true;
    try { await salvar(dados); fecharModal(); } catch (err) { toast(err.message, true); } finally { b.disabled = false; }
  });
  return card;
}

// ====================== Navegação ======================
const paginas = {};
async function navegar() {
  const [, p = 'dashboard', arg] = location.hash.split('/');
  document.querySelectorAll('#menu a').forEach((a) => a.classList.toggle('ativo', a.dataset.p === p));
  const el = $('#conteudo');
  el.innerHTML = '<p class="muted">Carregando…</p>';
  try { await (paginas[p] || paginas.dashboard)(el, arg); } catch (e) { el.innerHTML = `<p class="erro">${esc(e.message)}</p>`; }
}
window.addEventListener('hashchange', navegar);

async function atualizarBadge() {
  try {
    const a = await api('/alertas');
    const b = $('#badge-alertas');
    b.textContent = a.length; b.classList.toggle('hidden', !a.length);
  } catch { /* ignora */ }
}

// ====================== PÁGINAS ======================
paginas.dashboard = async (el) => {
  const [d, b] = await Promise.all([api('/dashboard'), api('/ia/briefing')]);
  const f = d.financeiro;
  const ativos = (d.clientes.ativo || 0) + (d.clientes.bloqueado || 0);
  const totalEq = Object.values(d.rede).reduce((a, b) => a + b, 0);
  el.innerHTML = `
    <div class="cabecalho"><div><h1>Painel</h1><div class="muted">Visão geral do provedor em tempo real</div></div>
      <div class="acoes"><a class="btn" href="#/copiloto">🤖 Perguntar ao Copiloto</a></div></div>
    <div class="grid g4">
      <div class="card kpi"><div class="rotulo">Clientes ativos</div><div class="valor">${num(ativos)}</div><div class="sub">${d.clientes.bloqueado || 0} bloqueados · ${d.novos_mes} instalações no mês</div></div>
      <div class="card kpi"><div class="rotulo">Receita recorrente (MRR)</div><div class="valor">${brl(f.mrr)}</div><div class="sub">Ticket médio ${brl(f.ticket_medio)}</div></div>
      <div class="card kpi"><div class="rotulo">Inadimplência</div><div class="valor">${brl(f.vencido.total)}</div><div class="sub">${f.vencido.qtd} faturas vencidas</div></div>
      <div class="card kpi"><div class="rotulo">Rede</div><div class="valor">${d.rede.online || 0}/${totalEq} <span style="font-size:14px">online</span></div><div class="sub">${d.rede.offline || 0} offline · ${d.rede.degradado || 0} degradados</div></div>
      <div class="card kpi"><div class="rotulo">Ordens de serviço</div><div class="valor">${d.os_abertas}</div><div class="sub">abertas / em andamento</div></div>
      <div class="card kpi"><div class="rotulo">Estoque</div><div class="valor">${d.estoque_baixo}</div><div class="sub">itens abaixo do mínimo</div></div>
    </div>
    <div class="grid g2" style="margin-top:14px">
      <div class="card ia"><h2>🧠 Briefing da IA <span class="muted small">(${b.modo === 'claude' ? 'Claude' : 'motor local'})</span></h2>${md(b.texto)}
        <button class="btn small" id="btn-brief">Gerar novamente</button></div>
      <div class="card"><h2>🔔 Alertas ativos</h2>${tabela(d.alertas, [
        { t: 'Severidade', f: (a) => tag(a.severidade) }, { t: 'Alerta', f: (a) => `<b>${esc(a.titulo)}</b><div class="muted small">${esc(a.detalhe)}</div>` },
        { t: 'Quando', f: (a) => dataHora(a.criado_em) }], { vazio: 'Nenhum alerta ativo 🎉', onClick: () => (location.hash = '#/alertas') })}</div>
    </div>
    <div class="card" style="margin-top:14px"><h2>Recebido × despesas (6 meses)</h2>
      ${graficoBarras(f.serie.map((s) => s.competencia.slice(5) + '/' + s.competencia.slice(2, 4)), [
        { nome: 'Recebido', cor: 'var(--series-1)', valores: f.serie.map((s) => s.recebido) },
        { nome: 'Despesas', cor: 'var(--series-2)', valores: f.serie.map((s) => s.despesas) }])}</div>`;
  $('#btn-brief').onclick = async (e) => { e.target.disabled = true; await api('/ia/briefing?forcar=1'); navegar(); };
};

// ---------- Copiloto ----------
let conversaId = null;
const historicoChat = [];
paginas.copiloto = async (el) => {
  el.innerHTML = `<div class="cabecalho"><div><h1>🤖 Copiloto IA</h1><div class="muted">Pergunte qualquer coisa sobre o provedor. Ele consulta os dados em tempo real.${usuario.ia_configurada ? '' : ' <b>(modo local — configure ANTHROPIC_API_KEY para conversa livre)</b>'}</div></div>
    <button class="btn small" id="nova">Nova conversa</button></div>
    <div class="chat"><div class="sugestoes">${['Quais clientes têm maior risco de cancelar e o que fazer?', 'Quanto temos a receber este mês e qual a inadimplência?', 'O que preciso comprar de material esta semana?', 'Algum equipamento da rede com problema? Quantos clientes afetados?', 'Monte uma campanha de cobrança amigável para os inadimplentes']
      .map((s) => `<button class="btn small sug">${esc(s)}</button>`).join('')}</div>
      <div class="chat-msgs" id="msgs"></div>
      <form class="chat-form" id="chat-form"><textarea id="pergunta" placeholder="Ex.: Quais bairros têm mais chamados de reparo nos últimos 30 dias?"></textarea><button class="btn primary">Enviar</button></form></div>`;
  const msgs = $('#msgs');
  const render = () => {
    msgs.innerHTML = historicoChat.map((m) => `<div class="msg ${m.de}">${m.de === 'user' ? esc(m.texto) : md(m.texto)}${m.meta ? `<div class="meta">${esc(m.meta)}</div>` : ''}</div>`).join('') ||
      '<p class="muted">Olá! Sou o Copiloto do seu provedor. Posso analisar clientes, rede, estoque e financeiro, abrir ordens de serviço e preparar campanhas.</p>';
    msgs.scrollTop = msgs.scrollHeight;
  };
  render();
  const enviar = async (texto) => {
    if (!texto.trim()) return;
    historicoChat.push({ de: 'user', texto });
    historicoChat.push({ de: 'bot', texto: '_Analisando os dados…_' });
    render();
    try {
      const r = await api('/ia/chat', { method: 'POST', body: { conversa_id: conversaId, mensagem: texto } });
      conversaId = r.conversa_id;
      historicoChat[historicoChat.length - 1] = { de: 'bot', texto: r.resposta, meta: r.ferramentas?.length ? `Consultou: ${[...new Set(r.ferramentas)].join(', ')}` : r.modo === 'local' ? 'motor local' : '' };
    } catch (e) { historicoChat[historicoChat.length - 1] = { de: 'bot', texto: '⚠️ ' + e.message }; }
    render();
  };
  $('#chat-form').onsubmit = (e) => { e.preventDefault(); const t = $('#pergunta').value; $('#pergunta').value = ''; enviar(t); };
  $('#pergunta').onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#chat-form').requestSubmit(); } };
  el.querySelectorAll('.sug').forEach((b) => (b.onclick = () => enviar(b.textContent)));
  $('#nova').onclick = () => { conversaId = null; historicoChat.length = 0; render(); };
};

// ---------- Inteligência preditiva ----------
paginas.inteligencia = async (el) => {
  const p = await api('/ia/painel');
  const r = p.receita;
  el.innerHTML = `<div class="cabecalho"><div><h1>🧠 Inteligência preditiva</h1><div class="muted">Previsões calculadas sobre os seus dados — cada número vem com o motivo.</div></div></div>
    <div class="grid g4">
      <div class="card kpi"><div class="rotulo">Alto risco de cancelamento</div><div class="valor">${p.clientes_alto_risco_cancelamento}</div><div class="sub">${brl(p.receita_em_risco)}/mês em risco</div></div>
      <div class="card kpi"><div class="rotulo">Alto risco de inadimplência</div><div class="valor">${p.clientes_alto_risco_inadimplencia}</div></div>
      <div class="card kpi"><div class="rotulo">Taxa de recebimento</div><div class="valor">${r.taxa_recebimento ?? '—'}%</div><div class="sub">tendência ${brl(r.tendencia_mensal)}/mês</div></div>
      <div class="card kpi"><div class="rotulo">Estoque em atenção</div><div class="valor">${p.estoque_critico.length}</div></div>
    </div>
    <div class="card" style="margin-top:14px"><h2>Clientes com maior risco</h2>${tabela(p.top_risco, [
      { t: 'Cliente', f: (c) => `<b>${esc(c.nome)}</b><div class="muted small">${esc(c.bairro)} · ${esc(c.plano)}</div>` },
      { t: 'Cancelamento', f: (c) => barraRisco(c.risco_cancelamento) }, { t: 'Inadimplência', f: (c) => barraRisco(c.risco_inadimplencia) },
      { t: 'Por quê', f: (c) => esc(c.fatores.join(' · ') || '—') }, { t: 'Ação sugerida', f: (c) => `<b>${esc(c.acao_sugerida)}</b>` }], { onClick: (c) => fichaCliente(c.id) })}</div>
    <div class="grid g2" style="margin-top:14px">
      <div class="card"><h2>Projeção de receita</h2>${graficoBarras(
        [...r.historico.map((h) => h.competencia.slice(5) + '/' + h.competencia.slice(2, 4)), ...r.projecao.map((h) => h.competencia.slice(5) + '/' + h.competencia.slice(2, 4) + '*')],
        [{ nome: 'Faturado / previsto', cor: 'var(--series-1)', valores: [...r.historico.map((h) => h.faturado), ...r.projecao.map((h) => h.faturamento_previsto)] },
          { nome: 'Recebido / previsto', cor: 'var(--series-2)', valores: [...r.historico.map((h) => h.recebido), ...r.projecao.map((h) => h.recebimento_previsto)] }])}
        <div class="muted small">* meses projetados por regressão linear e taxa histórica de recebimento.</div></div>
      <div class="card"><h2>Rede com anomalia</h2>${tabela(p.rede_com_problema, [
        { t: 'Equipamento', f: (e) => `<b>${esc(e.nome)}</b> ${tag(e.status)}` }, { t: 'Anomalias', f: (e) => esc(e.anomalias.join('; ') || 'offline') },
        { t: 'Clientes', k: 'clientes_afetados', num: true }], { vazio: 'Nenhuma anomalia detectada ✅' })}</div>
      <div class="card"><h2>Estoque: previsão de ruptura</h2>${tabela(p.estoque_critico, [
        { t: 'Produto', k: 'nome' }, { t: 'Saldo', f: (e) => `${num(e.estoque_atual)} ${esc(e.unidade)}`, num: true },
        { t: 'Acaba em', f: (e) => (e.dias_ate_zerar == null ? '—' : e.dias_ate_zerar + ' dias'), num: true },
        { t: 'Comprar', f: (e) => `${num(e.compra_sugerida)} (${brl(e.custo_estimado_compra)})`, num: true }, { t: '', f: (e) => tag(e.situacao) }], { vazio: 'Estoque saudável ✅' })}</div>
      <div class="card"><h2>Ordens de serviço — prioridade inteligente</h2>${tabela(p.os_priorizadas, [
        { t: 'Score', k: 'score_prioridade', num: true }, { t: 'OS', f: (o) => `#${o.id} ${esc(o.tipo)}<div class="muted small">${esc(o.cliente || '')}</div>` },
        { t: 'Motivos', f: (o) => esc(o.motivos.join(' · ')) }], { onClick: (o) => detalheOS(o.id) })}</div>
    </div>`;
};

// ---------- Clientes ----------
let planosCache = [], equipCache = [];
async function carregarApoio() {
  [planosCache, equipCache] = await Promise.all([api('/planos'), api('/equipamentos')]);
}
const camposCliente = () => [
  { k: 'nome', t: 'Nome completo', req: true, full: true }, { k: 'cpf_cnpj', t: 'CPF/CNPJ' }, { k: 'telefone', t: 'Telefone' }, { k: 'whatsapp', t: 'WhatsApp' },
  { k: 'email', t: 'E-mail', tipo: 'email' }, { k: 'endereco', t: 'Endereço', full: true }, { k: 'bairro', t: 'Bairro' }, { k: 'cidade', t: 'Cidade' },
  { k: 'plano_id', t: 'Plano', tipo: 'select', opcoes: planosCache.map((p) => [p.id, `${p.nome} — ${brl(p.valor)}`]) },
  { k: 'dia_vencimento', t: 'Dia de vencimento', tipo: 'number', padrao: 10 },
  { k: 'status', t: 'Status', tipo: 'select', opcoes: ['prospecto', 'ativo', 'bloqueado', 'suspenso', 'cancelado'].map((s) => [s, s]), padrao: 'ativo' },
  { k: 'login_pppoe', t: 'Login PPPoE' },
  { k: 'equipamento_id', t: 'Conectado em (OLT/rádio)', tipo: 'select', opcoes: [['', '—'], ...equipCache.map((e) => [e.id, e.nome])] },
  { k: 'data_instalacao', t: 'Data de instalação', tipo: 'date' },
  { k: 'aceita_comunicacao', t: 'Aceita comunicações (LGPD)', tipo: 'select', opcoes: [[1, 'Sim'], [0, 'Não']], padrao: 1 },
  { k: 'observacoes', t: 'Observações', tipo: 'textarea', full: true },
];

paginas.clientes = async (el) => {
  await carregarApoio();
  el.innerHTML = `<div class="cabecalho"><div><h1>👥 Clientes</h1><div class="muted">Cadastro, contratos e ficha 360°</div></div>
    <div class="acoes"><button class="btn primary" id="novo">+ Novo cliente</button></div></div>
    <div class="filtros"><input id="q" placeholder="Buscar nome, CPF, telefone, bairro, PPPoE…">
      <select id="fs"><option value="">Todos os status</option>${['ativo', 'bloqueado', 'suspenso', 'cancelado', 'prospecto'].map((s) => `<option>${s}</option>`).join('')}</select>
      <select id="fp"><option value="">Todos os planos</option>${planosCache.map((p) => `<option value="${p.id}">${esc(p.nome)}</option>`).join('')}</select></div>
    <div class="card" id="lista"></div>`;
  const carregar = async () => {
    const qs = new URLSearchParams({ q: $('#q').value, status: $('#fs').value, plano_id: $('#fp').value });
    const lista = await api('/clientes?' + qs);
    $('#lista').innerHTML = `<div class="muted small" style="margin-bottom:8px">${lista.length} clientes</div>` + tabela(lista, [
      { t: 'Nome', f: (c) => `<b>${esc(c.nome)}</b><div class="muted small">${esc(c.login_pppoe || '')}</div>` }, { t: 'Contato', f: (c) => esc(c.whatsapp || c.telefone || '—') },
      { t: 'Bairro', k: 'bairro' }, { t: 'Plano', f: (c) => `${esc(c.plano || '—')}<div class="muted small">${brl(c.valor_plano)}</div>` },
      { t: 'Rede', k: 'equipamento' }, { t: 'Status', f: (c) => tag(c.status) }], { onClick: (c) => fichaCliente(c.id) });
  };
  let t; $('#q').oninput = () => { clearTimeout(t); t = setTimeout(carregar, 250); };
  $('#fs').onchange = carregar; $('#fp').onchange = carregar;
  $('#novo').onclick = () => formulario({ titulo: 'Novo cliente', campos: camposCliente(), salvar: async (d) => { await api('/clientes', { method: 'POST', body: d }); toast('Cliente cadastrado'); carregar(); } });
  carregar();
};

async function fichaCliente(id) {
  if (!planosCache.length) await carregarApoio();
  const f = await api(`/clientes/${id}/ficha`);
  const c = f.cliente, r = f.risco;
  const tel = (c.whatsapp || c.telefone || '').replace(/\D/g, '');
  const card = abrirModal(`<div class="cabecalho"><div><h2 style="margin:0">${esc(c.nome)}</h2><div class="muted">${esc(c.endereco || '')} — ${esc(c.bairro || '')}, ${esc(c.cidade || '')}</div></div>${tag(c.status)}</div>
    <div class="grid g4">
      <div class="card kpi"><div class="rotulo">Plano</div><div style="font-weight:600">${esc(c.plano || '—')}</div><div class="sub">${brl(c.valor_plano)} · vence dia ${esc(c.dia_vencimento)}</div></div>
      <div class="card kpi"><div class="rotulo">Rede</div><div style="font-weight:600">${esc(c.equipamento || '—')}</div><div class="sub">${c.status_equipamento ? tag(c.status_equipamento) : ''}</div></div>
      ${r ? `<div class="card kpi ia"><div class="rotulo">Risco (IA)</div><div class="sub">Cancelamento</div>${barraRisco(r.risco_cancelamento)}<div class="sub">Inadimplência</div>${barraRisco(r.risco_inadimplencia)}</div>` : ''}
    </div>
    ${r && r.fatores.length ? `<p class="muted">🧠 ${esc(r.fatores.join(' · '))} → <b>${esc(r.acao_sugerida)}</b></p>` : ''}
    <div class="acoes" style="margin:12px 0">
      <button class="btn" id="ed">✏️ Editar</button><button class="btn" id="os">🛠️ Abrir OS</button>
      ${tel ? `<a class="btn" target="_blank" rel="noopener" href="https://wa.me/${tel.startsWith('55') ? tel : '55' + tel}">💬 WhatsApp</a>` : ''}
    </div>
    <h2>Faturas</h2>${tabela(f.faturas, [{ t: 'Competência', k: 'competencia' }, { t: 'Vencimento', f: (x) => data(x.vencimento) }, { t: 'Valor', f: (x) => brl(x.valor), num: true },
      { t: 'Status', f: (x) => tag(x.status === 'aberta' && x.vencimento < hojeISO() ? 'vencida' : x.status) },
      { t: '', f: (x) => (x.status === 'aberta' ? `<button class="btn small" data-baixa="${x.id}">Dar baixa</button>` : esc(data(x.pago_em))) }])}
    <h2 style="margin-top:16px">Ordens de serviço</h2>${tabela(f.ordens, [{ t: '#', k: 'id' }, { t: 'Tipo', k: 'tipo' }, { t: 'Descrição', k: 'descricao' }, { t: 'Status', f: (o) => tag(o.status) }, { t: 'Data', f: (o) => data(o.criado_em) }])}
    <h2 style="margin-top:16px">Equipamentos / materiais</h2>${tabela(f.equipamentos_comodato, [{ t: 'Produto', k: 'produto' }, { t: 'Tipo', k: 'tipo' }, { t: 'Qtd', k: 'quantidade', num: true }, { t: 'Serial', k: 'serial' }, { t: 'Data', f: (m) => data(m.criado_em) }])}
    <div class="acoes" style="margin-top:16px"><button class="btn" onclick="fecharModal()">Fechar</button></div>`);
  $('#ed', card).onclick = () => formulario({ titulo: 'Editar cliente', campos: camposCliente(), valores: c, salvar: async (d) => { await api('/clientes/' + id, { method: 'PUT', body: d }); toast('Cliente atualizado'); navegar(); } });
  $('#os', card).onclick = () => novaOS({ cliente_id: id });
  card.querySelectorAll('[data-baixa]').forEach((b) => (b.onclick = () => baixaFatura(b.dataset.baixa, () => fichaCliente(id))));
}

function baixaFatura(id, depois) {
  formulario({
    titulo: 'Registrar pagamento', campos: [
      { k: 'valor_pago', t: 'Valor pago (vazio = valor da fatura)', tipo: 'number' }, { k: 'pago_em', t: 'Data', tipo: 'date', padrao: hojeISO() },
      { k: 'forma_pagamento', t: 'Forma', tipo: 'select', opcoes: [['pix', 'PIX'], ['boleto', 'Boleto'], ['cartao', 'Cartão'], ['dinheiro', 'Dinheiro']] }],
    salvar: async (d) => { const r = await api(`/faturas/${id}/baixa`, { method: 'POST', body: d }); toast(r.desbloqueado ? 'Pagamento registrado — cliente desbloqueado ✅' : 'Pagamento registrado'); depois?.(); },
  });
}

// ---------- Rede ----------
paginas.rede = async (el) => {
  const [eqs, saude] = await Promise.all([api('/equipamentos'), api('/ia/rede')]);
  const s = Object.fromEntries(saude.map((x) => [x.id, x]));
  el.innerHTML = `<div class="cabecalho"><div><h1>📡 Rede e monitoramento</h1><div class="muted">Verificação automática a cada minuto · detecção de anomalias por IA</div></div>
    <div class="acoes"><button class="btn" id="verif">🔄 Verificar agora</button><button class="btn primary" id="novo">+ Equipamento</button></div></div>
    <div class="card">${tabela(eqs, [
      { t: 'Equipamento', f: (e) => `<b>${esc(e.nome)}</b><div class="muted small">${esc(e.fabricante || '')} ${esc(e.modelo || '')} · ${esc(e.tipo)}</div>` },
      { t: 'IP', f: (e) => `${esc(e.ip || '—')}${e.porta ? ':' + esc(e.porta) : ''}<div class="muted small">${e.modo_monitor === 'simulado' ? 'simulado (demo)' : e.modo_monitor === 'mikrotik' ? 'MikroTik API' : 'TCP'}</div>` },
      { t: 'Local', k: 'local' }, { t: 'Status', f: (e) => tag(e.status) },
      { t: 'Latência', f: (e) => (e.ultima_latencia_ms != null ? num(e.ultima_latencia_ms, 1) + ' ms' : '—'), num: true },
      { t: 'Disp. 24h', f: (e) => (s[e.id]?.disponibilidade_24h != null ? s[e.id].disponibilidade_24h + '%' : '—'), num: true },
      { t: 'Clientes', k: 'clientes', num: true },
      { t: 'IA', f: (e) => (s[e.id]?.anomalias?.length ? `<span class="tag aviso">⚠ ${esc(s[e.id].anomalias[0])}</span>` : '') }], { onClick: (e) => detalheEquip(e) })}</div>`;
  $('#verif').onclick = async (e) => { e.target.disabled = true; await acao(() => api('/monitoramento/verificar', { method: 'POST' }), 'Verificação concluída'); navegar(); };
  $('#novo').onclick = () => formEquip({});
};
const formEquip = (v) => formulario({
  titulo: v.id ? 'Editar equipamento' : 'Novo equipamento', valores: v, campos: [
    { k: 'nome', t: 'Nome', req: true }, { k: 'tipo', t: 'Tipo', tipo: 'select', opcoes: ['olt', 'concentrador', 'roteador', 'switch', 'radio', 'servidor'].map((x) => [x, x]) },
    { k: 'fabricante', t: 'Fabricante' }, { k: 'modelo', t: 'Modelo' }, { k: 'ip', t: 'IP / host de gerência' },
    { k: 'porta', t: 'Porta para teste (22, 80, 443, 8291…)', tipo: 'number', padrao: 22 }, { k: 'local', t: 'Local / POP' },
    { k: 'modo_monitor', t: 'Monitoramento', tipo: 'select', opcoes: [['tcp', 'TCP real'], ['mikrotik', 'MikroTik (API) — assistente virtual'], ['simulado', 'Simulado (demonstração)']] },
    { k: 'monitorar', t: 'Monitorar', tipo: 'select', opcoes: [[1, 'Sim'], [0, 'Não']] },
    { k: 'api_usuario', t: 'MikroTik: usuário da API' }, { k: 'api_senha', t: 'MikroTik: senha da API', tipo: 'password' },
    { k: 'api_porta', t: 'MikroTik: porta da API (8728, ou 8729 com TLS)', tipo: 'number', padrao: 8728 },
    { k: 'api_tls', t: 'MikroTik: usar API-SSL (TLS)', tipo: 'select', opcoes: [[0, 'Não'], [1, 'Sim']] }],
  extra: '<p class="muted small">MikroTik: ative o serviço <b>api</b> (IP › Services) e crie um usuário num grupo com as políticas <b>read, api, test</b> (e <b>write</b> se quiser que o assistente reconecte/bloqueie clientes). Libere a porta só para o IP deste servidor.</p>',
  salvar: async (d) => { await api('/equipamentos' + (v.id ? '/' + v.id : ''), { method: v.id ? 'PUT' : 'POST', body: d }); toast('Equipamento salvo'); navegar(); },
});
async function detalheEquip(e) {
  const m = await api(`/monitoramento/metricas/${e.id}?horas=24`);
  const pts = m.map((x) => ({ v: x.latencia_ms, off: !x.online, t: dataHora(x.coletado_em) }));
  const card = abrirModal(`<div class="cabecalho"><div><h2 style="margin:0">${esc(e.nome)}</h2><div class="muted">${esc(e.ip || '')} · ${esc(e.local || '')}</div></div>${tag(e.status)}</div>
    <h2>Latência — últimas 24h</h2>${graficoLinha(pts)}
    <div class="acoes" style="margin-top:14px"><button class="btn" id="ed">✏️ Editar</button><button class="btn" id="vf">🔄 Testar agora</button>
    <a class="btn" href="#/comunicacao" id="avisar">📣 Avisar clientes desta região</a><button class="btn" onclick="fecharModal()">Fechar</button></div>`);
  $('#ed', card).onclick = () => formEquip(e);
  $('#vf', card).onclick = async () => { const r = await acao(() => api('/monitoramento/verificar/' + e.id, { method: 'POST' })); toast(`${e.nome}: ${r.status}${r.latencia ? ' · ' + num(r.latencia, 1) + ' ms' : ''}`); };
  $('#avisar', card).onclick = () => { sessionStorage.setItem('filtroCom', JSON.stringify({ equipamento_id: e.id, objetivo: `avisar sobre instabilidade na rede (${e.nome})` })); fecharModal(); };
}

// ---------- Ordens de serviço ----------
async function novaOS(valores = {}) {
  const clientes = await api('/clientes?limite=2000');
  formulario({
    titulo: 'Nova ordem de serviço', valores, campos: [
      { k: 'cliente_id', t: 'Cliente', tipo: 'select', opcoes: [['', '— sem cliente (rede) —'], ...clientes.map((c) => [c.id, c.nome])], full: true },
      { k: 'tipo', t: 'Tipo', tipo: 'select', opcoes: ['reparo', 'instalacao', 'retirada', 'mudanca_endereco', 'upgrade', 'visita'].map((x) => [x, x.replace('_', ' ')]) },
      { k: 'prioridade', t: 'Prioridade', tipo: 'select', opcoes: ['normal', 'baixa', 'alta', 'urgente'].map((x) => [x, x]) },
      { k: 'tecnico', t: 'Técnico' }, { k: 'agendada_para', t: 'Agendada para', tipo: 'datetime-local' },
      { k: 'descricao', t: 'Descrição do problema / serviço', tipo: 'textarea', full: true, req: true }],
    salvar: async (d) => { const r = await api('/ordens', { method: 'POST', body: d }); toast(`OS #${r.id} aberta`); if (location.hash.startsWith('#/ordens')) navegar(); },
  });
}
paginas.ordens = async (el) => {
  const [lista, prio] = await Promise.all([api('/ordens?limite=300'), api('/ia/ordens')]);
  const score = Object.fromEntries(prio.map((p) => [p.id, p.score_prioridade]));
  el.innerHTML = `<div class="cabecalho"><div><h1>🛠️ Ordens de serviço</h1><div class="muted">Instalações, reparos e retiradas · prioridade calculada pela IA</div></div>
    <div class="acoes"><button class="btn primary" id="nova">+ Nova OS</button></div></div>
    <div class="filtros"><select id="fs"><option value="">Todas</option>${['aberta', 'agendada', 'em_andamento', 'concluida', 'cancelada'].map((s) => `<option>${s}</option>`).join('')}</select></div>
    <div class="card" id="lista"></div>`;
  const render = () => {
    const f = $('#fs').value;
    const l = lista.filter((o) => !f || o.status === f).sort((a, b) => (score[b.id] ?? -1) - (score[a.id] ?? -1));
    $('#lista').innerHTML = tabela(l, [
      { t: '#', k: 'id' }, { t: 'Prioridade IA', f: (o) => (score[o.id] != null ? barraRisco(score[o.id]) : '—') },
      { t: 'Cliente', f: (o) => `${esc(o.cliente || '—')}<div class="muted small">${esc(o.bairro || '')}</div>` }, { t: 'Tipo', k: 'tipo' },
      { t: 'Descrição', k: 'descricao' }, { t: 'Técnico', k: 'tecnico' }, { t: 'Status', f: (o) => tag(o.status) }, { t: 'Aberta', f: (o) => data(o.criado_em) }], { onClick: (o) => detalheOS(o.id) });
  };
  $('#fs').onchange = render; $('#nova').onclick = () => novaOS(); render();
};
async function detalheOS(id) {
  const o = await api('/ordens/' + id);
  const card = abrirModal(`<h2>OS #${o.id} — ${esc(o.tipo)} ${tag(o.status)} ${tag(o.prioridade)}</h2><p>${esc(o.descricao)}</p>
    <p class="muted">Técnico: ${esc(o.tecnico || '—')} · aberta ${dataHora(o.criado_em)}${o.solucao ? ' · Solução: ' + esc(o.solucao) : ''}</p>
    <div class="card ia" id="diag"><button class="btn small" id="bdiag">🧠 Diagnóstico assistido por IA</button></div>
    <div class="acoes" style="margin-top:14px">
      ${o.status !== 'concluida' ? `<select id="st" style="width:auto">${['aberta', 'agendada', 'em_andamento', 'cancelada'].map((s) => `<option ${s === o.status ? 'selected' : ''}>${s}</option>`).join('')}</select>
      <button class="btn" id="salvarst">Atualizar status</button><button class="btn primary" id="concluir">✔ Concluir</button>` : ''}
      <button class="btn" onclick="fecharModal()">Fechar</button></div>`);
  $('#bdiag', card).onclick = async (e) => { e.target.disabled = true; e.target.textContent = 'Analisando…'; const r = await acao(() => api('/ia/diagnostico/' + id, { method: 'POST' })); $('#diag', card).innerHTML = md(r.texto); };
  if ($('#salvarst', card)) $('#salvarst', card).onclick = async () => { await acao(() => api('/ordens/' + id, { method: 'PUT', body: { status: $('#st', card).value } }), 'Status atualizado'); fecharModal(); navegar(); };
  if ($('#concluir', card)) $('#concluir', card).onclick = () => concluirOS(o);
}
async function concluirOS(o) {
  const produtos = await api('/produtos');
  const linhaMat = () => `<div class="form-grid mat" style="margin:4px 0"><select name="mp"><option value="">— material —</option>${produtos.map((p) => `<option value="${p.id}">${esc(p.nome)} (saldo ${num(p.estoque_atual)})</option>`).join('')}</select>
    <input name="mq" type="number" step="any" placeholder="Quantidade"><select name="mt"><option value="saida">Consumo</option><option value="comodato">Comodato (fica no cliente)</option></select><input name="ms" placeholder="Serial (opcional)"></div>`;
  const card = formulario({
    titulo: `Concluir OS #${o.id}`, campos: [{ k: 'solucao', t: 'Solução aplicada', tipo: 'textarea', full: true, req: true }],
    extra: `<h2>Materiais utilizados (baixa automática no estoque)</h2><div id="mats">${linhaMat()}</div><button type="button" class="btn small" id="maismat">+ material</button><br><br>`,
    salvar: async (d) => {
      const materiais = [...document.querySelectorAll('#mats .mat')].map((m) => ({ produto_id: m.querySelector('[name=mp]').value, quantidade: m.querySelector('[name=mq]').value, tipo: m.querySelector('[name=mt]').value, serial: m.querySelector('[name=ms]').value })).filter((m) => m.produto_id && m.quantidade);
      await api(`/ordens/${o.id}/concluir`, { method: 'POST', body: { solucao: d.solucao, materiais } });
      toast('OS concluída e estoque atualizado'); navegar();
    },
  });
  $('#maismat', card).onclick = () => $('#mats', card).insertAdjacentHTML('beforeend', linhaMat());
}

// ---------- Estoque ----------
paginas.estoque = async (el) => {
  const [prods, prev, movs] = await Promise.all([api('/produtos'), api('/ia/estoque'), api('/movimentacoes')]);
  const pv = Object.fromEntries(prev.map((p) => [p.id, p]));
  const valorTotal = prods.reduce((a, p) => a + p.estoque_atual * p.custo_medio, 0);
  el.innerHTML = `<div class="cabecalho"><div><h1>📦 Estoque</h1><div class="muted">Entradas, saídas, comodato e previsão de compra · valor em estoque ${brl(valorTotal)}</div></div>
    <div class="acoes"><button class="btn primary" id="mov">⇄ Movimentar</button><button class="btn" id="novo">+ Produto</button></div></div>
    <div class="card">${tabela(prods, [
      { t: 'Produto', f: (p) => `<b>${esc(p.nome)}</b><div class="muted small">${esc(p.sku || '')} · ${esc(p.categoria || '')}</div>` },
      { t: 'Saldo', f: (p) => `${num(p.estoque_atual, 2)} ${esc(p.unidade)}`, num: true }, { t: 'Mínimo', k: 'estoque_minimo', num: true },
      { t: 'Custo médio', f: (p) => brl(p.custo_medio), num: true },
      { t: 'Consumo/dia', f: (p) => num(pv[p.id]?.consumo_medio_dia, 2), num: true },
      { t: 'Acaba em', f: (p) => (pv[p.id]?.dias_ate_zerar != null ? pv[p.id].dias_ate_zerar + ' dias' : '—'), num: true },
      { t: 'Compra sugerida', f: (p) => (pv[p.id]?.compra_sugerida ? num(pv[p.id].compra_sugerida) : '—'), num: true },
      { t: '', f: (p) => tag(pv[p.id]?.situacao || 'ok') }], { onClick: (p) => formProduto(p) })}</div>
    <div class="card" style="margin-top:14px"><h2>Últimas movimentações</h2>${tabela(movs.slice(0, 60), [
      { t: 'Data', f: (m) => dataHora(m.criado_em) }, { t: 'Tipo', f: (m) => tag(m.tipo) }, { t: 'Produto', k: 'produto' },
      { t: 'Qtd', f: (m) => `${num(m.quantidade, 2)} ${esc(m.unidade)}`, num: true }, { t: 'Cliente / fornecedor', f: (m) => esc(m.cliente || m.fornecedor || '—') },
      { t: 'Responsável', k: 'responsavel' }, { t: 'Obs.', f: (m) => esc([m.serial && 'S/N ' + m.serial, m.nota_fiscal, m.observacao].filter(Boolean).join(' · ') || '—') }])}</div>`;
  $('#novo').onclick = () => formProduto({});
  $('#mov').onclick = async () => {
    const clientes = await api('/clientes?limite=2000');
    formulario({
      titulo: 'Movimentar estoque', campos: [
        { k: 'tipo', t: 'Tipo', tipo: 'select', opcoes: [['entrada', 'Entrada (compra)'], ['saida', 'Saída (consumo)'], ['comodato', 'Comodato (para cliente)'], ['devolucao', 'Devolução (retorno do cliente)'], ['ajuste', 'Ajuste de inventário (+/-)']] },
        { k: 'produto_id', t: 'Produto', tipo: 'select', opcoes: prods.map((p) => [p.id, `${p.nome} (saldo ${num(p.estoque_atual)})`]) },
        { k: 'quantidade', t: 'Quantidade', tipo: 'number', req: true }, { k: 'custo_unitario', t: 'Custo unitário (entradas)', tipo: 'number' },
        { k: 'serial', t: 'Serial / MAC' }, { k: 'cliente_id', t: 'Cliente', tipo: 'select', opcoes: [['', '—'], ...clientes.map((c) => [c.id, c.nome])] },
        { k: 'fornecedor', t: 'Fornecedor' }, { k: 'nota_fiscal', t: 'Nota fiscal' }, { k: 'responsavel', t: 'Responsável / técnico' },
        { k: 'observacao', t: 'Observação', full: true }],
      salvar: async (d) => { const r = await api('/movimentacoes', { method: 'POST', body: d }); toast(`Movimentação registrada · novo saldo ${num(r.estoque_atual, 2)}`); navegar(); atualizarBadge(); },
    });
  };
};
const formProduto = (v) => formulario({
  titulo: v.id ? 'Editar produto' : 'Novo produto', valores: v, campos: [
    { k: 'nome', t: 'Nome', req: true, full: true }, { k: 'categoria', t: 'Categoria', tipo: 'select', opcoes: ['onu', 'roteador', 'cabo', 'conector', 'ferramenta', 'outros'].map((x) => [x, x]) },
    { k: 'unidade', t: 'Unidade', padrao: 'un' }, { k: 'sku', t: 'SKU / código' }, { k: 'estoque_minimo', t: 'Estoque mínimo', tipo: 'number' },
    { k: 'custo_medio', t: 'Custo médio', tipo: 'number' }, { k: 'controla_serial', t: 'Controla serial', tipo: 'select', opcoes: [[0, 'Não'], [1, 'Sim']] }],
  salvar: async (d) => { await api('/produtos' + (v.id ? '/' + v.id : ''), { method: v.id ? 'PUT' : 'POST', body: d }); toast('Produto salvo'); navegar(); },
});

// ---------- Financeiro ----------
paginas.financeiro = async (el) => {
  const r = await api('/financeiro/resumo');
  el.innerHTML = `<div class="cabecalho"><div><h1>💰 Financeiro</h1><div class="muted">Faturamento, recebimentos, despesas e inadimplência</div></div>
    <div class="acoes"><button class="btn" id="gerar">📄 Gerar faturas do mês</button><button class="btn" id="bloq">⛔ Bloqueio automático</button><button class="btn" id="desp">+ Despesa</button></div></div>
    <div class="grid g4">
      <div class="card kpi"><div class="rotulo">MRR</div><div class="valor">${brl(r.mrr)}</div><div class="sub">${r.clientes_pagantes} clientes</div></div>
      <div class="card kpi"><div class="rotulo">Vencido</div><div class="valor">${brl(r.vencido.total)}</div><div class="sub">${r.vencido.qtd} faturas</div></div>
      <div class="card kpi"><div class="rotulo">A vencer</div><div class="valor">${brl(r.a_vencer.total)}</div><div class="sub">${r.a_vencer.qtd} faturas</div></div>
      <div class="card kpi"><div class="rotulo">Despesas pendentes</div><div class="valor">${brl(r.despesas_pendentes.total)}</div><div class="sub">${r.despesas_pendentes.qtd} contas</div></div>
    </div>
    <div class="card" style="margin-top:14px"><h2>Fluxo de caixa</h2>${graficoBarras(r.serie.map((s) => s.competencia.slice(5) + '/' + s.competencia.slice(2, 4)), [
      { nome: 'Recebido', cor: 'var(--series-1)', valores: r.serie.map((s) => s.recebido) }, { nome: 'Despesas', cor: 'var(--series-2)', valores: r.serie.map((s) => s.despesas) }])}
      ${tabela(r.serie, [{ t: 'Mês', k: 'competencia' }, { t: 'Faturado', f: (s) => brl(s.faturado), num: true }, { t: 'Recebido', f: (s) => brl(s.recebido), num: true }, { t: 'Despesas', f: (s) => brl(s.despesas), num: true }, { t: 'Saldo', f: (s) => `<b style="color:${s.saldo < 0 ? 'var(--critico)' : 'inherit'}">${brl(s.saldo)}</b>`, num: true }])}</div>
    <div class="card" style="margin-top:14px"><h2>Faturas</h2>
      <div class="filtros"><select id="fst"><option value="vencida">Vencidas</option><option value="aberta">Em aberto</option><option value="paga">Pagas</option><option value="">Todas</option></select><input id="fq" placeholder="Cliente"><input id="fc" type="month"></div>
      <div id="fat"></div></div>
    <div class="card" style="margin-top:14px"><h2>Despesas</h2><div id="desps"></div></div>`;
  const carregarFat = async () => {
    const l = await api('/faturas?' + new URLSearchParams({ status: $('#fst').value, q: $('#fq').value, competencia: $('#fc').value }));
    $('#fat').innerHTML = `<div class="muted small">${l.length} faturas · total ${brl(l.reduce((a, f) => a + f.valor, 0))}</div>` + tabela(l, [
      { t: 'Cliente', k: 'cliente' }, { t: 'Competência', k: 'competencia' }, { t: 'Vencimento', f: (f) => data(f.vencimento) }, { t: 'Valor', f: (f) => brl(f.valor), num: true },
      { t: 'Status', f: (f) => tag(f.status === 'aberta' && f.vencimento < hojeISO() ? 'vencida' : f.status) },
      { t: '', f: (f) => (f.status === 'aberta' ? `<button class="btn small" data-b="${f.id}">Baixa</button> ${(f.whatsapp || f.telefone) ? `<a class="btn small" target="_blank" rel="noopener" href="https://wa.me/55${esc((f.whatsapp || f.telefone).replace(/\D/g, ''))}?text=${encodeURIComponent(`Olá ${f.cliente.split(' ')[0]}! Sua fatura de ${brl(f.valor)} (venc. ${data(f.vencimento)}) está em aberto. Posso enviar o PIX?`)}">Cobrar</a>` : ''}` : esc(f.forma_pagamento || '')) }]);
    $('#fat').querySelectorAll('[data-b]').forEach((b) => (b.onclick = () => baixaFatura(b.dataset.b, carregarFat)));
  };
  const carregarDesp = async () => {
    const l = await api('/despesas?limite=60');
    $('#desps').innerHTML = tabela(l, [{ t: 'Descrição', k: 'descricao' }, { t: 'Categoria', k: 'categoria' }, { t: 'Vencimento', f: (d) => data(d.vencimento) }, { t: 'Valor', f: (d) => brl(d.valor), num: true },
      { t: '', f: (d) => (d.pago ? tag('paga') : `<button class="btn small" data-p="${d.id}">Pagar</button>`) }]);
    $('#desps').querySelectorAll('[data-p]').forEach((b) => (b.onclick = async () => { await acao(() => api(`/despesas/${b.dataset.p}/pagar`, { method: 'POST' }), 'Despesa paga'); carregarDesp(); }));
  };
  ['fst', 'fc'].forEach((i) => ($('#' + i).onchange = carregarFat));
  let t; $('#fq').oninput = () => { clearTimeout(t); t = setTimeout(carregarFat, 250); };
  $('#gerar').onclick = () => formulario({ titulo: 'Gerar faturas', campos: [{ k: 'competencia', t: 'Competência', tipo: 'month', padrao: hojeISO().slice(0, 7) }],
    salvar: async (d) => { const x = await api('/faturas/gerar', { method: 'POST', body: d }); toast(`${x.criadas} faturas geradas (${x.ignoradas} já existiam)`); navegar(); } });
  $('#bloq').onclick = () => formulario({ titulo: 'Bloqueio automático de inadimplentes', campos: [{ k: 'dias', t: 'Bloquear clientes com fatura vencida há mais de (dias)', tipo: 'number', padrao: 15 }],
    salvar: async (d) => { const x = await api('/financeiro/bloqueio-automatico', { method: 'POST', body: d }); toast(`${x.bloqueados} clientes bloqueados`); } });
  $('#desp').onclick = () => formulario({ titulo: 'Nova despesa', campos: [{ k: 'descricao', t: 'Descrição', req: true, full: true },
    { k: 'categoria', t: 'Categoria', tipo: 'select', opcoes: ['link', 'energia', 'folha', 'material', 'aluguel', 'impostos', 'outros'].map((x) => [x, x]) },
    { k: 'valor', t: 'Valor', tipo: 'number', req: true }, { k: 'vencimento', t: 'Vencimento', tipo: 'date', padrao: hojeISO() }],
    salvar: async (d) => { await api('/despesas', { method: 'POST', body: d }); toast('Despesa cadastrada'); carregarDesp(); } });
  carregarFat(); carregarDesp();
};

// ---------- Comunicação ----------
paginas.comunicacao = async (el) => {
  await carregarApoio();
  const pre = JSON.parse(sessionStorage.getItem('filtroCom') || 'null'); sessionStorage.removeItem('filtroCom');
  const camps = await api('/campanhas');
  el.innerHTML = `<div class="cabecalho"><div><h1>📣 Comunicação com clientes</h1><div class="muted">Lista de contatos segmentada, mensagens personalizadas e campanhas por WhatsApp, SMS ou e-mail</div></div></div>
    <div class="card"><h2>1. Segmentar contatos</h2>
      <div class="filtros"><select id="cs"><option value="">Qualquer status</option>${['ativo', 'bloqueado', 'suspenso', 'cancelado', 'prospecto'].map((s) => `<option>${s}</option>`).join('')}</select>
        <input id="cb" placeholder="Bairro"><select id="cp"><option value="">Qualquer plano</option>${planosCache.map((p) => `<option value="${p.id}">${esc(p.nome)}</option>`).join('')}</select>
        <select id="ce"><option value="">Qualquer equipamento</option>${equipCache.map((e) => `<option value="${e.id}" ${pre?.equipamento_id == e.id ? 'selected' : ''}>${esc(e.nome)}</option>`).join('')}</select>
        <select id="ci"><option value="">Adimplentes e inadimplentes</option><option value="1">Só inadimplentes</option></select>
        <button class="btn" id="csv">⬇ Exportar CSV</button></div>
      <div id="contatos"></div></div>
    <div class="card" style="margin-top:14px"><h2>2. Mensagem</h2>
      <div class="filtros"><input id="obj" style="flex:1" placeholder="Objetivo (ex.: avisar manutenção no sábado às 2h)" value="${esc(pre?.objetivo || '')}"><select id="canal"><option value="whatsapp">WhatsApp</option><option value="sms">SMS</option><option value="email">E-mail</option></select>
        <button class="btn" id="gerarmsg">🧠 Escrever com IA</button></div>
      <textarea id="msg" placeholder="Olá {nome}! …"></textarea>
      <div class="muted small">Variáveis: {nome} {nome_completo} {plano} {valor_plano} {valor_em_atraso} {vencimento} {bairro}</div>
      <div id="previa" style="margin-top:10px"></div>
      <div class="acoes" style="margin-top:10px"><input id="tit" placeholder="Título da campanha" style="max-width:320px"><button class="btn primary" id="salvar">Salvar campanha</button></div></div>
    <div class="card" style="margin-top:14px"><h2>3. Campanhas</h2><div id="camps"></div></div>`;
  const filtro = () => ({ status: $('#cs').value, bairro: $('#cb').value, plano_id: $('#cp').value, equipamento_id: $('#ce').value, inadimplente: $('#ci').value });
  const carregar = async () => {
    const l = await api('/contatos?' + new URLSearchParams(filtro()));
    $('#contatos').innerHTML = `<div class="muted small" style="margin-bottom:6px"><b>${l.length}</b> contatos (somente quem aceita comunicação — LGPD)</div>` +
      tabela(l.slice(0, 50), [{ t: 'Nome', k: 'nome' }, { t: 'WhatsApp', f: (c) => esc(c.whatsapp || c.telefone || '—') }, { t: 'E-mail', k: 'email' }, { t: 'Bairro', k: 'bairro' }, { t: 'Plano', k: 'plano' }, { t: 'Em atraso', f: (c) => (c.valor_em_atraso ? brl(c.valor_em_atraso) : '—'), num: true }, { t: 'Status', f: (c) => tag(c.status) }]) +
      (l.length > 50 ? `<div class="muted small">… e mais ${l.length - 50}</div>` : '');
    previa();
  };
  const previa = async () => {
    if (!$('#msg').value.trim()) { $('#previa').innerHTML = ''; return; }
    const p = await api('/contatos/previa', { method: 'POST', body: { filtro: filtro(), mensagem: $('#msg').value } });
    $('#previa').innerHTML = `<div class="muted small">Prévia (${p.total} destinatários):</div>` + p.exemplos.map((e) => `<div class="msg bot" style="max-width:100%;margin-top:6px"><b>${esc(e.nome)}:</b> ${esc(e.mensagem)}</div>`).join('');
  };
  ['cs', 'cp', 'ce', 'ci'].forEach((i) => ($('#' + i).onchange = carregar));
  let t; $('#cb').oninput = () => { clearTimeout(t); t = setTimeout(carregar, 300); };
  let t2; $('#msg').oninput = () => { clearTimeout(t2); t2 = setTimeout(previa, 400); };
  $('#csv').onclick = async () => {
    const r = await fetch('/api/contatos?' + new URLSearchParams({ ...filtro(), formato: 'csv' }), { headers: { Authorization: 'Bearer ' + token } });
    const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = 'contatos.csv'; a.click();
  };
  $('#gerarmsg').onclick = async (e) => {
    e.target.disabled = true; e.target.textContent = 'Escrevendo…';
    try {
      const publico = [$('#cs').value && 'status ' + $('#cs').value, $('#cb').value && 'bairro ' + $('#cb').value, $('#ci').value && 'clientes inadimplentes', $('#ce').selectedOptions[0]?.value && 'clientes ligados ao ' + $('#ce').selectedOptions[0].text].filter(Boolean).join(', ');
      const r = await acao(() => api('/ia/mensagem', { method: 'POST', body: { objetivo: $('#obj').value || 'comunicado geral', publico, canal: $('#canal').value } }));
      $('#msg').value = r.mensagem; if (!$('#tit').value) $('#tit').value = $('#obj').value.slice(0, 60); previa();
    } finally { e.target.disabled = false; e.target.textContent = '🧠 Escrever com IA'; }
  };
  $('#salvar').onclick = async () => {
    if (!$('#msg').value.trim()) return toast('Escreva a mensagem', true);
    await acao(() => api('/campanhas', { method: 'POST', body: { titulo: $('#tit').value || 'Campanha', canal: $('#canal').value, mensagem: $('#msg').value, filtro: JSON.stringify(filtro()) } }), 'Campanha salva como rascunho');
    navegar();
  };
  $('#camps').innerHTML = tabela(camps, [{ t: 'Título', k: 'titulo' }, { t: 'Canal', k: 'canal' }, { t: 'Mensagem', f: (c) => esc(c.mensagem.slice(0, 90)) + (c.mensagem.length > 90 ? '…' : '') },
    { t: 'Status', f: (c) => tag(c.status) }, { t: 'Destinatários', k: 'total_destinatarios', num: true },
    { t: '', f: (c) => (c.status === 'rascunho' ? `<button class="btn small primary" data-env="${c.id}">Enviar</button>` : `<button class="btn small" data-ver="${c.id}">Ver envios</button>`) }], { vazio: 'Nenhuma campanha ainda.' });
  $('#camps').querySelectorAll('[data-env]').forEach((b) => (b.onclick = async () => {
    if (!confirm('Disparar esta campanha para todos os contatos do filtro?')) return;
    const r = await acao(() => api(`/campanhas/${b.dataset.env}/enviar`, { method: 'POST' }));
    toast(r.integracao_ativa ? `${r.total} mensagens enviadas pela integração` : `${r.total} mensagens preparadas — envie pelos links de WhatsApp`);
    verEnvios(b.dataset.env);
  }));
  $('#camps').querySelectorAll('[data-ver]').forEach((b) => (b.onclick = () => verEnvios(b.dataset.ver)));
  carregar();
};
async function verEnvios(id) {
  const l = await api(`/campanhas/${id}/envios`);
  const card = abrirModal(`<h2>Envios da campanha</h2><p class="muted small">Sem integração de API configurada, clique em “Abrir” para enviar cada mensagem pelo WhatsApp Web/App e depois marque como enviada.</p>` +
    tabela(l, [{ t: 'Cliente', k: 'cliente' }, { t: 'Destino', k: 'destino' }, { t: 'Status', f: (e) => tag(e.status) },
      { t: '', f: (e) => `<a class="btn small" target="_blank" rel="noopener" href="${esc(e.link)}" data-m="${e.id}">Abrir</a>` }]) + `<div class="acoes" style="margin-top:12px"><button class="btn" onclick="fecharModal()">Fechar</button></div>`);
  card.querySelectorAll('[data-m]').forEach((a) => a.addEventListener('click', () => { api(`/comunicacoes/${a.dataset.m}/marcar-enviado`, { method: 'POST' }); a.closest('tr').querySelector('.tag').outerHTML = tag('enviado'); }));
}

// ---------- Alertas ----------
paginas.alertas = async (el) => {
  const l = await api('/alertas');
  el.innerHTML = `<div class="cabecalho"><div><h1>🔔 Alertas</h1><div class="muted">Rede, estoque, financeiro e previsões da IA</div></div></div><div class="card">${tabela(l, [
    { t: 'Severidade', f: (a) => tag(a.severidade) }, { t: 'Origem', k: 'origem' }, { t: 'Alerta', f: (a) => `<b>${esc(a.titulo)}</b><div class="muted small">${esc(a.detalhe)}</div>` },
    { t: 'Quando', f: (a) => dataHora(a.criado_em) }, { t: '', f: (a) => `<button class="btn small" data-r="${a.id}">Resolver</button>` }], { vazio: 'Nenhum alerta ativo 🎉' })}</div>`;
  el.querySelectorAll('[data-r]').forEach((b) => (b.onclick = async () => { await api(`/alertas/${b.dataset.r}/resolver`, { method: 'POST' }); navegar(); atualizarBadge(); }));
};

// ---------- Planos ----------
paginas.planos = async (el) => {
  const l = await api('/planos');
  const form = (v) => formulario({ titulo: v.id ? 'Editar plano' : 'Novo plano', valores: v, campos: [
    { k: 'nome', t: 'Nome', req: true }, { k: 'download_mbps', t: 'Download (Mbps)', tipo: 'number' }, { k: 'upload_mbps', t: 'Upload (Mbps)', tipo: 'number' },
    { k: 'valor', t: 'Valor mensal', tipo: 'number' }, { k: 'tecnologia', t: 'Tecnologia', tipo: 'select', opcoes: [['FTTH', 'FTTH'], ['Rádio', 'Rádio'], ['Cabo', 'Cabo']] },
    { k: 'ativo', t: 'Ativo', tipo: 'select', opcoes: [[1, 'Sim'], [0, 'Não']] }],
    salvar: async (d) => { await api('/planos' + (v.id ? '/' + v.id : ''), { method: v.id ? 'PUT' : 'POST', body: d }); toast('Plano salvo'); navegar(); } });
  el.innerHTML = `<div class="cabecalho"><div><h1>📶 Planos</h1></div><button class="btn primary" id="novo">+ Plano</button></div><div class="card">${tabela(l, [
    { t: 'Nome', k: 'nome' }, { t: 'Velocidade', f: (p) => `${p.download_mbps}/${p.upload_mbps} Mbps` }, { t: 'Tecnologia', k: 'tecnologia' }, { t: 'Valor', f: (p) => brl(p.valor), num: true }, { t: 'Ativo', f: (p) => (p.ativo ? 'Sim' : 'Não') }], { onClick: form })}</div>`;
  $('#novo').onclick = () => form({});
};

// ---------- Configurações ----------
paginas.config = async (el) => {
  const admin = usuario.perfil === 'admin';
  const [us, aud] = admin ? await Promise.all([api('/usuarios'), api('/auditoria')]) : [[], []];
  el.innerHTML = `<div class="cabecalho"><div><h1>⚙️ Configurações</h1></div></div>
    <div class="grid g2"><div class="card"><h2>Minha conta</h2><p>${esc(usuario.nome)} · ${esc(usuario.email)} · ${tag(usuario.perfil)}</p><button class="btn" id="senha">Trocar senha</button>
      <h2 style="margin-top:18px">Inteligência artificial</h2><p>${usuario.ia_configurada ? '✅ Claude conectado — Copiloto, briefing, mensagens e diagnósticos usam IA generativa.' : '⚠️ IA generativa desativada. Defina a variável <code>ANTHROPIC_API_KEY</code> no servidor e reinicie. O motor preditivo local continua ativo.'}</p></div>
    ${admin ? `<div class="card"><h2>Usuários</h2>${tabela(us, [{ t: 'Nome', k: 'nome' }, { t: 'E-mail', k: 'email' }, { t: 'Perfil', f: (u) => tag(u.perfil) }, { t: '', f: (u) => (u.id !== usuario.id ? `<button class="btn small perigo" data-del="${u.id}">Excluir</button>` : '') }])}<button class="btn" id="novou" style="margin-top:10px">+ Usuário</button></div>` : ''}</div>
    ${admin ? `<div class="card" style="margin-top:14px"><h2>Auditoria (quem fez o quê)</h2>${tabela(aud.slice(0, 150), [{ t: 'Quando', f: (a) => dataHora(a.criado_em) }, { t: 'Usuário', k: 'usuario' }, { t: 'Ação', k: 'acao' }, { t: 'Entidade', f: (a) => `${esc(a.entidade)} ${a.entidade_id ? '#' + a.entidade_id : ''}` }, { t: 'Detalhe', f: (a) => esc((a.detalhe || '').slice(0, 120)) }])}</div>` : ''}`;
  $('#senha').onclick = () => formulario({ titulo: 'Trocar senha', campos: [{ k: 'senha', t: 'Nova senha (mín. 8)', tipo: 'password', req: true }], salvar: async (d) => { await api('/usuarios/senha', { method: 'POST', body: d }); toast('Senha alterada'); } });
  if (admin) {
    $('#novou').onclick = () => formulario({ titulo: 'Novo usuário', campos: [{ k: 'nome', t: 'Nome', req: true }, { k: 'email', t: 'E-mail', tipo: 'email', req: true }, { k: 'senha', t: 'Senha (mín. 8)', tipo: 'password', req: true },
      { k: 'perfil', t: 'Perfil', tipo: 'select', opcoes: [['operador', 'Operador / atendimento'], ['tecnico', 'Técnico'], ['financeiro', 'Financeiro'], ['admin', 'Administrador']] }],
      salvar: async (d) => { await api('/usuarios', { method: 'POST', body: d }); toast('Usuário criado'); navegar(); } });
    el.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => { if (confirm('Excluir usuário?')) { await acao(() => api('/usuarios/' + b.dataset.del, { method: 'DELETE' })); navegar(); } }));
  }
};

// ====================== Login / inicialização ======================
function sair() {
  if (token) fetch('/api/logout', { method: 'POST', headers: { Authorization: 'Bearer ' + token } }).catch(() => {});
  token = null; localStorage.removeItem('token');
  $('#app').classList.add('hidden'); $('#login').classList.remove('hidden');
}
$('#btn-sair').onclick = sair;
$('#form-login').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const r = await api('/login', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) });
    token = r.token; localStorage.setItem('token', token); iniciar();
  } catch (err) { $('#login-erro').textContent = err.message; }
});

async function iniciar() {
  if (!token) return sair();
  try { usuario = await api('/me'); } catch { return; }
  $('#login').classList.add('hidden'); $('#app').classList.remove('hidden');
  $('#usuario-nome').textContent = usuario.nome;
  $('#ia-status').textContent = usuario.ia_configurada ? '🟢 IA Claude ativa' : '🟡 IA em modo local';
  atualizarBadge(); setInterval(atualizarBadge, 60_000);
  navegar();
}
iniciar();

// ---------- Assistente virtual (NOC 24h + atendimento WhatsApp) ----------
const PAPEL = { noc: '📡 NOC', atendimento: '💬 Atendimento', financeiro: '💰 Financeiro' };
const dur = (s) => { s = Number(s || 0); const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60); return d ? `${d}d ${h}h` : h ? `${h}h ${m}min` : `${m}min`; };
const corUso = (v, a = 70, b = 90) => (v == null ? 'var(--muted)' : v >= b ? 'var(--critico)' : v >= a ? 'var(--aviso)' : 'var(--ok)');
const medidor = (rot, v, suf, a, b) => `<div><div class="muted small">${rot}</div><b style="font-size:22px;color:${corUso(v, a, b)}">${v == null ? '—' : num(v) + suf}</b></div>`;

paginas.assistente = async (el) => {
  const r = await api('/assistente/resumo');
  const c = r.config;
  const avisos = [c.telegram_token && c.telegram_chat ? 'Telegram' : null, c.whatsapp_dono ? 'WhatsApp' : null].filter(Boolean);
  el.innerHTML = `<div class="cabecalho"><div><h1>🤖 Assistente virtual</h1><div class="muted">Trabalha 24 horas: vigia as RBs MikroTik, abre incidentes, avisa você e os clientes, e atende no WhatsApp.</div></div>
    <div class="acoes"><button class="btn" id="as-sim">💬 Testar atendimento</button>${usuario.perfil === 'admin' ? '<button class="btn" id="as-cfg">⚙️ Configurar</button>' : ''}</div></div>
    <div class="card" style="margin-bottom:14px;display:flex;flex-wrap:wrap;gap:10px">
      ${tag(r.ia ? 'ok' : 'aviso').replace(/>[^<]*</, `>${r.ia ? 'IA Claude ativa' : 'Modo regras (sem chave da IA)'}<`)}
      ${tag(avisos.length ? 'ok' : 'aviso').replace(/>[^<]*</, `>${avisos.length ? 'Avisos para você: ' + avisos.join(' + ') : 'Avisos para você: não configurado'}<`)}
      ${tag(c.whatsapp_url ? 'ok' : 'aviso').replace(/>[^<]*</, `>${c.whatsapp_url ? 'WhatsApp dos clientes conectado' : 'WhatsApp dos clientes: não conectado'}<`)}
      ${tag(c.acoes_rb === '1' ? 'ok' : '').replace(/>[^<]*</, `>${c.acoes_rb === '1' ? 'Pode agir na RB' : 'RB só leitura'}<`)}
      ${tag(c.avisar_clientes_auto === '1' ? 'ok' : '').replace(/>[^<]*</, `>${c.avisar_clientes_auto === '1' ? 'Avisa clientes sozinho' : 'Avisos a clientes: você aprova'}<`)}
    </div>
    <div class="grid g4">
      <div class="card kpi"><div class="rotulo">Incidentes hoje</div><div class="valor">${r.hoje.incidentes}</div><div class="sub">${r.incidentes.filter((i) => i.status === 'aberto').length} abertos agora</div></div>
      <div class="card kpi"><div class="rotulo">Atendimentos hoje</div><div class="valor">${r.hoje.atendimentos}</div><div class="sub">${r.hoje.resolvidos_sem_humano} sem precisar de pessoa</div></div>
      <div class="card kpi"><div class="rotulo">Ações do assistente hoje</div><div class="valor">${r.hoje.acoes}</div><div class="sub">avisos, OS, reconexões…</div></div>
      <div class="card kpi"><div class="rotulo">RBs vigiadas</div><div class="valor">${r.rbs.length}</div><div class="sub">${r.rbs.filter((x) => x.status === 'online').length} online</div></div>
    </div>
    <h2 style="margin-top:18px">📡 RBs MikroTik</h2>
    <div class="grid g2">${r.rbs.map((b) => {
      const u = b.ultima;
      return `<div class="card"><div class="cabecalho" style="margin:0 0 8px"><div><b>${esc(b.nome)}</b><div class="muted small">${esc(b.modelo || '')} · ${esc(b.ip || '')} · ${esc(b.local || '')}${b.modo === 'simulado' ? ' · simulada (demo)' : ''}</div></div>${tag(b.status)}</div>
        ${u ? `<div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin-bottom:8px">
          ${medidor('CPU', u.cpu, '%', 70, 90)}${medidor('Memória', u.mem_pct, '%', 80, 90)}${medidor('Temperatura', u.temperatura, '°C', 65, 75)}
          <div><div class="muted small">Clientes PPPoE</div><b style="font-size:22px">${num(u.pppoe_ativos)}</b></div></div>
          <div class="muted small">Ligada há ${dur(u.uptime_seg)} · leitura ${dataHora(u.coletado_em)}</div>
          <div class="muted small" style="margin-top:6px">Clientes conectados (últimas leituras)</div>
          ${graficoLinha(b.serie.map((s) => ({ v: s.pppoe_ativos, t: dataHora(s.coletado_em) })), { altura: 110, unidade: 'clientes' })}
          <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px">${u.interfaces.map((i) => `<span class="tag ${i.desabilitada ? '' : i.ativa ? 'ok' : 'critico'}" title="${esc(i.comentario)}">${esc(i.nome)}</span>`).join('')}</div>`
        : '<p class="muted">Ainda sem leitura. Confira IP, usuário e senha da API.</p>'}
        <div class="acoes" style="margin-top:10px"><button class="btn small" data-trb="${b.id}">🔄 Ler agora</button><button class="btn small" data-ping="${b.id}">📶 Ping pela RB</button></div></div>`;
    }).join('') || `<div class="card"><p>Nenhuma RB MikroTik cadastrada. Em <a href="#/rede">Rede</a>, cadastre o equipamento com <b>Monitoramento = MikroTik (API)</b>, o IP e o usuário da API.</p></div>`}</div>
    <div class="grid g2" style="margin-top:14px">
      <div class="card"><h2>🚨 Incidentes</h2>${tabela(r.incidentes, [
        { t: 'Situação', f: (i) => tag(i.status === 'aberto' ? i.severidade : 'ok').replace(/>[^<]*</, `>${i.status === 'aberto' ? (i.severidade === 'critico' ? 'crítico' : 'aviso') : 'resolvido'}<`) },
        { t: 'Incidente', f: (i) => `<b>${esc(i.titulo)}</b><div class="muted small">${esc(i.detalhe || '')}</div>` },
        { t: 'Quando', f: (i) => dataHora(i.criado_em) }], { vazio: 'Nenhum incidente. Rede tranquila 🎉', onClick: verIncidente })}</div>
      <div class="card"><h2>📝 O que o assistente fez</h2><div style="max-height:420px;overflow:auto">${r.acoes.map((a) => `<div style="padding:7px 0;border-bottom:1px solid var(--borda, #2e323a)"><span class="muted small">${dataHora(a.criado_em)} · ${PAPEL[a.papel] || esc(a.papel)}</span><div>${esc(a.detalhe || a.acao)}</div></div>`).join('') || '<p class="muted">Nada ainda.</p>'}</div></div>
    </div>
    <div class="card" style="margin-top:14px"><h2>💬 Atendimentos no WhatsApp</h2>${tabela(r.atendimentos, [
      { t: 'Cliente', f: (a) => `<b>${esc(a.cliente || 'Não identificado')}</b><div class="muted small">${esc(a.telefone)} · ${esc(a.canal)}</div>` },
      { t: 'Com quem', f: (a) => tag(a.status === 'humano' ? 'aviso' : a.status === 'encerrado' ? '' : 'ok').replace(/>[^<]*</, `>${a.status === 'humano' ? 'precisa de pessoa' : a.status === 'encerrado' ? 'encerrado' : 'assistente'}<`) },
      { t: 'Última mensagem', f: (a) => esc(String(a.ultima_msg || '').slice(0, 90)) },
      { t: 'Atualizado', f: (a) => dataHora(a.atualizado_em) }], { vazio: 'Nenhuma conversa ainda. Use "Testar atendimento" para ver como ele responde.', onClick: (a) => verAtendimento(a.id) })}</div>`;

  el.querySelectorAll('[data-trb]').forEach((b) => (b.onclick = async () => { b.disabled = true; await acao(() => api('/monitoramento/verificar/' + b.dataset.trb, { method: 'POST' }), 'Leitura feita'); navegar(); }));
  el.querySelectorAll('[data-ping]').forEach((b) => (b.onclick = () => formulario({
    titulo: 'Ping a partir da RB', campos: [{ k: 'endereco', t: 'Endereço (IP do cliente, 8.8.8.8, gateway da operadora…)', req: true, padrao: '8.8.8.8', full: true }],
    salvar: async (d) => { const p = await api('/assistente/ping/' + b.dataset.ping, { method: 'POST', body: d }); toast(`${p.endereco}: ${p.recebidos}/${p.enviados} respostas · perda ${p.perda_pct}%${p.media_ms != null ? ' · média ' + p.media_ms + ' ms' : ''}`); },
  })));
  $('#as-sim').onclick = () => simuladorAtendimento();
  if ($('#as-cfg')) $('#as-cfg').onclick = () => configAssistente(c);
};

function verIncidente(i) {
  const d = JSON.parse(i.dados || '{}');
  const card = abrirModal(`<div class="cabecalho"><div><h2 style="margin:0">${esc(i.titulo)}</h2><div class="muted">${esc(i.equipamento || '')} · aberto ${dataHora(i.criado_em)}${i.resolvido_em ? ' · resolvido ' + dataHora(i.resolvido_em) : ''}</div></div>${tag(i.status === 'aberto' ? i.severidade : 'ok')}</div>
    <p>${esc(i.detalhe || '')}</p>
    <div class="card ia"><h2>🧠 Análise do assistente</h2>${md(i.analise || 'Analisando…')}</div>
    ${d.por_bairro ? `<p class="muted">Bairros mais afetados: ${d.por_bairro.map(([b, n]) => `${esc(b)} (${n})`).join(', ')}</p>` : ''}
    ${d.campanha_id ? `<p>${d.avisou_clientes ? '✅ Clientes da região avisados automaticamente.' : '📣 Aviso aos clientes preparado: revise e envie em <a href="#/comunicacao">Comunicação</a>.'}</p>` : ''}
    ${d.os_id ? `<p>🛠️ Ordem de serviço <a href="#/ordens">#${d.os_id}</a> aberta pelo assistente.</p>` : ''}
    <div class="acoes" style="margin-top:12px">${i.status === 'aberto' ? '<button class="btn" id="inc-fim">Encerrar incidente</button>' : ''}<button class="btn" onclick="fecharModal()">Fechar</button></div>`);
  const b = $('#inc-fim', card);
  if (b) b.onclick = async () => { await acao(() => api(`/incidentes/${i.id}/resolver`, { method: 'POST' }), 'Incidente encerrado'); fecharModal(); navegar(); };
}

function bolhas(msgs) {
  return msgs.map((m) => `<div class="msg ${m.de === 'cliente' ? 'user' : 'bot'}"><div class="muted small">${m.de === 'cliente' ? 'Cliente' : m.de === 'humano' ? 'Equipe' : 'Assistente'} · ${dataHora(m.criado_em)}</div>${esc(m.texto).replace(/\n/g, '<br>')}</div>`).join('');
}

async function verAtendimento(id) {
  const { atendimento: a, mensagens } = await api('/assistente/atendimentos/' + id);
  const card = abrirModal(`<div class="cabecalho"><div><h2 style="margin:0">${esc(a.cliente || 'Não identificado')}</h2><div class="muted">${esc(a.telefone)} · ${a.status === 'humano' ? 'aguardando uma pessoa' : a.status}</div></div></div>
    <div class="chat-msgs" style="max-height:50vh;overflow:auto">${bolhas(mensagens)}</div>
    <form class="chat-form" id="at-resp"><textarea id="at-txt" placeholder="Responder como equipe…"></textarea><button class="btn primary">Enviar</button></form>
    <div class="acoes" style="margin-top:10px"><button class="btn small" data-st="assistente">Devolver ao assistente</button><button class="btn small" data-st="encerrado">Encerrar</button><button class="btn small" onclick="fecharModal()">Fechar</button></div>`);
  $('#at-resp', card).onsubmit = async (e) => {
    e.preventDefault();
    const r = await acao(() => api(`/assistente/atendimentos/${id}/responder`, { method: 'POST', body: { texto: $('#at-txt', card).value } }));
    if (!r.enviado) window.open(r.link, '_blank', 'noopener');
    verAtendimento(id);
  };
  card.querySelectorAll('[data-st]').forEach((b) => (b.onclick = async () => { await acao(() => api(`/assistente/atendimentos/${id}/status`, { method: 'POST', body: { status: b.dataset.st } }), 'Atualizado'); fecharModal(); navegar(); }));
}

async function simuladorAtendimento() {
  const clientes = await api('/clientes?limite=50&status=ativo');
  const card = abrirModal(`<h2>💬 Testar o atendente virtual</h2><p class="muted">Escreva como se fosse o cliente no WhatsApp. Nada é enviado de verdade.</p>
    <div class="form-grid"><label>Telefone do cliente<select id="sim-tel">${clientes.filter((x) => x.whatsapp).map((x) => `<option value="${esc(x.whatsapp)}">${esc(x.nome)} — ${esc(x.whatsapp)}</option>`).join('')}<option value="11900000000">Número não cadastrado</option></select></label></div>
    <div class="sugestoes">${['Estou sem internet', 'Quero a segunda via do boleto', 'Pode desbloquear minha internet?', 'Quero falar com um atendente'].map((s) => `<button class="btn small sug" type="button">${s}</button>`).join('')}</div>
    <div class="chat-msgs" id="sim-msgs" style="max-height:45vh;overflow:auto"></div>
    <form class="chat-form" id="sim-form"><textarea id="sim-txt" placeholder="Mensagem do cliente…"></textarea><button class="btn primary">Enviar</button></form>
    <div class="acoes" style="margin-top:10px"><button class="btn" onclick="fecharModal();navegar()">Fechar</button></div>`);
  const enviar = async (texto) => {
    if (!texto.trim()) return;
    const r = await acao(() => api('/assistente/simular', { method: 'POST', body: { telefone: $('#sim-tel', card).value, texto } }));
    const { mensagens } = await api('/assistente/atendimentos/' + r.atendimento_id);
    const box = $('#sim-msgs', card); box.innerHTML = bolhas(mensagens); box.scrollTop = box.scrollHeight;
  };
  $('#sim-form', card).onsubmit = (e) => { e.preventDefault(); const t = $('#sim-txt', card).value; $('#sim-txt', card).value = ''; enviar(t); };
  card.querySelectorAll('.sug').forEach((b) => (b.onclick = () => enviar(b.textContent)));
}

function configAssistente(c) {
  const sn = [['0', 'Não'], ['1', 'Sim']];
  formulario({
    titulo: 'Configurar o assistente virtual', valores: c, campos: [
      { k: 'nome_provedor', t: 'Nome do provedor (usado nas mensagens)', full: true },
      { k: 'avisar_clientes_auto', t: 'Avisar clientes da região sozinho quando a rede cair', tipo: 'select', opcoes: sn },
      { k: 'os_apos_min', t: 'Abrir OS urgente se continuar fora por (minutos)', tipo: 'number' },
      { k: 'acoes_rb', t: 'Pode agir na RB (reconectar PPPoE do cliente)', tipo: 'select', opcoes: sn },
      { k: 'bloqueio_na_rb', t: 'Bloquear/desbloquear inadimplentes na RB (address-list "bloqueados")', tipo: 'select', opcoes: sn },
      { k: 'desbloqueio_confianca', t: 'Permitir desbloqueio de confiança (3 dias, 1x por mês)', tipo: 'select', opcoes: sn },
      { k: 'pix_chave', t: 'Chave PIX que o assistente informa' },
      { k: 'horario_atendimento', t: 'Horário da equipe humana' },
      { k: 'telegram_token', t: 'Telegram: token do bot (avisos para você)' }, { k: 'telegram_chat', t: 'Telegram: ID do chat/grupo' },
      { k: 'whatsapp_dono', t: 'Seu WhatsApp para receber avisos' },
      { k: 'whatsapp_url', t: 'Gateway de WhatsApp: URL de envio (Evolution API, Z-API…)', full: true },
      { k: 'whatsapp_token', t: 'Gateway de WhatsApp: token' }],
    extra: `<p class="muted small">Para o assistente <b>receber</b> as mensagens dos clientes, configure no gateway de WhatsApp o webhook:<br><code>${esc(location.origin)}/api/whatsapp/entrada/${esc(c.webhook_token)}</code></p>
      <button class="btn small" type="button" id="cfg-teste">Enviar aviso de teste para mim</button>`,
    salvar: async (d) => { await api('/assistente/config', { method: 'PUT', body: d }); toast('Configurações salvas'); navegar(); },
  });
  $('#cfg-teste').onclick = async () => { const r = await acao(() => api('/assistente/testar-aviso', { method: 'POST' })); toast(`Telegram: ${r.telegram ? 'chegou' : 'não configurado/erro'} · WhatsApp: ${r.whatsapp ? 'chegou' : 'não configurado/erro'}`); };
}
