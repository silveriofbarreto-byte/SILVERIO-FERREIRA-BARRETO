import { Router } from 'express';
import { all, get, run, audit, db } from './db.js';
import { login, logout, exigirLogin, exigirPerfil, hashSenha } from './auth.js';
import * as svc from './services.js';
import * as ins from './insights.js';
import * as ia from './ai.js';
import { verificarTodos, verificarEquipamento } from './monitor.js';
import crypto from 'node:crypto';
import { cfg, setCfg, todasCfg, notificarDono, registrarAcao, CHAVES_SECRETAS } from './notificar.js';
import { receberMensagem, responderHumano, lerWebhook } from './atendente.js';
import { coletarRB, pingDaRB, equipamentoMikrotik } from './mikrotik.js';
import { resolverIncidente } from './noc.js';

export const api = Router();

const h = (fn) => async (req, res) => {
  try { res.json(await fn(req, res)); } catch (e) { res.status(400).json({ erro: e.message }); }
};

// ---------- Autenticação ----------
api.post('/login', h((req) => {
  const r = login(req.body?.email, req.body?.senha);
  if (!r) throw new Error('E-mail ou senha inválidos');
  audit(r.usuario.nome, 'login', 'usuarios', r.usuario.id);
  return r;
}));

// ---------- Assistente virtual: entrada de mensagens do WhatsApp (gateway) ----------
// Configure no gateway (Evolution API, Z-API...) a URL: https://SEU-SERVIDOR/api/whatsapp/entrada/<token>
api.post('/whatsapp/entrada/:token', async (req, res) => {
  const esperado = Buffer.from(cfg('webhook_token'));
  const recebido = Buffer.from(String(req.params.token || ''));
  if (esperado.length !== recebido.length || !crypto.timingSafeEqual(esperado, recebido)) return res.status(403).json({ erro: 'token inválido' });
  const m = lerWebhook(req.body);
  if (!m || !m.texto.trim()) return res.json({ ok: true, ignorado: true });
  try { res.json(await receberMensagem(m)); } catch (e) { res.status(400).json({ erro: e.message }); }
});

api.use(exigirLogin);
api.post('/logout', h((req) => { logout(req.token); return { ok: true }; }));
api.get('/me', h((req) => ({ ...req.usuario, ia_configurada: ia.iaConfigurada() })));

// ---------- CRUD genérico ----------
const colunas = (t) => db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name).filter((c) => !['id', 'criado_em'].includes(c));

function crud(rota, tabela, { busca = [], listaSql, ordem = 'id DESC', perfisEscrita = [], ocultar = [] } = {}) {
  const cols = colunas(tabela);
  // campos secretos (ex.: senha da API da RB) nunca voltam para o navegador
  const limpar = (r) => { for (const k of ocultar) if (k in r) r[k] = r[k] ? '••••••' : ''; return r; };
  const escrita = perfisEscrita.length ? [exigirPerfil(...perfisEscrita)] : [];
  api.get(`/${rota}`, h((req) => {
    const where = [], params = [];
    if (req.query.q && busca.length) {
      where.push('(' + busca.map((b) => `${b} LIKE ?`).join(' OR ') + ')');
      busca.forEach(() => params.push(`%${req.query.q}%`));
    }
    for (const c of cols) {
      if (req.query[c] !== undefined && req.query[c] !== '') { where.push(`t.${c} = ?`); params.push(req.query[c]); }
    }
    const base = listaSql || `SELECT t.* FROM ${tabela} t`;
    const lim = Math.min(Number(req.query.limite) || 500, 2000);
    return all(`${base} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${ordem} LIMIT ${lim}`, ...params).map(limpar);
  }));
  api.get(`/${rota}/:id`, h((req) => {
    const r = get(`SELECT * FROM ${tabela} WHERE id = ?`, req.params.id);
    if (!r) throw new Error('Registro não encontrado');
    return limpar(r);
  }));
  api.post(`/${rota}`, ...escrita, h((req) => {
    const dados = Object.fromEntries(Object.entries(req.body || {}).filter(([k, v]) => cols.includes(k) && v !== ''));
    if (!Object.keys(dados).length) throw new Error('Nenhum dado informado');
    const k = Object.keys(dados);
    const r = run(`INSERT INTO ${tabela} (${k.join(',')}) VALUES (${k.map(() => '?').join(',')})`, ...Object.values(dados));
    audit(req.usuario.nome, 'criar', tabela, Number(r.lastInsertRowid), JSON.stringify(limpar({ ...dados })));
    return { id: Number(r.lastInsertRowid) };
  }));
  api.put(`/${rota}/:id`, ...escrita, h((req) => {
    const dados = Object.fromEntries(Object.entries(req.body || {})
      .filter(([k, v]) => cols.includes(k) && !(ocultar.includes(k) && (v === '' || String(v).startsWith('••'))))
      .map(([k, v]) => [k, v === '' ? null : v]));
    if (!Object.keys(dados).length) throw new Error('Nenhum dado informado');
    run(`UPDATE ${tabela} SET ${Object.keys(dados).map((c) => `${c} = ?`).join(', ')} WHERE id = ?`, ...Object.values(dados), req.params.id);
    audit(req.usuario.nome, 'editar', tabela, Number(req.params.id), JSON.stringify(limpar({ ...dados })));
    return { ok: true };
  }));
  api.delete(`/${rota}/:id`, exigirPerfil(), h((req) => {
    run(`DELETE FROM ${tabela} WHERE id = ?`, req.params.id);
    audit(req.usuario.nome, 'excluir', tabela, Number(req.params.id));
    return { ok: true };
  }));
}

crud('planos', 'planos', { busca: ['nome'], ordem: 'valor' });
crud('clientes', 'clientes', {
  busca: ['t.nome', 't.cpf_cnpj', 't.telefone', 't.email', 't.bairro', 't.login_pppoe'],
  listaSql: `SELECT t.*, p.nome plano, p.valor valor_plano, e.nome equipamento FROM clientes t
             LEFT JOIN planos p ON p.id=t.plano_id LEFT JOIN equipamentos e ON e.id=t.equipamento_id`,
  ordem: 't.nome',
});
crud('equipamentos', 'equipamentos', {
  busca: ['nome', 'ip', 'local', 'modelo'],
  listaSql: `SELECT t.*, (SELECT COUNT(*) FROM clientes c WHERE c.equipamento_id=t.id AND c.status!='cancelado') clientes FROM equipamentos t`,
  ordem: 't.nome', perfisEscrita: ['tecnico'], ocultar: ['api_senha'],
});
crud('produtos', 'produtos', { busca: ['nome', 'sku', 'categoria'], ordem: 'nome' });
crud('despesas', 'despesas', { busca: ['descricao', 'categoria'], ordem: 'vencimento DESC', perfisEscrita: ['financeiro'] });
crud('ordens', 'ordens_servico', {
  busca: ['c.nome', 't.descricao', 't.tecnico'],
  listaSql: `SELECT t.*, c.nome cliente, c.bairro, c.telefone FROM ordens_servico t LEFT JOIN clientes c ON c.id=t.cliente_id`,
  ordem: `CASE t.status WHEN 'em_andamento' THEN 0 WHEN 'aberta' THEN 1 WHEN 'agendada' THEN 2 ELSE 3 END, t.id DESC`,
});
crud('campanhas', 'campanhas', { busca: ['titulo', 'mensagem'] });

// ---------- Clientes: ficha 360° ----------
api.get('/clientes/:id/ficha', h((req) => {
  const id = Number(req.params.id);
  const c = get(`SELECT c.*, p.nome plano, p.valor valor_plano, e.nome equipamento, e.status status_equipamento
                 FROM clientes c LEFT JOIN planos p ON p.id=c.plano_id LEFT JOIN equipamentos e ON e.id=c.equipamento_id WHERE c.id=?`, id);
  if (!c) throw new Error('Cliente não encontrado');
  return {
    cliente: c,
    faturas: all('SELECT * FROM faturas WHERE cliente_id=? ORDER BY vencimento DESC LIMIT 24', id),
    ordens: all('SELECT * FROM ordens_servico WHERE cliente_id=? ORDER BY id DESC', id),
    equipamentos_comodato: all(`SELECT m.*, p.nome produto FROM movimentacoes m JOIN produtos p ON p.id=m.produto_id WHERE m.cliente_id=? ORDER BY m.id DESC`, id),
    comunicacoes: all('SELECT * FROM comunicacoes WHERE cliente_id=? ORDER BY id DESC LIMIT 20', id),
    risco: ins.riscoClientes({ cliente_id: id, limite: 1 })[0] || null,
  };
}));

// ---------- Estoque ----------
api.get('/movimentacoes', h((req) => {
  const p = [], w = [];
  if (req.query.produto_id) { w.push('m.produto_id = ?'); p.push(req.query.produto_id); }
  if (req.query.tipo) { w.push('m.tipo = ?'); p.push(req.query.tipo); }
  return all(`SELECT m.*, pr.nome produto, pr.unidade, c.nome cliente FROM movimentacoes m
              JOIN produtos pr ON pr.id=m.produto_id LEFT JOIN clientes c ON c.id=m.cliente_id
              ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY m.id DESC LIMIT 500`, ...p);
}));
api.post('/movimentacoes', h((req) => svc.registrarMovimentacao(req.body || {}, req.usuario)));

// ---------- Financeiro ----------
api.get('/faturas', h((req) => {
  const w = [], p = [];
  if (req.query.status === 'vencida') { w.push(`f.status='aberta' AND f.vencimento < ?`); p.push(svc.hoje()); }
  else if (req.query.status) { w.push('f.status = ?'); p.push(req.query.status); }
  if (req.query.competencia) { w.push('f.competencia = ?'); p.push(req.query.competencia); }
  if (req.query.cliente_id) { w.push('f.cliente_id = ?'); p.push(req.query.cliente_id); }
  if (req.query.q) { w.push('c.nome LIKE ?'); p.push(`%${req.query.q}%`); }
  return all(`SELECT f.*, c.nome cliente, c.whatsapp, c.telefone FROM faturas f JOIN clientes c ON c.id=f.cliente_id
              ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY f.vencimento DESC, c.nome LIMIT 1000`, ...p);
}));
api.post('/faturas/gerar', exigirPerfil('financeiro'), h((req) => svc.gerarFaturas(req.body?.competencia || svc.competenciaAtual(), req.usuario)));
api.post('/faturas/:id/baixa', exigirPerfil('financeiro', 'operador'), h((req) => svc.baixarFatura(req.params.id, req.body || {}, req.usuario)));
api.post('/faturas/:id/cancelar', exigirPerfil('financeiro'), h((req) => {
  run(`UPDATE faturas SET status='cancelada' WHERE id=? AND status='aberta'`, req.params.id);
  audit(req.usuario.nome, 'cancelar_fatura', 'faturas', Number(req.params.id));
  return { ok: true };
}));
api.post('/financeiro/bloqueio-automatico', exigirPerfil('financeiro'), h((req) => svc.bloqueioAutomatico(Number(req.body?.dias) || 15, req.usuario)));
api.get('/financeiro/resumo', h(() => svc.resumoFinanceiro()));
api.post('/despesas/:id/pagar', exigirPerfil('financeiro'), h((req) => {
  run(`UPDATE despesas SET pago=1, pago_em=date('now') WHERE id=?`, req.params.id);
  audit(req.usuario.nome, 'pagar_despesa', 'despesas', Number(req.params.id));
  return { ok: true };
}));

// ---------- Ordens de serviço ----------
api.post('/ordens/:id/concluir', h((req) => svc.concluirOS(req.params.id, req.body || {}, req.usuario)));

// ---------- Comunicação ----------
api.get('/contatos', (req, res) => {
  try {
    const lista = svc.filtrarContatos(req.query);
    if (req.query.formato === 'csv') {
      const cols = ['nome', 'telefone', 'whatsapp', 'email', 'bairro', 'cidade', 'status', 'plano', 'valor_em_atraso'];
      const esc = (v) => `"${String(v ?? '').replaceAll('"', '""')}"`;
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="contatos.csv"');
      return res.send('﻿' + [cols.join(';'), ...lista.map((c) => cols.map((k) => esc(c[k])).join(';'))].join('\n'));
    }
    res.json(lista);
  } catch (e) { res.status(400).json({ erro: e.message }); }
});
api.post('/contatos/previa', h((req) => {
  const lista = svc.filtrarContatos(req.body?.filtro || {});
  return { total: lista.length, exemplos: lista.slice(0, 3).map((c) => ({ nome: c.nome, mensagem: svc.personalizar(req.body?.mensagem || '', c) })) };
}));
api.post('/campanhas/:id/enviar', exigirPerfil('financeiro', 'operador'), h((req) => svc.enviarCampanha(req.params.id, req.usuario)));
api.get('/campanhas/:id/envios', h((req) => all(
  `SELECT cm.*, c.nome cliente FROM comunicacoes cm LEFT JOIN clientes c ON c.id=cm.cliente_id WHERE campanha_id=? ORDER BY cm.id`, req.params.id,
).map((e) => ({ ...e, link: e.canal === 'email' ? `mailto:${e.destino}?body=${encodeURIComponent(e.mensagem)}` : `https://wa.me/${e.destino}?text=${encodeURIComponent(e.mensagem)}` }))));
api.post('/comunicacoes/:id/marcar-enviado', h((req) => { run(`UPDATE comunicacoes SET status='enviado' WHERE id=?`, req.params.id); return { ok: true }; }));

// ---------- Monitoramento e alertas ----------
api.post('/monitoramento/verificar', h(async () => verificarTodos()));
api.post('/monitoramento/verificar/:id', h(async (req) => {
  const eq = get('SELECT * FROM equipamentos WHERE id=?', req.params.id);
  if (!eq) throw new Error('Equipamento não encontrado');
  return verificarEquipamento(eq);
}));
api.get('/monitoramento/metricas/:id', h((req) => all(
  `SELECT latencia_ms, perda_pct, online, coletado_em FROM metricas WHERE equipamento_id=? AND coletado_em >= datetime('now', ?, 'localtime') ORDER BY id`,
  req.params.id, `-${Math.min(Number(req.query.horas) || 24, 720)} hours`,
)));
api.get('/alertas', h((req) => all(
  `SELECT * FROM alertas ${req.query.todos ? '' : 'WHERE resolvido = 0'} ORDER BY resolvido, CASE severidade WHEN 'critico' THEN 0 WHEN 'aviso' THEN 1 ELSE 2 END, id DESC LIMIT 300`,
)));
api.post('/alertas/:id/resolver', h((req) => { run('UPDATE alertas SET resolvido=1 WHERE id=?', req.params.id); return { ok: true }; }));

// ---------- Dashboard ----------
api.get('/dashboard', h(() => {
  const st = Object.fromEntries(all('SELECT status, COUNT(*) n FROM clientes GROUP BY status').map((r) => [r.status, r.n]));
  const rede = Object.fromEntries(all('SELECT status, COUNT(*) n FROM equipamentos WHERE monitorar=1 GROUP BY status').map((r) => [r.status, r.n]));
  return {
    clientes: st,
    rede,
    financeiro: svc.resumoFinanceiro(),
    os_abertas: get(`SELECT COUNT(*) n FROM ordens_servico WHERE status IN ('aberta','agendada','em_andamento')`).n,
    alertas: all(`SELECT * FROM alertas WHERE resolvido=0 ORDER BY CASE severidade WHEN 'critico' THEN 0 WHEN 'aviso' THEN 1 ELSE 2 END, id DESC LIMIT 8`),
    estoque_baixo: get('SELECT COUNT(*) n FROM produtos WHERE estoque_atual <= estoque_minimo').n,
    novos_mes: get(`SELECT COUNT(*) n FROM clientes WHERE substr(data_instalacao,1,7) = ?`, svc.competenciaAtual()).n,
  };
}));

// ---------- Inteligência ----------
api.get('/ia/painel', h(() => ins.painelIA()));
api.get('/ia/risco', h((req) => ins.riscoClientes({ limite: Number(req.query.limite) || 50 })));
api.get('/ia/estoque', h(() => ins.previsaoEstoque()));
api.get('/ia/rede', h(() => ins.saudeRede()));
api.get('/ia/receita', h(() => ins.projecaoReceita()));
api.get('/ia/ordens', h(() => ins.priorizarOS()));
api.get('/ia/briefing', h((req) => ia.briefing({ forcar: req.query.forcar === '1' })));
api.post('/ia/chat', h((req) => ia.chat(req.body || {}, req.usuario)));
api.post('/ia/mensagem', h((req) => ia.gerarMensagem(req.body || {})));
api.post('/ia/diagnostico/:id', h((req) => ia.diagnosticoOS(req.params.id)));

// ---------- Assistente virtual ----------
api.get('/assistente/resumo', h(() => {
  const rbs = all('SELECT * FROM equipamentos WHERE monitorar=1').filter(equipamentoMikrotik).map((e) => {
    const serie = all('SELECT cpu, mem_pct, temperatura, pppoe_ativos, uptime_seg, interfaces, coletado_em FROM rb_coletas WHERE equipamento_id=? ORDER BY id DESC LIMIT 120', e.id).reverse();
    const ult = serie[serie.length - 1];
    return {
      id: e.id, nome: e.nome, modelo: e.modelo, ip: e.ip, local: e.local, status: e.status, modo: e.modo_monitor,
      ultima: ult ? { ...ult, interfaces: JSON.parse(ult.interfaces || '[]') } : null,
      serie: serie.map(({ interfaces, ...s }) => s),
    };
  });
  return {
    config: todasCfg(),
    ia: ia.iaConfigurada(),
    rbs,
    incidentes: all(`SELECT i.*, e.nome equipamento FROM incidentes i LEFT JOIN equipamentos e ON e.id=i.equipamento_id ORDER BY i.status='aberto' DESC, i.id DESC LIMIT 60`),
    acoes: all('SELECT * FROM assistente_acoes ORDER BY id DESC LIMIT 80'),
    atendimentos: all(`SELECT a.*, c.nome cliente, (SELECT texto FROM atendimento_msgs m WHERE m.atendimento_id=a.id ORDER BY m.id DESC LIMIT 1) ultima_msg,
                       (SELECT COUNT(*) FROM atendimento_msgs m WHERE m.atendimento_id=a.id) msgs
                       FROM atendimentos a LEFT JOIN clientes c ON c.id=a.cliente_id ORDER BY a.status='humano' DESC, a.atualizado_em DESC LIMIT 50`),
    hoje: {
      incidentes: get(`SELECT COUNT(*) n FROM incidentes WHERE date(criado_em)=date('now','localtime')`).n,
      atendimentos: get(`SELECT COUNT(*) n FROM atendimentos WHERE date(criado_em)=date('now','localtime')`).n,
      resolvidos_sem_humano: get(`SELECT COUNT(*) n FROM atendimentos WHERE date(criado_em)=date('now','localtime') AND status!='humano'`).n,
      acoes: get(`SELECT COUNT(*) n FROM assistente_acoes WHERE date(criado_em)=date('now','localtime')`).n,
    },
  };
}));
api.get('/assistente/atendimentos/:id', h((req) => ({
  atendimento: get('SELECT a.*, c.nome cliente FROM atendimentos a LEFT JOIN clientes c ON c.id=a.cliente_id WHERE a.id=?', req.params.id),
  mensagens: all('SELECT * FROM atendimento_msgs WHERE atendimento_id=? ORDER BY id', req.params.id),
})));
api.post('/assistente/atendimentos/:id/responder', h((req) => responderHumano(req.params.id, String(req.body?.texto || '').trim() || (() => { throw new Error('Escreva a mensagem'); })(), req.usuario)));
api.post('/assistente/atendimentos/:id/status', h((req) => {
  const st = req.body?.status;
  if (!['assistente', 'humano', 'encerrado'].includes(st)) throw new Error('Status inválido');
  run('UPDATE atendimentos SET status=? WHERE id=?', st, req.params.id);
  return { ok: true };
}));
api.post('/assistente/simular', h((req) => receberMensagem({ telefone: req.body?.telefone, texto: req.body?.texto, canal: 'simulador', enviar: false })));
api.put('/assistente/config', exigirPerfil(), h((req) => {
  const permitidas = Object.keys(todasCfg());
  for (const [k, v] of Object.entries(req.body || {})) {
    if (!permitidas.includes(k)) continue;
    if (CHAVES_SECRETAS.includes(k) && String(v).startsWith('••')) continue; // valor mascarado: mantém
    setCfg(k, v);
  }
  audit(req.usuario.nome, 'config_assistente', 'configuracoes', null, Object.keys(req.body || {}).join(', '));
  return todasCfg();
}));
api.post('/assistente/testar-aviso', exigirPerfil(), h(async () => {
  const r = await notificarDono('✅ Teste do assistente virtual: os avisos estão chegando.');
  registrarAcao('noc', 'teste_aviso', `Telegram: ${r.telegram ? 'ok' : 'não'}, WhatsApp: ${r.whatsapp ? 'ok' : 'não'}`);
  return r;
}));
api.post('/assistente/testar-rb/:id', h(async (req) => {
  const eq = get('SELECT * FROM equipamentos WHERE id=?', req.params.id);
  if (!eq) throw new Error('Equipamento não encontrado');
  return coletarRB(eq);
}));
api.post('/assistente/ping/:id', h(async (req) => {
  const eq = get('SELECT * FROM equipamentos WHERE id=?', req.params.id);
  const alvo = String(req.body?.endereco || '').trim();
  if (!eq) throw new Error('Equipamento não encontrado');
  if (!/^[\w.:-]{2,100}$/.test(alvo)) throw new Error('Endereço inválido');
  return pingDaRB(eq, alvo, 4);
}));
api.post('/incidentes/:id/resolver', h(async (req) => {
  const inc = get('SELECT * FROM incidentes WHERE id=?', req.params.id);
  if (!inc) throw new Error('Incidente não encontrado');
  if (inc.referencia) await resolverIncidente(inc.referencia, `encerrado manualmente por ${req.usuario.nome}`);
  else run(`UPDATE incidentes SET status='resolvido', resolvido_em=datetime('now','localtime') WHERE id=?`, inc.id);
  return { ok: true };
}));
// ---------- Administração ----------
api.get('/usuarios', exigirPerfil(), h(() => all('SELECT id, nome, email, perfil, criado_em FROM usuarios ORDER BY nome')));
api.post('/usuarios', exigirPerfil(), h((req) => {
  const { nome, email, senha, perfil } = req.body || {};
  if (!nome || !email || !senha || String(senha).length < 8) throw new Error('Informe nome, e-mail e senha (mín. 8 caracteres)');
  const r = run('INSERT INTO usuarios (nome, email, senha_hash, perfil) VALUES (?,?,?,?)', nome, String(email).toLowerCase().trim(), hashSenha(senha), perfil || 'operador');
  audit(req.usuario.nome, 'criar_usuario', 'usuarios', Number(r.lastInsertRowid), email);
  return { id: Number(r.lastInsertRowid) };
}));
api.post('/usuarios/senha', h((req) => {
  const { senha } = req.body || {};
  if (!senha || String(senha).length < 8) throw new Error('A senha deve ter ao menos 8 caracteres');
  run('UPDATE usuarios SET senha_hash=? WHERE id=?', hashSenha(senha), req.usuario.id);
  audit(req.usuario.nome, 'trocar_senha', 'usuarios', req.usuario.id);
  return { ok: true };
}));
api.delete('/usuarios/:id', exigirPerfil(), h((req) => {
  if (Number(req.params.id) === req.usuario.id) throw new Error('Você não pode excluir a si mesmo');
  run('DELETE FROM usuarios WHERE id=?', req.params.id);
  return { ok: true };
}));
api.get('/auditoria', exigirPerfil(), h(() => all('SELECT * FROM auditoria ORDER BY id DESC LIMIT 500')));
