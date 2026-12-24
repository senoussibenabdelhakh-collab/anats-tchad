// db.js – base SQLite + données de départ
const Database = require("better-sqlite3");
const bcrypt = require("bcryptjs");
const db = new Database(process.env.DB_FILE || "anats.db");
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
CREATE TABLE IF NOT EXISTS centres(
  id INTEGER PRIMARY KEY, province TEXT NOT NULL, nom TEXT NOT NULL, ouvert INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS dossiers(
  ref TEXT PRIMARY KEY, etape INTEGER NOT NULL DEFAULT 0, maj TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS rdv(
  id INTEGER PRIMARY KEY, numero TEXT UNIQUE, nom TEXT NOT NULL, tel TEXT NOT NULL,
  centre_id INTEGER NOT NULL REFERENCES centres(id), date TEXT NOT NULL,
  cree TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS idx_rdv_centre_date ON rdv(centre_id, date);
CREATE TABLE IF NOT EXISTS admins(
  id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, hash TEXT NOT NULL,
  nom TEXT, role TEXT NOT NULL DEFAULT 'agent', must_change INTEGER NOT NULL DEFAULT 0, actif INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS alertes(
  id INTEGER PRIMARY KEY, email TEXT NOT NULL, nom TEXT, detail TEXT NOT NULL, lu INTEGER NOT NULL DEFAULT 0, date TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS audit(
  id INTEGER PRIMARY KEY, admin TEXT NOT NULL, action TEXT NOT NULL, cible TEXT, date TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
`);
// Migration d'une ancienne base (compte unique = administrateur)
const cols = db.pragma("table_info(admins)").map(c => c.name);
if (!cols.includes("role")) {
  db.exec("ALTER TABLE admins ADD COLUMN nom TEXT; ALTER TABLE admins ADD COLUMN role TEXT NOT NULL DEFAULT 'admin'; ALTER TABLE admins ADD COLUMN must_change INTEGER NOT NULL DEFAULT 0; ALTER TABLE admins ADD COLUMN actif INTEGER NOT NULL DEFAULT 1;");
}

db.exec("CREATE TABLE IF NOT EXISTS quartiers(id INTEGER PRIMARY KEY, arrondissement INTEGER NOT NULL, nom TEXT NOT NULL UNIQUE);");
if (!db.pragma("table_info(rdv)").some((c) => c.name === "quartier")) db.exec("ALTER TABLE rdv ADD COLUMN quartier TEXT");
if (!db.prepare("SELECT 1 FROM centres LIMIT 1").get()) {
  const ins = db.prepare("INSERT INTO centres(province,nom) VALUES (?,?)");
  // Source : liste des 29 centres d'accueil publiée sur anats.td
  [["N’Djamena", "CAU 1er arrondissement – Farcha"], ["N’Djamena", "CAU 2e arrondissement – Klémat"], ["N’Djamena", "CAU 5e arrondissement – Gouvernorat"], ["N’Djamena", "CAU 6e arrondissement – Moursal"], ["N’Djamena", "CAU 7e arrondissement – Chagoua"], ["N’Djamena", "CAU 8e arrondissement – Ndjari"], ["N’Djamena", "CAU 10e arrondissement – Goudji"], ["N’Djamena", "Centre des transports – Djambalgato"], ["Ennedi-Est", "CAU d’Amdjarass"], ["Ennedi-Ouest", "CAU de Fada"], ["Ouaddaï", "CAU d’Abéché"], ["Guéra", "CAU de Mongo"], ["Kanem", "CAU de Mao"], ["Moyen-Chari", "CAU de Sarh"], ["Logone Occidental", "CAU de Moundou"], ["Logone Oriental", "CAU de Doba"], ["Mayo-Kebbi Est", "CAU de Bongor"], ["Mayo-Kebbi Ouest", "CAU de Pala"], ["Mandoul", "CAU de Koumra"], ["Batha", "CAU d’Ati"], ["Salamat", "CAU d’Amtiman"], ["Sila", "CAU de Goz-Beida"], ["Wadi Fira", "CAU de Biltine"], ["Lac", "CAU de Bol"], ["Tandjilé", "CAU de Laï"], ["Barh-El-Gazal", "CAU de Moussoro"], ["Tibesti", "CAU de Bardaï"], ["Borkou", "CAU de Faya"], ["Chari-Baguirmi", "CAU de Massenya"]].forEach(c => ins.run(...c));
  const d = db.prepare("INSERT INTO dossiers(ref,etape) VALUES (?,?)");
  [["CNI-2026-0001",2],["CNI-2026-0002",4],["PASS-2026-0003",1]].forEach(x => d.run(...x));
}
// Quartiers de N'Djamena par arrondissement : 71 quartiers (64 + 7 créés par décret du 31 mai 2019)
if (!db.prepare("SELECT 1 FROM quartiers LIMIT 1").get()) {
  const iq = db.prepare("INSERT INTO quartiers(arrondissement,nom) VALUES (?,?)");
  [[1, "Farcha"], [1, "Milezi"], [1, "Madjorio"], [1, "Guilmeye"], [1, "Djougoulier"], [1, "Karkandjeri"], [1, "Amsinéné"], [1, "Massil Abcoma"], [1, "Zaraf"], [1, "Allaya"], [1, "Ardeb-Timan"], [2, "Djamba Ngato"], [2, "Mardjandaffack"], [2, "Bololo"], [2, "Goudji"], [2, "Klémat"], [3, "Gardolé 1"], [3, "Ambassatna"], [3, "Ardep Djoumal"], [3, "Sabangali"], [3, "Kabalaye"], [3, "Djambalbarh"], [4, "Repos"], [4, "Naga I"], [4, "Naga II"], [4, "Blabine"], [5, "Ridina"], [5, "Am-Riguebé"], [5, "Champ de Fils"], [6, "Moursal"], [6, "Paris-Congo"], [7, "Chagoua"], [7, "Dembé"], [7, "Ambatta"], [7, "Boutalbagara"], [7, "Kourmanadji"], [7, "Atrone"], [7, "Amtoukoui"], [7, "Habena"], [7, "Gassi"], [7, "Kilwiti"], [7, "Ambatta 2"], [7, "Dembé 2"], [8, "Diguel"], [8, "Ndjari"], [8, "Angabo"], [8, "Zaffaye-Est"], [8, "Zaffaye-Ouest"], [8, "Machaga"], [8, "Amtoukougne Koudou"], [9, "Walia"], [9, "Ngoumna"], [9, "Digangali"], [9, "Ngueli"], [9, "Kabé"], [9, "Toukra"], [9, "Gardolé 2"], [9, "Toukra Massa"], [10, "Gozator"], [10, "Goudji-Charfa"], [10, "Ouroula"], [10, "Gaoui"], [10, "Lamadji"], [10, "Sadjeri"], [10, "Achawayil"], [10, "Fondoré"], [10, "Djaballiro"], [10, "Hillé Houdjaj"], [10, "Tamon Kessa"], [10, "Wouroulou 2"], [10, "Kalatchou Sadjéré"]].forEach((q) => iq.run(...q));
}
// Premier administrateur (variables d'environnement obligatoires). Email toujours en minuscules.
if (process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD) {
  const mail = process.env.ADMIN_EMAIL.trim().toLowerCase();
  if (!db.prepare("SELECT 1 FROM admins WHERE email=?").get(mail)) {
    db.prepare("INSERT INTO admins(email,hash,nom,role) VALUES (?,?,?,'admin')")
      .run(mail, bcrypt.hashSync(process.env.ADMIN_PASSWORD, 12), "Administrateur");
  }
}
module.exports = db;
