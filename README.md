# Plateforme ANATS Tchad

Site web (React) + API (Node.js, Express, SQLite) pour suivre un dossier de titre sécurisé,
trouver un centre d'accueil par province et prendre rendez-vous. Espace agent protégé par JWT.

## Installation
    npm install
    cp .env.example .env      # puis modifier JWT_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD
    export $(grep -v '^#' .env | xargs)
    node server.js            # http://localhost:3000

Espace agent : http://localhost:3000/#admin

## Structure
    server.js        routes de l'API, sécurité, authentification
    db.js            schéma SQLite et données de départ (29 centres ANATS)
    public/index.html  frontend (HTML, CSS, JavaScript, React)
    .env.example     variables d'environnement

## Routes
    GET  /api/centres              liste des centres
    GET  /api/suivi/:ref           étape d'un dossier
    POST /api/rdv                  créer un rendez-vous
    POST /api/admin/login          connexion agent (JWT)
    GET  /api/admin/rdv            rendez-vous (JWT)
    PUT  /api/admin/dossiers/:ref  changer l'étape (JWT)
    PUT  /api/admin/centres/:id    ouvrir / fermer un centre (JWT)
    GET  /api/admin/stats          statistiques (JWT)
    GET  /api/stats                compteurs publics (centres, provinces, rendez-vous)
    --- administrateur seulement ---
    GET/POST /api/admin/agents     lister / créer un compte (mot de passe temporaire)
    POST /api/admin/agents/:id/reset  réinitialiser un mot de passe
    PUT  /api/admin/agents/:id     activer / désactiver un compte
    POST /api/admin/password       changer son mot de passe (obligatoire à la 1re connexion)
    GET  /api/admin/audit          journal des actions
    GET  /api/admin/export/rdv.csv | dossiers.csv   exports Excel
    GET  /api/admin/backup         télécharger la base SQLite

## Publication sur GitHub Pages (site public, données de démonstration)
Le dossier `docs/` contient une copie de `public/index.html`. Sur GitHub :
Settings > Pages > Source : "Deploy from a branch" > Branch : main, dossier /docs > Save.
Le site sera à l'adresse https://VOTRE-NOM.github.io/NOM-DU-DEPOT/
GitHub Pages ne fait pas tourner Node : sans backend, le suivi, les centres et les rendez-vous
utilisent les données de démonstration, et l'espace agent n'est pas disponible.
Pour le site complet, hébergez server.js ailleurs (Render, Railway, Fly.io ou un VPS).

## Hébergement du backend (Render)
1. Poussez le dépôt sur GitHub.
2. render.com > New > Blueprint > choisir le dépôt. Render lit render.yaml.
3. Saisir ADMIN_EMAIL, ADMIN_PASSWORD (mot de passe fort) et CORS_ORIGIN (https://VOTRE-NOM.github.io).
4. Après le déploiement, tester https://VOTRE-API.onrender.com/api/health puis /api/centres.
5. Dans docs/index.html, décommenter window.API_URL et mettre https://VOTRE-API.onrender.com/api, puis pousser.
Alternative sans plan payant : Render sans disque (la base SQLite est alors effacée à chaque redémarrage).

## Comptes et rôles
Le premier compte (ADMIN_EMAIL / ADMIN_PASSWORD) est administrateur. Il crée ensuite un compte par agent
(onglet Agents) : un mot de passe temporaire s'affiche une seule fois, l'agent doit le changer à la 1re connexion.
Agent : consulte les rendez-vous, met à jour les dossiers. Administrateur : tout, plus centres, comptes, journal, exports, sauvegarde.

## Langues
Le site public est bilingue français / arabe (bouton en haut à droite, lecture de droite à gauche en arabe).
Le choix est mémorisé dans le navigateur. L'espace agent reste en français.
Les textes arabes sont dans le dictionnaire AR de public/index.html : à faire relire par un locuteur natif avant la mise en ligne.

## Trois parties séparées
    /index.html   site public (usagers), bilingue FR/AR
    /agent.html   espace agent : rendez-vous, dossiers, mot de passe
    /admin.html   espace administrateur : alertes, centres, agents, journal, exports, sauvegarde
Chaque rôle a sa propre page de connexion et son propre jeton. Un agent qui tente d'entrer côté administrateur
(connexion à admin.html, ouverture de la page déjà connecté, ou appel d'une fonction réservée) est refusé
et l'administrateur reçoit une alerte « <nom> veut entrer dans votre partie » dans admin.html (mise à jour toutes les 10 s).
Les pages agent.html et admin.html ne sont pas indexées par les moteurs de recherche et ne sont pas liées depuis le site public
(sauf « Espace agent » en pied de page). Elles nécessitent le serveur Node : elles ne fonctionnent pas sur GitHub Pages seul.

## Email à chaque alerte
Renseigner dans .env (ou dans les variables de l'hébergeur) : SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM,
et ALERT_EMAIL (adresses séparées par des virgules ; sinon les emails des administrateurs actifs). PUBLIC_URL ajoute un lien vers admin.html.
Sans SMTP_HOST, les alertes restent visibles dans admin.html mais aucun email n'est envoyé. Un échec d'envoi n'empêche jamais l'application de répondre.

## Quartiers de N'Djamena
71 quartiers répartis dans les 10 arrondissements (table `quartiers`, route GET /api/quartiers) : les 64 quartiers historiques
+ les 7 créés par le décret du 31 mai 2019. Les listes les plus récentes de Wikipédia en mentionnent quelques autres
(ex. Guinébor, Antona, Matabono) non confirmés par un texte officiel : à vérifier auprès de la Mairie de N'Djamena avant ajout.
Les arrondissements 3, 4 et 9 n'ont pas de centre dans la liste officielle de l'ANATS.
