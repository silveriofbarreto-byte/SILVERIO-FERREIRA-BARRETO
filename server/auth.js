import crypto from 'node:crypto';
import { get, run } from './db.js';

const SESSAO_HORAS = 12;

export function hashSenha(senha) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(senha, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verificarSenha(senha, armazenado) {
  const [salt, hash] = String(armazenado).split(':');
  if (!salt || !hash) return false;
  const calc = crypto.scryptSync(senha, salt, 64);
  const ref = Buffer.from(hash, 'hex');
  return ref.length === calc.length && crypto.timingSafeEqual(ref, calc);
}

export function login(email, senha) {
  const u = get('SELECT * FROM usuarios WHERE email = ?', String(email || '').toLowerCase().trim());
  if (!u || !verificarSenha(String(senha || ''), u.senha_hash)) return null;
  const token = crypto.randomBytes(32).toString('hex');
  const expira = new Date(Date.now() + SESSAO_HORAS * 3600_000).toISOString();
  run('INSERT INTO sessoes (token, usuario_id, expira_em) VALUES (?,?,?)', token, u.id, expira);
  run("DELETE FROM sessoes WHERE expira_em < ?", new Date().toISOString());
  return { token, usuario: { id: u.id, nome: u.nome, email: u.email, perfil: u.perfil } };
}

export function logout(token) {
  run('DELETE FROM sessoes WHERE token = ?', token);
}

export function exigirLogin(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) return res.status(401).json({ erro: 'Não autenticado' });
  const s = get(
    `SELECT u.id, u.nome, u.email, u.perfil, s.expira_em FROM sessoes s
     JOIN usuarios u ON u.id = s.usuario_id WHERE s.token = ?`, token,
  );
  if (!s || s.expira_em < new Date().toISOString()) return res.status(401).json({ erro: 'Sessão expirada' });
  req.usuario = { id: s.id, nome: s.nome, email: s.email, perfil: s.perfil };
  req.token = token;
  next();
}

export function exigirPerfil(...perfis) {
  return (req, res, next) => {
    if (req.usuario?.perfil === 'admin' || perfis.includes(req.usuario?.perfil)) return next();
    res.status(403).json({ erro: 'Sem permissão para esta ação' });
  };
}
