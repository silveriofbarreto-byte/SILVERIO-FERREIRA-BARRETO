import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const DB_PATH = process.env.DB_PATH || path.join(here, '..', 'data', 'provedor.db');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

export const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS usuarios (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nome TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  senha_hash TEXT NOT NULL,
  perfil TEXT NOT NULL DEFAULT 'operador', -- admin | financeiro | tecnico | operador
  criado_em TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS sessoes (
  token TEXT PRIMARY KEY,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  expira_em TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS planos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nome TEXT NOT NULL,
  download_mbps INTEGER NOT NULL,
  upload_mbps INTEGER NOT NULL,
  valor REAL NOT NULL,
  tecnologia TEXT DEFAULT 'FTTH',
  ativo INTEGER DEFAULT 1
);

CREATE TABLE IF NOT EXISTS clientes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nome TEXT NOT NULL,
  cpf_cnpj TEXT,
  telefone TEXT,
  whatsapp TEXT,
  email TEXT,
  endereco TEXT,
  bairro TEXT,
  cidade TEXT,
  latitude REAL,
  longitude REAL,
  plano_id INTEGER REFERENCES planos(id),
  dia_vencimento INTEGER DEFAULT 10,
  status TEXT DEFAULT 'ativo', -- ativo | bloqueado | suspenso | cancelado | prospecto
  login_pppoe TEXT,
  equipamento_id INTEGER REFERENCES equipamentos(id), -- OLT/concentrador onde está conectado
  aceita_comunicacao INTEGER DEFAULT 1,
  observacoes TEXT,
  data_instalacao TEXT,
  criado_em TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS equipamentos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nome TEXT NOT NULL,
  tipo TEXT NOT NULL, -- olt | roteador | switch | radio | servidor | concentrador | onu
  fabricante TEXT,
  modelo TEXT,
  ip TEXT,
  porta INTEGER DEFAULT 80,
  local TEXT,
  latitude REAL,
  longitude REAL,
  monitorar INTEGER DEFAULT 1,
  modo_monitor TEXT DEFAULT 'tcp', -- tcp | simulado
  status TEXT DEFAULT 'desconhecido', -- online | degradado | offline | desconhecido
  ultima_latencia_ms REAL,
  ultima_verificacao TEXT,
  criado_em TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS metricas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  equipamento_id INTEGER NOT NULL REFERENCES equipamentos(id) ON DELETE CASCADE,
  latencia_ms REAL,
  perda_pct REAL,
  online INTEGER,
  coletado_em TEXT DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_metricas_eq ON metricas(equipamento_id, coletado_em);

CREATE TABLE IF NOT EXISTS alertas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  origem TEXT NOT NULL, -- monitoramento | estoque | financeiro | ia
  severidade TEXT NOT NULL, -- info | aviso | critico
  titulo TEXT NOT NULL,
  detalhe TEXT,
  referencia TEXT,
  resolvido INTEGER DEFAULT 0,
  criado_em TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS produtos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nome TEXT NOT NULL,
  categoria TEXT, -- onu | roteador | cabo | conector | ferramenta | outros
  unidade TEXT DEFAULT 'un',
  sku TEXT,
  estoque_atual REAL DEFAULT 0,
  estoque_minimo REAL DEFAULT 0,
  custo_medio REAL DEFAULT 0,
  controla_serial INTEGER DEFAULT 0,
  criado_em TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS movimentacoes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  produto_id INTEGER NOT NULL REFERENCES produtos(id),
  tipo TEXT NOT NULL, -- entrada | saida | ajuste | comodato | devolucao
  quantidade REAL NOT NULL,
  custo_unitario REAL,
  serial TEXT,
  cliente_id INTEGER REFERENCES clientes(id),
  ordem_id INTEGER REFERENCES ordens_servico(id),
  responsavel TEXT,
  fornecedor TEXT,
  nota_fiscal TEXT,
  observacao TEXT,
  criado_em TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS faturas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cliente_id INTEGER NOT NULL REFERENCES clientes(id),
  competencia TEXT NOT NULL, -- AAAA-MM
  descricao TEXT,
  valor REAL NOT NULL,
  vencimento TEXT NOT NULL,
  status TEXT DEFAULT 'aberta', -- aberta | paga | cancelada
  pago_em TEXT,
  valor_pago REAL,
  forma_pagamento TEXT,
  criado_em TEXT DEFAULT (datetime('now','localtime')),
  UNIQUE(cliente_id, competencia)
);

CREATE TABLE IF NOT EXISTS despesas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  descricao TEXT NOT NULL,
  categoria TEXT, -- link | energia | folha | material | aluguel | impostos | outros
  valor REAL NOT NULL,
  vencimento TEXT,
  pago INTEGER DEFAULT 0,
  pago_em TEXT,
  criado_em TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS ordens_servico (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cliente_id INTEGER REFERENCES clientes(id),
  tipo TEXT NOT NULL, -- instalacao | reparo | retirada | mudanca_endereco | upgrade | visita
  prioridade TEXT DEFAULT 'normal', -- baixa | normal | alta | urgente
  status TEXT DEFAULT 'aberta', -- aberta | agendada | em_andamento | concluida | cancelada
  descricao TEXT,
  tecnico TEXT,
  agendada_para TEXT,
  concluida_em TEXT,
  solucao TEXT,
  criado_em TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS campanhas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  titulo TEXT NOT NULL,
  canal TEXT DEFAULT 'whatsapp', -- whatsapp | sms | email
  filtro TEXT, -- JSON com o filtro de segmentação
  mensagem TEXT NOT NULL,
  total_destinatarios INTEGER DEFAULT 0,
  status TEXT DEFAULT 'rascunho', -- rascunho | enviada
  enviada_em TEXT,
  criado_em TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS comunicacoes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  campanha_id INTEGER REFERENCES campanhas(id) ON DELETE CASCADE,
  cliente_id INTEGER REFERENCES clientes(id),
  canal TEXT,
  destino TEXT,
  mensagem TEXT,
  status TEXT DEFAULT 'pendente', -- pendente | enviado | falhou
  criado_em TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS auditoria (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario TEXT,
  acao TEXT,
  entidade TEXT,
  entidade_id INTEGER,
  detalhe TEXT,
  criado_em TEXT DEFAULT (datetime('now','localtime'))
);
`);

// ---------- Assistente virtual (NOC + atendimento) ----------
db.exec(`
CREATE TABLE IF NOT EXISTS rb_coletas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  equipamento_id INTEGER NOT NULL REFERENCES equipamentos(id) ON DELETE CASCADE,
  cpu REAL, mem_pct REAL, temperatura REAL, uptime_seg INTEGER, pppoe_ativos INTEGER,
  interfaces TEXT, -- JSON
  coletado_em TEXT DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_rb_coletas_eq ON rb_coletas(equipamento_id, id);

CREATE TABLE IF NOT EXISTS incidentes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  equipamento_id INTEGER REFERENCES equipamentos(id) ON DELETE CASCADE,
  tipo TEXT NOT NULL, -- sem_resposta | queda_pppoe | interface_caiu | cpu_alta | memoria_alta | temperatura | reinicio
  referencia TEXT,
  severidade TEXT NOT NULL, -- aviso | critico
  titulo TEXT NOT NULL,
  detalhe TEXT,
  clientes_afetados INTEGER DEFAULT 0,
  analise TEXT,
  dados TEXT, -- JSON (linha de base etc.)
  status TEXT DEFAULT 'aberto', -- aberto | resolvido
  criado_em TEXT DEFAULT (datetime('now','localtime')),
  resolvido_em TEXT
);

CREATE TABLE IF NOT EXISTS atendimentos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  telefone TEXT NOT NULL,
  cliente_id INTEGER REFERENCES clientes(id),
  canal TEXT DEFAULT 'whatsapp',
  status TEXT DEFAULT 'assistente', -- assistente | humano | encerrado
  assunto TEXT,
  criado_em TEXT DEFAULT (datetime('now','localtime')),
  atualizado_em TEXT DEFAULT (datetime('now','localtime'))
);
CREATE TABLE IF NOT EXISTS atendimento_msgs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  atendimento_id INTEGER NOT NULL REFERENCES atendimentos(id) ON DELETE CASCADE,
  de TEXT NOT NULL, -- cliente | assistente | humano
  texto TEXT NOT NULL,
  criado_em TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS assistente_acoes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  papel TEXT NOT NULL, -- noc | atendimento | financeiro
  acao TEXT NOT NULL,
  detalhe TEXT,
  criado_em TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS configuracoes (
  chave TEXT PRIMARY KEY,
  valor TEXT
);
`);

// Migração: colunas novas em bancos já existentes
const colunasEq = db.prepare('PRAGMA table_info(equipamentos)').all().map((c) => c.name);
for (const [c, def] of [['api_usuario', 'TEXT'], ['api_senha', 'TEXT'], ['api_porta', 'INTEGER'], ['api_tls', 'INTEGER DEFAULT 0']]) {
  if (!colunasEq.includes(c)) db.exec(`ALTER TABLE equipamentos ADD COLUMN ${c} ${def}`);
}

export function all(sql, ...params) {
  return db.prepare(sql).all(...params).map((r) => ({ ...r }));
}
export function get(sql, ...params) {
  const r = db.prepare(sql).get(...params);
  return r ? { ...r } : undefined;
}
export function run(sql, ...params) {
  return db.prepare(sql).run(...params);
}
let txDepth = 0;
// Transação reentrante: chamadas aninhadas usam SAVEPOINT.
export function tx(fn) {
  const sp = `sp${txDepth}`;
  db.exec(txDepth === 0 ? 'BEGIN' : `SAVEPOINT ${sp}`);
  txDepth++;
  try {
    const out = fn();
    txDepth--;
    db.exec(txDepth === 0 ? 'COMMIT' : `RELEASE ${sp}`);
    return out;
  } catch (e) {
    txDepth--;
    db.exec(txDepth === 0 ? 'ROLLBACK' : `ROLLBACK TO ${sp}; RELEASE ${sp}`);
    throw e;
  }
}

export function audit(usuario, acao, entidade, entidade_id, detalhe) {
  run(
    'INSERT INTO auditoria (usuario, acao, entidade, entidade_id, detalhe) VALUES (?,?,?,?,?)',
    usuario ?? null, acao, entidade, entidade_id ?? null, detalhe ? String(detalhe).slice(0, 2000) : null,
  );
}
