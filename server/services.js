// Regras de negócio: estoque, faturamento, inadimplência, comunicação.
import { all, get, run, tx, audit } from './db.js';
import { cfg, cfgLigado, registrarAcao } from './notificar.js';
import { bloquearNaRB, desbloquearNaRB, equipamentoDoCliente } from './mikrotik.js';

// Espelha o bloqueio/desbloqueio na RB (address-list), se ativado nas configurações do assistente.
function sincronizarBloqueioRB(clienteId, bloquear) {
  if (!cfgLigado('bloqueio_na_rb')) return;
  const c = get('SELECT * FROM clientes WHERE id=?', clienteId);
  const eq = c?.login_pppoe && equipamentoDoCliente(c);
  if (!eq) return;
  (bloquear ? bloquearNaRB(eq, c) : desbloquearNaRB(eq, c))
    .then((r) => registrarAcao('financeiro', bloquear ? 'bloqueou_na_rb' : 'desbloqueou_na_rb', `${c.nome}: ${r.ok === false ? r.motivo : 'ok'}`))
    .catch((e) => registrarAcao('financeiro', 'erro_rb', `${c.nome}: ${e.message}`));
}

export const hoje = () => new Date().toISOString().slice(0, 10);
export const competenciaAtual = () => new Date().toISOString().slice(0, 7);

export function criarAlerta({ origem, severidade, titulo, detalhe, referencia }) {
  // evita duplicar alerta aberto com a mesma referência
  if (referencia) {
    const existe = get('SELECT id FROM alertas WHERE referencia = ? AND resolvido = 0', referencia);
    if (existe) return existe.id;
  }
  return Number(run(
    'INSERT INTO alertas (origem, severidade, titulo, detalhe, referencia) VALUES (?,?,?,?,?)',
    origem, severidade, titulo, detalhe ?? null, referencia ?? null,
  ).lastInsertRowid);
}

export function resolverAlertasPorReferencia(referencia) {
  run('UPDATE alertas SET resolvido = 1 WHERE referencia = ? AND resolvido = 0', referencia);
}

// ---------------- ESTOQUE ----------------
const TIPOS_SAIDA = new Set(['saida', 'comodato']);
const TIPOS_ENTRADA = new Set(['entrada', 'devolucao']);

export function registrarMovimentacao(dados, usuario) {
  const p = get('SELECT * FROM produtos WHERE id = ?', Number(dados.produto_id));
  if (!p) throw new Error('Produto não encontrado');
  const tipo = String(dados.tipo);
  const qtd = Number(dados.quantidade);
  if (!['entrada', 'saida', 'ajuste', 'comodato', 'devolucao'].includes(tipo)) throw new Error('Tipo de movimentação inválido');
  if (!Number.isFinite(qtd) || (tipo !== 'ajuste' && qtd <= 0)) throw new Error('Quantidade inválida');
  if (p.controla_serial && (TIPOS_SAIDA.has(tipo) || TIPOS_ENTRADA.has(tipo)) && !dados.serial && qtd === 1) {
    // serial é recomendado, mas não obrigatório para lotes
  }

  return tx(() => {
    let novoEstoque = p.estoque_atual;
    let novoCusto = p.custo_medio;
    if (TIPOS_ENTRADA.has(tipo)) {
      const custo = dados.custo_unitario != null && dados.custo_unitario !== '' ? Number(dados.custo_unitario) : p.custo_medio;
      novoCusto = (p.estoque_atual * p.custo_medio + qtd * custo) / (p.estoque_atual + qtd || 1);
      novoEstoque = p.estoque_atual + qtd;
    } else if (TIPOS_SAIDA.has(tipo)) {
      if (qtd > p.estoque_atual) throw new Error(`Estoque insuficiente de "${p.nome}" (disponível: ${p.estoque_atual})`);
      novoEstoque = p.estoque_atual - qtd;
    } else {
      novoEstoque = p.estoque_atual + qtd; // ajuste pode ser negativo
      if (novoEstoque < 0) throw new Error('Ajuste deixaria o estoque negativo');
    }
    run('UPDATE produtos SET estoque_atual = ?, custo_medio = ? WHERE id = ?', novoEstoque, Math.round(novoCusto * 100) / 100, p.id);
    const id = Number(run(
      `INSERT INTO movimentacoes (produto_id, tipo, quantidade, custo_unitario, serial, cliente_id, ordem_id, responsavel, fornecedor, nota_fiscal, observacao)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      p.id, tipo, qtd, dados.custo_unitario ? Number(dados.custo_unitario) : null, dados.serial || null,
      dados.cliente_id ? Number(dados.cliente_id) : null, dados.ordem_id ? Number(dados.ordem_id) : null,
      dados.responsavel || usuario?.nome || null, dados.fornecedor || null, dados.nota_fiscal || null, dados.observacao || null,
    ).lastInsertRowid);
    audit(usuario?.nome, `estoque_${tipo}`, 'produtos', p.id, `${qtd} ${p.unidade} de ${p.nome}`);

    const ref = `estoque:${p.id}`;
    if (novoEstoque <= p.estoque_minimo) {
      criarAlerta({
        origem: 'estoque', severidade: novoEstoque === 0 ? 'critico' : 'aviso',
        titulo: `Estoque baixo: ${p.nome}`,
        detalhe: `Saldo ${novoEstoque} ${p.unidade} (mínimo ${p.estoque_minimo})`, referencia: ref,
      });
    } else {
      resolverAlertasPorReferencia(ref);
    }
    return { id, estoque_atual: novoEstoque };
  });
}

// ---------------- FINANCEIRO ----------------
function vencimentoPara(competencia, dia) {
  const [a, m] = competencia.split('-').map(Number);
  const ultimo = new Date(Date.UTC(a, m, 0)).getUTCDate();
  return `${competencia}-${String(Math.min(dia || 10, ultimo)).padStart(2, '0')}`;
}

export function gerarFaturas(competencia, usuario) {
  if (!/^\d{4}-\d{2}$/.test(competencia || '')) throw new Error('Competência deve estar no formato AAAA-MM');
  const clientes = all(
    `SELECT c.id, c.dia_vencimento, p.valor, p.nome AS plano FROM clientes c
     JOIN planos p ON p.id = c.plano_id WHERE c.status IN ('ativo','bloqueado')`,
  );
  let criadas = 0;
  tx(() => {
    for (const c of clientes) {
      const r = run(
        `INSERT OR IGNORE INTO faturas (cliente_id, competencia, descricao, valor, vencimento) VALUES (?,?,?,?,?)`,
        c.id, competencia, `Mensalidade ${c.plano} - ${competencia}`, c.valor, vencimentoPara(competencia, c.dia_vencimento),
      );
      criadas += Number(r.changes);
    }
  });
  audit(usuario?.nome, 'gerar_faturas', 'faturas', null, `${competencia}: ${criadas} faturas`);
  return { competencia, criadas, ignoradas: clientes.length - criadas };
}

export function baixarFatura(id, { valor_pago, forma_pagamento, pago_em }, usuario) {
  const f = get('SELECT * FROM faturas WHERE id = ?', Number(id));
  if (!f) throw new Error('Fatura não encontrada');
  if (f.status === 'paga') throw new Error('Fatura já está paga');
  const valor = valor_pago != null && valor_pago !== '' ? Number(valor_pago) : f.valor;
  run(
    `UPDATE faturas SET status='paga', valor_pago=?, forma_pagamento=?, pago_em=? WHERE id=?`,
    valor, forma_pagamento || 'pix', pago_em || hoje(), f.id,
  );
  // desbloqueia se não houver mais faturas vencidas
  const pend = get(`SELECT COUNT(*) n FROM faturas WHERE cliente_id=? AND status='aberta' AND vencimento < ?`, f.cliente_id, hoje());
  const cli = get('SELECT status FROM clientes WHERE id=?', f.cliente_id);
  let desbloqueado = false;
  if (cli?.status === 'bloqueado' && pend.n === 0) {
    run(`UPDATE clientes SET status='ativo' WHERE id=?`, f.cliente_id);
    desbloqueado = true;
    sincronizarBloqueioRB(f.cliente_id, false);
  }
  audit(usuario?.nome, 'baixa_fatura', 'faturas', f.id, `R$ ${valor.toFixed(2)} via ${forma_pagamento || 'pix'}`);
  return { ok: true, desbloqueado };
}

export function bloqueioAutomatico(diasTolerancia = 15, usuario) {
  const limite = new Date(Date.now() - diasTolerancia * 86400_000).toISOString().slice(0, 10);
  const alvos = all(
    `SELECT DISTINCT c.id, c.nome FROM clientes c JOIN faturas f ON f.cliente_id = c.id
     WHERE c.status = 'ativo' AND f.status = 'aberta' AND f.vencimento < ?
       AND NOT EXISTS (SELECT 1 FROM auditoria a WHERE a.acao='desbloqueio_confianca' AND a.entidade_id=c.id
                       AND a.criado_em >= datetime('now','-3 days','localtime'))`, limite,
  );
  for (const c of alvos) {
    run(`UPDATE clientes SET status='bloqueado' WHERE id=?`, c.id);
    audit(usuario?.nome || 'sistema', 'bloqueio_inadimplencia', 'clientes', c.id, `Tolerância ${diasTolerancia} dias`);
    sincronizarBloqueioRB(c.id, true);
  }
  return { bloqueados: alvos.length, clientes: alvos };
}

export function resumoFinanceiro() {
  const meses = [];
  const d = new Date();
  for (let i = 5; i >= 0; i--) {
    const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1));
    meses.push(x.toISOString().slice(0, 7));
  }
  const serie = meses.map((m) => {
    const fat = get(`SELECT COALESCE(SUM(valor),0) faturado, COALESCE(SUM(CASE WHEN status='paga' THEN valor_pago END),0) recebido
                     FROM faturas WHERE competencia = ? AND status != 'cancelada'`, m);
    const desp = get(`SELECT COALESCE(SUM(valor),0) total FROM despesas WHERE substr(vencimento,1,7) = ?`, m);
    return { competencia: m, faturado: fat.faturado, recebido: fat.recebido, despesas: desp.total, saldo: fat.recebido - desp.total };
  });
  const aberto = get(`SELECT COUNT(*) qtd, COALESCE(SUM(valor),0) total FROM faturas WHERE status='aberta' AND vencimento < ?`, hoje());
  const aVencer = get(`SELECT COUNT(*) qtd, COALESCE(SUM(valor),0) total FROM faturas WHERE status='aberta' AND vencimento >= ?`, hoje());
  const despPend = get(`SELECT COUNT(*) qtd, COALESCE(SUM(valor),0) total FROM despesas WHERE pago = 0`);
  const mrr = get(`SELECT COALESCE(SUM(p.valor),0) mrr, COUNT(*) ativos FROM clientes c JOIN planos p ON p.id=c.plano_id WHERE c.status IN ('ativo','bloqueado')`);
  return { serie, vencido: aberto, a_vencer: aVencer, despesas_pendentes: despPend, mrr: mrr.mrr, clientes_pagantes: mrr.ativos, ticket_medio: mrr.ativos ? mrr.mrr / mrr.ativos : 0 };
}

// ---------------- COMUNICAÇÃO ----------------
export function filtrarContatos(f = {}) {
  const where = ['1=1'];
  const params = [];
  if (f.status) { where.push('c.status = ?'); params.push(f.status); }
  if (f.bairro) { where.push('c.bairro LIKE ?'); params.push(`%${f.bairro}%`); }
  if (f.cidade) { where.push('c.cidade LIKE ?'); params.push(`%${f.cidade}%`); }
  if (f.plano_id) { where.push('c.plano_id = ?'); params.push(Number(f.plano_id)); }
  if (f.equipamento_id) { where.push('c.equipamento_id = ?'); params.push(Number(f.equipamento_id)); }
  if (f.inadimplente === '1' || f.inadimplente === true) {
    where.push(`EXISTS (SELECT 1 FROM faturas fa WHERE fa.cliente_id=c.id AND fa.status='aberta' AND fa.vencimento < ?)`);
    params.push(hoje());
  }
  if (f.somente_optin !== '0' && f.somente_optin !== false) where.push('c.aceita_comunicacao = 1');
  if (f.q) { where.push('(c.nome LIKE ? OR c.telefone LIKE ? OR c.email LIKE ?)'); params.push(`%${f.q}%`, `%${f.q}%`, `%${f.q}%`); }
  return all(
    `SELECT c.id, c.nome, c.telefone, c.whatsapp, c.email, c.bairro, c.cidade, c.status, p.nome AS plano, p.valor AS valor_plano,
            c.dia_vencimento, e.nome AS equipamento,
            (SELECT COALESCE(SUM(valor),0) FROM faturas fa WHERE fa.cliente_id=c.id AND fa.status='aberta' AND fa.vencimento < date('now')) AS valor_em_atraso
     FROM clientes c LEFT JOIN planos p ON p.id=c.plano_id LEFT JOIN equipamentos e ON e.id=c.equipamento_id
     WHERE ${where.join(' AND ')} ORDER BY c.nome`, ...params,
  );
}

export function personalizar(mensagem, c) {
  const primeiro = String(c.nome || '').split(' ')[0];
  const fmt = (v) => `R$ ${Number(v || 0).toFixed(2).replace('.', ',')}`;
  return String(mensagem)
    .replaceAll('{nome}', primeiro)
    .replaceAll('{nome_completo}', c.nome || '')
    .replaceAll('{plano}', c.plano || '')
    .replaceAll('{valor_plano}', fmt(c.valor_plano))
    .replaceAll('{valor_em_atraso}', fmt(c.valor_em_atraso))
    .replaceAll('{vencimento}', String(c.dia_vencimento || ''))
    .replaceAll('{bairro}', c.bairro || '');
}

export function soDigitos(t) {
  let d = String(t || '').replace(/\D/g, '');
  if (d && !d.startsWith('55') && d.length <= 11) d = '55' + d;
  return d;
}

export async function enviarCampanha(campanhaId, usuario) {
  const camp = get('SELECT * FROM campanhas WHERE id = ?', Number(campanhaId));
  if (!camp) throw new Error('Campanha não encontrada');
  if (camp.status === 'enviada') throw new Error('Campanha já foi enviada');
  const filtro = camp.filtro ? JSON.parse(camp.filtro) : {};
  const contatos = filtrarContatos(filtro);
  const url = cfg('whatsapp_url'); // integração opcional (Z-API, Evolution API, gateway SMS etc.)
  const envios = [];
  for (const c of contatos) {
    const destino = camp.canal === 'email' ? c.email : soDigitos(c.whatsapp || c.telefone);
    if (!destino) continue;
    const msg = personalizar(camp.mensagem, c);
    let status = 'pendente';
    if (url && camp.canal !== 'email') {
      try {
        const r = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...(cfg('whatsapp_token') ? { Authorization: `Bearer ${cfg('whatsapp_token')}` } : {}) },
          body: JSON.stringify({ to: destino, message: msg }),
          signal: AbortSignal.timeout(10_000),
        });
        status = r.ok ? 'enviado' : 'falhou';
      } catch { status = 'falhou'; }
    }
    const id = Number(run(
      'INSERT INTO comunicacoes (campanha_id, cliente_id, canal, destino, mensagem, status) VALUES (?,?,?,?,?,?)',
      camp.id, c.id, camp.canal, destino, msg, status,
    ).lastInsertRowid);
    envios.push({ id, cliente: c.nome, destino, status, link: camp.canal !== 'email' ? `https://wa.me/${destino}?text=${encodeURIComponent(msg)}` : `mailto:${destino}?body=${encodeURIComponent(msg)}` });
  }
  run(`UPDATE campanhas SET status='enviada', enviada_em=datetime('now','localtime'), total_destinatarios=? WHERE id=?`, envios.length, camp.id);
  audit(usuario?.nome, 'enviar_campanha', 'campanhas', camp.id, `${envios.length} destinatários`);
  return { total: envios.length, integracao_ativa: Boolean(url), envios };
}

// ---------------- ORDENS DE SERVIÇO ----------------
export function concluirOS(id, { solucao, materiais = [] }, usuario) {
  const os = get('SELECT * FROM ordens_servico WHERE id = ?', Number(id));
  if (!os) throw new Error('OS não encontrada');
  return tx(() => {
    for (const m of materiais) {
      if (!m.produto_id || !m.quantidade) continue;
      registrarMovimentacao({
        produto_id: m.produto_id, tipo: m.tipo || 'saida', quantidade: m.quantidade, serial: m.serial,
        cliente_id: os.cliente_id, ordem_id: os.id, responsavel: os.tecnico, observacao: `OS #${os.id}`,
      }, usuario);
    }
    run(`UPDATE ordens_servico SET status='concluida', solucao=?, concluida_em=datetime('now','localtime') WHERE id=?`, solucao || null, os.id);
    if (os.tipo === 'instalacao' && os.cliente_id) {
      run(`UPDATE clientes SET status='ativo', data_instalacao=COALESCE(data_instalacao, date('now')) WHERE id=? AND status='prospecto'`, os.cliente_id);
    }
    audit(usuario?.nome, 'concluir_os', 'ordens_servico', os.id, solucao);
    return { ok: true };
  });
}
