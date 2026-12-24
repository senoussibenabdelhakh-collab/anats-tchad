// server.js – API ANATS (Express + SQLite + JWT, comptes agents avec rôles)
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const { rateLimit } = require("express-rate-limit");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const nodemailer = require("nodemailer");
const fs = require("fs");
const os = require("os");
const path = require("path");
const db = require("./db");

const SECRET = process.env.JWT_SECRET;
if (!SECRET || SECRET.length < 32) { console.error("JWT_SECRET (32 caractères min.) est requis"); process.exit(1); }
const ETAPES = 5;
const REF = /^(CNI|PASS)-\d{4}-\d{4}$/;

const app = express();
app.set("trust proxy", 1);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors({ origin: process.env.CORS_ORIGIN || false }));
app.use(express.json({ limit: "10kb" }));
app.use("/api", rateLimit({ windowMs: 60_000, max: 100 }));
const loginLimiter = rateLimit({ windowMs: 15 * 60_000, max: 10, message: { erreur: "Trop de tentatives, réessayez plus tard" } });
const bad = (res, msg, code = 400) => res.status(code).json({ erreur: msg });
const DUMMY = bcrypt.hashSync("dummy-password", 12);

// ---------- Outils ----------
const tempPassword = () => crypto.randomBytes(9).toString("base64url");
const makeToken = (a) => jwt.sign({ id: a.id }, SECRET, { expiresIn: "8h" });
const audit = (req, action, cible = "") =>
  db.prepare("INSERT INTO audit(admin,action,cible) VALUES (?,?,?)").run(req.admin.email, action, String(cible).slice(0, 200));
// ---------- Email d'alerte (SMTP) ----------
const mailer = process.env.SMTP_HOST
  ? nodemailer.createTransport({
      host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT || 587), secure: process.env.SMTP_SECURE === "true",
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined })
  : null;
console.log(mailer ? "Alertes par email : activées" : "Alertes par email : désactivées (SMTP_HOST absent)");
function prevenirParEmail(a, detail) {
  if (!mailer) return;
  const dest = process.env.ALERT_EMAIL || db.prepare("SELECT email FROM admins WHERE role='admin' AND actif=1").all().map((x) => x.email).join(",");
  if (!dest) return;
  const nom = a.nom || a.email;
  const lien = process.env.PUBLIC_URL ? "\n\nOuvrir l’administration : " + process.env.PUBLIC_URL.replace(/\/$/, "") + "/admin.html" : "";
  mailer.sendMail({
    from: process.env.MAIL_FROM || process.env.SMTP_USER, to: dest,
    subject: "[ANATS] " + nom + " veut entrer dans votre partie",
    text: nom + " (" + a.email + ") veut entrer dans la partie administrateur.\nIl ou elle " + detail + ".\nHeure (UTC) : " + new Date().toISOString() + lien })
    .catch((e) => console.error("Email d’alerte non envoyé :", e.message));
}

// Alerte envoyée aux administrateurs (au plus une fois par 5 minutes pour la même action)
function alerter(a, detail) {
  const dup = db.prepare("SELECT 1 FROM alertes WHERE email=? AND detail=? AND date>=datetime('now','-5 minutes')").get(a.email, detail);
  if (dup) return;
  db.prepare("INSERT INTO alertes(email,nom,detail) VALUES (?,?,?)").run(a.email, a.nom || a.email, detail);
  prevenirParEmail(a, detail);
}
function csv(rows, cols) {
  const cell = (v) => {
    let s = v == null ? "" : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // empêche l'exécution de formules dans Excel
    return '"' + s.replace(/"/g, '""') + '"';
  };
  return "\ufeff" + [cols.join(","), ...rows.map((r) => cols.map((c) => cell(r[c])).join(","))].join("\r\n");
}

// ---------- Authentification ----------
function auth(req, res, next) {
  const t = (req.headers.authorization || "").replace("Bearer ", "");
  let p;
  try { p = jwt.verify(t, SECRET); } catch { return bad(res, "Authentification requise", 401); }
  const a = db.prepare("SELECT id,email,nom,role,must_change,actif FROM admins WHERE id=?").get(p.id);
  if (!a || !a.actif) return bad(res, "Compte désactivé ou introuvable", 401);
  req.admin = { id: a.id, email: a.email, nom: a.nom, role: a.role, mc: !!a.must_change };
  const url = req.originalUrl.split("?")[0];
  if (a.must_change && url !== "/api/admin/password" && url !== "/api/admin/me")
    return bad(res, "Changement de mot de passe requis", 403);
  next();
}
const onlyAdmin = (req, res, next) => {
  if (req.admin.role === "admin") return next();
  alerter(req.admin, "a tenté d’utiliser une fonction réservée : " + req.method + " " + req.originalUrl.split("?")[0]);
  bad(res, "Réservé à l’administrateur. L’administrateur a été prévenu.", 403);
};

app.post("/api/admin/login", loginLimiter, (req, res) => {
  const { email, password } = req.body || {};
  const espace = (req.body && req.body.espace) === "admin" ? "admin" : "agent";
  const a = typeof email === "string" ? db.prepare("SELECT * FROM admins WHERE email=?").get(email.trim().toLowerCase()) : null;
  const okPwd = typeof password === "string" && bcrypt.compareSync(password, a ? a.hash : DUMMY);
  if (!a || !a.actif || !okPwd) return bad(res, "Identifiants incorrects", 401);
  // Chaque rôle a son propre espace
  if (espace === "admin" && a.role !== "admin") {
    alerter(a, "a tenté de se connecter à l’espace administrateur");
    return bad(res, "Accès refusé : cet espace est réservé aux administrateurs. L’administrateur a été prévenu.", 403);
  }
  if (espace === "agent" && a.role === "admin") return bad(res, "Les administrateurs se connectent par l’espace administrateur (admin.html).", 403);
  res.json({ token: makeToken(a) });
});
app.get("/api/admin/me", auth, (req, res) => res.json({ email: req.admin.email, nom: req.admin.nom, role: req.admin.role, mc: req.admin.mc }));
app.post("/api/admin/password", auth, (req, res) => {
  const { ancien, nouveau } = req.body || {};
  const a = db.prepare("SELECT * FROM admins WHERE id=?").get(req.admin.id);
  if (typeof ancien !== "string" || !bcrypt.compareSync(ancien, a.hash)) return bad(res, "Ancien mot de passe incorrect", 401);
  if (typeof nouveau !== "string" || nouveau.length < 10 || nouveau.length > 100) return bad(res, "Le nouveau mot de passe doit avoir au moins 10 caractères");
  if (nouveau === ancien || nouveau.toLowerCase() === a.email) return bad(res, "Choisissez un mot de passe différent");
  db.prepare("UPDATE admins SET hash=?, must_change=0 WHERE id=?").run(bcrypt.hashSync(nouveau, 12), a.id);
  audit(req, "changement de mot de passe");
  res.json({ token: makeToken(a) });
});

// ---------- Public ----------
app.get("/api/health", (_q, res) => res.json({ ok: true }));
app.get("/api/centres", (_q, res) => res.json(
  db.prepare("SELECT id,province,nom,ouvert FROM centres ORDER BY id").all().map((c) => ({ ...c, ouvert: !!c.ouvert }))));
app.get("/api/quartiers", (_q, res) => res.json(db.prepare("SELECT arrondissement,nom FROM quartiers ORDER BY id").all()));
app.get("/api/stats", (_q, res) => res.json({
  centres: db.prepare("SELECT COUNT(*) n FROM centres").get().n,
  provinces: db.prepare("SELECT COUNT(DISTINCT province) n FROM centres").get().n,
  rdv: db.prepare("SELECT COUNT(*) n FROM rdv").get().n }));
app.get("/api/suivi/:ref", (req, res) => {
  const ref = req.params.ref.toUpperCase();
  if (!REF.test(ref)) return bad(res, "Format invalide");
  const d = db.prepare("SELECT ref,etape,maj FROM dossiers WHERE ref=?").get(ref);
  d ? res.json(d) : bad(res, "Dossier introuvable", 404);
});
const MAX_RDV_PAR_JOUR = 40;
app.post("/api/rdv", (req, res) => {
  const { nom, tel, centre, date, quartier: q0 } = req.body || {};
  if (typeof nom !== "string" || nom.trim().length < 3 || nom.length > 100) return bad(res, "Nom invalide");
  const t = String(tel).replace(/\s/g, "");
  if (!/^\+?\d{8,15}$/.test(t)) return bad(res, "Téléphone invalide");
  const quartier = typeof q0 === "string" && q0.trim() ? q0.trim() : null;
  if (quartier && !db.prepare("SELECT 1 FROM quartiers WHERE nom=?").get(quartier)) return bad(res, "Quartier invalide");
  const c = db.prepare("SELECT id FROM centres WHERE id=? AND ouvert=1").get(Number(centre));
  if (!c) return bad(res, "Centre indisponible");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isNaN(Date.parse(date)) || date < new Date().toISOString().slice(0, 10)) return bad(res, "Date invalide");
  if (db.prepare("SELECT COUNT(*) n FROM rdv WHERE centre_id=? AND date=?").get(c.id, date).n >= MAX_RDV_PAR_JOUR)
    return bad(res, "Ce jour est complet, choisissez une autre date", 409);
  const r = db.prepare("INSERT INTO rdv(nom,tel,centre_id,date,quartier) VALUES (?,?,?,?,?)").run(nom.trim(), t, c.id, date, quartier);
  const numero = "RDV-" + String(r.lastInsertRowid).padStart(5, "0");
  db.prepare("UPDATE rdv SET numero=? WHERE id=?").run(numero, r.lastInsertRowid);
  res.status(201).json({ numero });
});

// ---------- Agents et administrateurs ----------
app.get("/api/admin/rdv", auth, (req, res) => {
  const q = "SELECT r.*,c.nom centre FROM rdv r JOIN centres c ON c.id=r.centre_id";
  res.json(req.query.date ? db.prepare(q + " WHERE date=? ORDER BY r.id").all(req.query.date) : db.prepare(q + " ORDER BY r.id DESC LIMIT 200").all());
});
app.put("/api/admin/dossiers/:ref", auth, (req, res) => {
  const etape = Number(req.body && req.body.etape);
  if (!Number.isInteger(etape) || etape < 0 || etape >= ETAPES) return bad(res, "Étape invalide (0 à 4)");
  const ref = req.params.ref.toUpperCase();
  if (!REF.test(ref)) return bad(res, "Format invalide");
  db.prepare("INSERT INTO dossiers(ref,etape) VALUES (?,?) ON CONFLICT(ref) DO UPDATE SET etape=excluded.etape, maj=CURRENT_TIMESTAMP").run(ref, etape);
  audit(req, "dossier mis à jour", ref + " → étape " + etape);
  res.json({ ref, etape });
});
app.get("/api/admin/stats", auth, (_q, res) => res.json({
  rdv: db.prepare("SELECT COUNT(*) n FROM rdv").get().n,
  dossiers: db.prepare("SELECT etape, COUNT(*) n FROM dossiers GROUP BY etape").all() }));

// Réservé à l'administrateur
app.put("/api/admin/centres/:id", auth, onlyAdmin, (req, res) => {
  const ouvert = req.body && req.body.ouvert;
  if (typeof ouvert !== "boolean") return bad(res, "ouvert doit être true ou false");
  const r = db.prepare("UPDATE centres SET ouvert=? WHERE id=?").run(ouvert ? 1 : 0, Number(req.params.id));
  if (!r.changes) return bad(res, "Centre introuvable", 404);
  audit(req, ouvert ? "centre rouvert" : "centre fermé", req.params.id);
  res.json({ ok: true });
});
app.get("/api/admin/agents", auth, onlyAdmin, (_q, res) =>
  res.json(db.prepare("SELECT id,email,nom,role,actif,must_change FROM admins ORDER BY id").all()));
app.post("/api/admin/agents", auth, onlyAdmin, (req, res) => {
  const { email, nom, role } = req.body || {};
  if (typeof email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 120) return bad(res, "Email invalide");
  if (typeof nom !== "string" || nom.trim().length < 2 || nom.length > 80) return bad(res, "Nom invalide");
  if (!["agent", "admin"].includes(role)) return bad(res, "Rôle invalide");
  const mail = email.trim().toLowerCase();
  if (db.prepare("SELECT 1 FROM admins WHERE email=?").get(mail)) return bad(res, "Cet email existe déjà", 409);
  const temp = tempPassword();
  db.prepare("INSERT INTO admins(email,hash,nom,role,must_change) VALUES (?,?,?,?,1)").run(mail, bcrypt.hashSync(temp, 12), nom.trim(), role);
  audit(req, "compte créé (" + role + ")", mail);
  res.status(201).json({ email: mail, motDePasseTemporaire: temp });
});
app.post("/api/admin/agents/:id/reset", auth, onlyAdmin, (req, res) => {
  const a = db.prepare("SELECT id,email FROM admins WHERE id=?").get(Number(req.params.id));
  if (!a) return bad(res, "Compte introuvable", 404);
  if (a.id === req.admin.id) return bad(res, "Utilisez « changer mon mot de passe » pour votre propre compte");
  const temp = tempPassword();
  db.prepare("UPDATE admins SET hash=?, must_change=1 WHERE id=?").run(bcrypt.hashSync(temp, 12), a.id);
  audit(req, "mot de passe réinitialisé", a.email);
  res.json({ email: a.email, motDePasseTemporaire: temp });
});
app.put("/api/admin/agents/:id", auth, onlyAdmin, (req, res) => {
  const actif = req.body && req.body.actif;
  if (typeof actif !== "boolean") return bad(res, "actif doit être true ou false");
  const a = db.prepare("SELECT id,email FROM admins WHERE id=?").get(Number(req.params.id));
  if (!a) return bad(res, "Compte introuvable", 404);
  if (a.id === req.admin.id) return bad(res, "Vous ne pouvez pas désactiver votre propre compte");
  db.prepare("UPDATE admins SET actif=? WHERE id=?").run(actif ? 1 : 0, a.id);
  audit(req, actif ? "compte réactivé" : "compte désactivé", a.email);
  res.json({ ok: true });
});
app.get("/api/admin/alertes", auth, onlyAdmin, (_q, res) => res.json({
  nonLues: db.prepare("SELECT COUNT(*) n FROM alertes WHERE lu=0").get().n,
  alertes: db.prepare("SELECT id,date,email,nom,detail,lu FROM alertes ORDER BY id DESC LIMIT 50").all() }));
app.post("/api/admin/alertes/lues", auth, onlyAdmin, (_q, res) => { db.prepare("UPDATE alertes SET lu=1 WHERE lu=0").run(); res.json({ ok: true }); });
app.post("/api/admin/alertes/:id/lu", auth, onlyAdmin, (req, res) => { db.prepare("UPDATE alertes SET lu=1 WHERE id=?").run(Number(req.params.id)); res.json({ ok: true }); });
// Un agent connecté qui ouvre une page réservée à l'administrateur
app.post("/api/agent/tentative", auth, (req, res) => {
  const page = String((req.body && req.body.page) || "").replace(/[^\w.\-\/]/g, "").slice(0, 60);
  if (req.admin.role !== "admin" && page) alerter(req.admin, "a tenté d’ouvrir la page " + page);
  res.json({ ok: true });
});
app.get("/api/admin/audit", auth, onlyAdmin, (_q, res) =>
  res.json(db.prepare("SELECT id,date,admin,action,cible FROM audit ORDER BY id DESC LIMIT 200").all()));

// Exports et sauvegarde (administrateur)
function sendCsv(res, nom, body) {
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${nom}"`);
  res.send(body);
}
app.get("/api/admin/export/rdv.csv", auth, onlyAdmin, (req, res) => {
  const rows = db.prepare("SELECT r.numero,r.nom,r.tel,r.quartier,c.province,c.nom centre,r.date,r.cree FROM rdv r JOIN centres c ON c.id=r.centre_id ORDER BY r.id").all();
  audit(req, "export rendez-vous", rows.length + " lignes");
  sendCsv(res, "rendez-vous.csv", csv(rows, ["numero", "nom", "tel", "quartier", "province", "centre", "date", "cree"]));
});
app.get("/api/admin/export/dossiers.csv", auth, onlyAdmin, (req, res) => {
  const rows = db.prepare("SELECT ref,etape,maj FROM dossiers ORDER BY ref").all();
  audit(req, "export dossiers", rows.length + " lignes");
  sendCsv(res, "dossiers.csv", csv(rows, ["ref", "etape", "maj"]));
});
app.get("/api/admin/backup", auth, onlyAdmin, async (req, res) => {
  const tmp = path.join(os.tmpdir(), "anats-backup-" + Date.now() + ".db");
  try {
    await db.backup(tmp);
    audit(req, "sauvegarde de la base téléchargée");
    res.download(tmp, "anats-sauvegarde.db", () => fs.unlink(tmp, () => {}));
  } catch (e) { console.error(e); bad(res, "Sauvegarde impossible", 500); }
});

app.use("/api", (_q, res) => bad(res, "Route inconnue", 404));
app.use(express.static(path.join(__dirname, "public")));
app.use((err, _q, res, _n) => { console.error(err); bad(res, "Erreur serveur", 500); });
app.listen(process.env.PORT || 3000, () => console.log("API ANATS prête"));
