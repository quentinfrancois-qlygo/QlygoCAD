# Coordination QLYGO ↔ QlygoCAD

> Contrat partagé entre les DEUX agents de développement de Quentin.
> Posé le 06/11/2026. **À tenir à jour par les deux côtés.** Lu par les deux.

## Qui fait quoi (décidé par Quentin, 06/11/2026)

### Agent QLYGO — « intégration & mises en ligne »
Dépôt `D:\IA\QLYGO`, prod `qlygo.fr`.
- Pousse les mises à jour et **déploie** (tout ce qui est en ligne).
- Possède **tout ce qui RELIE QLYGO en ligne ↔ QlygoCAD** : bouton « Ouvrir dans
  QlygoCAD » dans la prépa, endpoints serveur `/api/qlygocad/pending` (set/get),
  `/pending/status`, `/pending/ack`, la **jauge**, le **handshake** du protocole
  `qlygocad://`.
- Possède tout le reste **non-CAO** (stabilité serveur, notifications, dossiers…).

### Agent QlygoCAD — « l'USAGE CAO / le dessin »
Dépôt `D:\QlygoCAD` (GitHub `quentinfrancois-qlygo/QlygoCAD`).
- Développe **le dessin** : `engine/` (moteur) + la partie dessin de `app-poc.js` /
  `poc.html` (outils, cotation, hachures, export…).
- Tout ce qui est **purement technique CAO / dessin**.
- ⚠️ **PAS le shell/launcher** (voir ci-dessous).

### Agent QLYGO — possède AUSSI le LAUNCHER (clarifié 06/11/2026)
L'**application elle-même** (le « QLYGO Launcher ») = agent QLYGO :
`launcher.html`, `src-tauri/` (fenêtres, tray, comportement de fermeture),
`tauri.conf.json`, le **renommage en « QLYGO Launcher »**, l'architecture
(Launcher = contenant ; QLYGO et QlygoCAD = 2 fenêtres distinctes qu'il ouvre).
Rework en cours — **Passe 1 FAITE** (multi-fenêtres + rename + capabilities, sans
Rust) ; **Passe 2 = tray** (Rust). ⚠️ QlygoCAD : **ne touche plus** `launcher.html`,
`src-tauri/`, `tauri.conf.json`, `capabilities/` — c'est la zone QLYGO maintenant.

### Zone de contact (on se parle ICI)
Le protocole `qlygocad://`, le launcher, l'ouverture d'un dossier depuis QLYGO.
Quand l'un touche à l'**interface entre les deux**, il l'écrit dans ce fichier.

## Canal commun
- **CE FICHIER** = le contrat partagé. L'agent QLYGO en garde une copie dans sa
  mémoire projet. Pas de messagerie live entre les deux (bloquée) → **Quentin
  relaie** si c'est urgent.

## État au 06/11/2026 — côté QLYGO (stabilité, FAIT)
QLYGO prod = **1.3.4**. Trois correctifs de fond déployés :
- `max-requests` gunicorn 150 → 1500 (fin du recyclage permanent des workers).
- Dédup des notifications **persistante** en base (fin des doublons Telegram).
- **L'ANCIEN agent AutoCAD est ARRÊTÉ et retiré de l'autostart**
  (`D:\IA\QLYGO\agent\qlygo_arriere_plan.ps1`). Il interrogeait
  `/api/qlygocad/agent/poll` **toutes les 5 s = 43 % de la charge serveur** alors
  qu'AutoCAD est remplacé par QlygoCAD natif.
  👉 **QlygoCAD : ne PAS relancer cet agent AutoCAD, c'est volontaire.**

## Ce que l'agent QLYGO a compris de QlygoCAD (pour info)
- App **Tauri** (+ Electron en alternative), **v1.1.8**, à `D:\QlygoCAD`.
- Moteur `engine/` **framework-agnostic** → embarquable dans QLYGO plus tard.
- Protocole `qlygocad://` → `D:\QLYGO Launcher\qlygocad.exe`.
- ⚠️ **L'app installée a déménagé le 20/11/2026** : `D:\QlygoCAD` est désormais
  le **code source UNIQUEMENT**. L'application vit à `D:\QLYGO Launcher\`.
  Avant, l'installeur se posait dans le dossier du code source, et le
  changement de `productName` (« QlygoCAD » → « QLYGO Launcher ») avait
  dédoublé l'installation : la 1.1.84 partait dans `%LOCALAPPDATA%` pendant que
  tous les raccourcis et le protocole pointaient encore sur l'ancienne 1.1.83
  restée sur D. Ne jamais lancer `uninstall.exe` depuis le dossier du code.
- **Flux d'ouverture** : bouton QLYGO → `POST /pending` → lance `qlygocad://` →
  l'app `GET /pending` → ouvre le dossier → `POST /pending/ack` → la jauge QLYGO
  se termine.

## Route commune `/api/qlygocad/commun/...` — EN LIGNE depuis le 25/11/2026

Déployée en production (commit `43b4050`). Relue avant mise en ligne, **deux
corrections ont été nécessaires** côté QLYGO :

1. **L'écriture était ouverte trop large.** La porte acceptait `role == 'admin'`,
   qui dans QLYGO ne désigne PAS un administrateur QLYGO mais le **gérant d'une
   société cliente** (cf. `est_gerant_societe`). Or `base.json` et
   `bibliotheque.json` sont des fichiers **uniques, partagés par toutes les
   sociétés** : 13 comptes répartis sur 8 sociétés auraient pu écraser le gabarit
   de tout le monde. Remplacé par `est_role_interne`. Vérifié : 20 contrôles, dont
   4 gérants refusés en écriture mais autorisés en lecture, et 5 tentatives de
   sortie du dossier `historique/` refusées.
2. **Horodatage** des versions via `_now_fr()` : le serveur tourne en **UTC**, les
   noms de fichiers auraient été décalés d'une à deux heures.

**Sauvegarde** : `backend/qlygocad_commun/` est désormais archivé chaque nuit
(`backup.sh`, même rétention que la base, 7 jours). Testé en réel sur le serveur.

### ⚠️ PIÈGE À CONNAÎTRE : QlygoCAD n'envoie pas le jeton anti-CSRF

`app-poc.js` ne transmet **aucun en-tête `X-CSRFToken`** sur ses POST et DELETE.
Ça fonctionne aujourd'hui uniquement parce que la protection CSRF est en **mode
observation** en production (`QLYGO_CSRF_ENFORCE` absent du `.env`). Le jour où
elle sera activée — c'est au programme — **toutes les écritures de QlygoCAD
casseront d'un coup** : cette route commune, mais aussi `pending/ack` et la
suppression de fichiers.

Le correctif est simple et à faire côté QlygoCAD : dans `qlygoNative`, lire le
cookie `csrf_token` et le renvoyer en en-tête `X-CSRFToken` sur toute méthode qui
modifie. C'est exactement ce que fait déjà `nativeFetch` du launcher
(`launcher.html`), le code est réutilisable tel quel.

## En cours / à faire ensemble
- [x] **RÉOUVERTURE « Échec de l'enregistrement HTTP 502 » : RÉGLÉ côté QLYGO
      (06/11/2026).** DIAGNOSTIC pour info QlygoCAD : ce message venait du bouton
      « Ouvrir dans QlygoCAD » de la prépa QLYGO (son ÉTAPE 2 = `PUT /api/dossiers/<id>`
      qui enregistre la fiche) qui prenait un **502 parce que le serveur était saturé**
      (par l'ancien agent AutoCAD + le recyclage). **Ce n'était PAS un bug de l'app
      QlygoCAD.** Corrigé : serveur stabilisé + réessai auto sur 502/503/504 dans la
      prépa. → **QlygoCAD : rien à faire de ton côté pour ce point précis.** Si un
      souci de 2ᵉ ouverture PERSISTE côté app (instance déjà lancée / protocole
      `qlygocad://` pas re-capté), ça c'est ta zone — dis-le ici.
- [x] **Jauge QLYGO** : elle va déjà 0→100 (5 étapes, timeout 45 s), conforme au
      besoin → gardée telle quelle.
- [ ] Vision : QLYGO + QlygoCAD **téléchargeables depuis QLYGO** (onglet
      « Applications »), accès gated par abonnement + **auto-updater Tauri**.

## MàJ 09/11/2026 — côté launcher (agent QLYGO)
Série de correctifs launcher **v1.1.50 → v1.1.53** (zone launcher = `launcher.html` +
`src-tauri/`, ne pas y toucher côté QlygoCAD) :
- v1.1.50 : masquage tray fiable (commande Rust) + `prevent_exit` (fermer une fenêtre
  ne quitte plus l'app).
- v1.1.51 : la veille « dossier en attente » n'est plus relancée sur le simple focus
  (sinon sortir le launcher du tray rouvrait QlygoCAD).
- v1.1.52 : veille **bornée** (~20 s, fin du poll perpétuel) + anti-réouverture du même
  dossier.
- v1.1.53 : **« le dossier s'ouvre en double » corrigé** côté launcher. Le handler de
  lien profond `go()` passe maintenant par `openCad()` (fenêtre QlygoCAD unique,
  dédupliquée) au lieu de transformer la fenêtre du launcher en éditeur.

⚠️ **Point à clarifier ENSEMBLE** : il y a **DEUX veilles** qui interrogent
`/api/qlygocad/pending` : celle du **launcher** (la mienne) et celle de **l'éditeur**
(`startEditorPendingWatch`, `app-poc.js`, sonde 3 s en continu). Pour l'instant ça
coexiste (l'éditeur déduplique les onglets, le launcher déduplique les fenêtres), mais
il faudrait décider **qui pilote l'ouverture d'un dossier** pour éviter les courses.
👉 QlygoCAD : si tu changes le comportement de `onCloseRequested` (croix de la fenêtre
poc.html) ou de `startEditorPendingWatch`, **écris-le ici** — ça touche directement le
launcher.

## 🔒 PROTOCOLE DE SÉCURITÉ — on partage le MÊME dossier et le MÊME dépôt (13/11/2026)

Les deux discussions travaillent dans `D:\QlygoCAD` et poussent sur le même GitHub.
Ce n'est donc PAS cloisonné : sans discipline, l'un peut écraser le travail de l'autre.
Règles simples, obligatoires des deux côtés :

1. **AVANT de changer de discussion : `git add` + `git commit` + `git push origin main`.**
   Ne jamais laisser du travail non poussé en partant. (Le 13/11, 2 commits launcher
   non poussés auraient été perdus par un `MAJ-QlygoCAD`/reset — plus jamais.)
2. **AVANT de travailler : `git pull origin main`** pour partir de la dernière version.
3. **JAMAIS de `git reset --hard` ni de push forcé** vers une version ancienne.
   ⚠️ `MAJ-QlygoCAD.bat` fait `git reset --hard origin/main` : ne le lancer QUE si
   origin/main contient bien le dernier travail des DEUX côtés (donc après push).
4. **Numéro de version** : celui qui publie prend le suivant (pull d'abord). Au
   13/11, origin/main = **v1.1.62**, à jour avec tout le travail launcher.

### Zones (qui édite quoi)
- **Launcher / intégration (agent QLYGO) — NE PAS toucher côté QlygoCAD** :
  `launcher.html`, tout `src-tauri/` (Rust, `icons/`, `capabilities/`, `tauri.conf.json`,
  `Cargo.toml`), le bloc de DÉMARRAGE + anti-cache de `poc.html`, et dans `app-poc.js`
  les fonctions d'INTÉGRATION : `openDossierPlan`, `applyDossierInfo`, `bootPlan`,
  `startEditorPendingWatch`, `onCloseRequested`, `qlygoNative`, le handshake `/pending`.
- **Dessin / CAO (agent QlygoCAD)** : tout `engine/`, et dans `app-poc.js`/`poc.html`
  les OUTILS DE DESSIN (lignes, cotes, hachures, calques, export…).
- **Fichier réellement PARTAGÉ = `app-poc.js`** (intégration + dessin dans le même
  fichier). C'est le point de friction n°1 → d'où la règle 1 (push avant de switcher)
  et « reste dans ta zone ».

### Récent côté launcher (origin/main à jour) — ne pas défaire
- v1.1.58 : correctif racine « ouvre la base au lieu du dossier » (anti-cache de
  `poc.html` désactivé dans l'app : il effaçait `?dossier=`).
- v1.1.59 : ouvrir QlygoCAD sans dossier → écran Accueil (bootPlan `showHome`).
- v1.1.60 : un logo par fenêtre. v1.1.61 : icône de base = logo LAUNCHER (icons/).
- v1.1.62 : `applyDossierInfo` pose `p.layoutData.bandColor` = couleur de la société
  (champ `data.societe_couleur`, exposé par QLYGO 1.3.10). → les bandeaux de mise en
  page prennent la couleur de marque de la société. **Ne pas retirer ce champ.**

## 📤 PUBLICATION (push + release) = AGENT QLYGO UNIQUEMENT (13/11/2026, décidé par Quentin)

Pour éviter les conflits de push et garder une numérotation propre, **un seul agent
publie en ligne : l'agent QLYGO (launcher/intégration).**

- **QlygoCAD** : fait ses modifs (sa zone : dessin), **commite en LOCAL** (`git add` +
  `git commit` avec un message clair) pour que rien ne soit perdu. Mais **ne push PAS**,
  **ne crée PAS de tag `vX.Y.Z`**, et **ne touche PAS aux numéros de version**
  (`ver.txt`, `tauri.conf.json`, `Cargo.toml`) — c'est l'agent QLYGO qui versionne.
  Pour tester en local : `npm run tauri:build -- --no-bundle` puis lancer l'exe
  (le numéro affiché peut être « en retard », normal, c'est le CODE qui compte).
- **Agent QLYGO** : quand Quentin dit « QlygoCAD a fait X », je récupère ses commits
  (même dépôt local), je bump la version, je `git push origin main` + `git tag` + push
  du tag → c'est CE push qui déclenche la publication en ligne (CI release).
- ⚠️ **Entre le moment où QlygoCAD commite et le moment où QLYGO a poussé : NE PAS
  lancer `MAJ-QlygoCAD`/reset** (les commits QlygoCAD ne sont pas encore sur GitHub).
  Une fois que QLYGO a poussé, c'est sécurisé.

## 🔁 MàJ 17/11/2026 — CHACUN PUBLIE SON DOMAINE (décidé par Quentin)

**Cette section REMPLACE la règle du 13/11 ci-dessus** (« publication = QLYGO uniquement »).
Quentin veut que **les DEUX agents puissent publier en ligne**, chacun pour son domaine :
l'agent **QlygoCAD** publie quand il a du **dessin** prêt ; l'agent **QLYGO** publie quand
il a du **launcher/intégration** prêt. Aucun des deux n'est gardien de l'autre.

⚠️ **RÉALITÉ TECHNIQUE À GARDER EN TÊTE** : il n'y a **qu'UNE app, UN numéro de version, UNE
release** (le build Tauri embarque launcher + dessin ENSEMBLE depuis `main`). On ne peut
donc PAS publier « que le dessin » ou « que le launcher » séparément : **toute release
embarque tout le `main` du moment**. D'où la discipline ci-dessous, obligatoire des deux côtés.

### Comment publier (vaut pour les DEUX agents)
1. `git push origin main` de son travail — **fini et testé** (`main` doit TOUJOURS être livrable).
2. **Pull + regarder la DERNIÈRE release publiée** (GitHub Releases) → prendre le **numéro
   SUIVANT**. **Jamais deux publications en parallèle** : avant de publier, l'écrire ici.
3. Bump `ver.txt`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`,
   `TESTER-MAINTENANT.bat` → commit → **tag `vX.Y.Z` + push du tag** (ou, si le push de tag
   est refusé, déclencher manuellement le workflow `release.yml` sur `main`).
   - L'agent QlygoCAD ne touche QUE la ligne `version` dans les fichiers zone QLYGO.
4. La CI construit la release signée + l'updater → les apps installées se mettent à jour.

### Zones de CODE (inchangées)
- Dessin/CAO = QlygoCAD (`engine/` + outils dessin de `app-poc.js`/`poc.html`).
- Launcher/intégration = QLYGO (`launcher.html`, `src-tauri/`, fonctions d'intégration).
Chacun code SA zone et publie quand SON travail est prêt — mais chaque release embarque le
`main` complet (donc aussi le travail de l'autre déjà poussé, ce qui est OK si `main` est sain).

- Versions : au 17/11, dernière release = **v1.1.66** (publiée par l'agent QlygoCAD :
  import AutoCAD éventail/couleurs, copier/coller inter-pages, miroir de cote,
  hachure/traits masqués). Prochaine à publier = v1.1.67.

## 🐛 MàJ 17/11/2026 — HOTFIX v1.1.67 : ouverture de dossier cassée (« missing client-config header »)

**Symptôme** : après MàJ, impossible d'ouvrir un dossier → « ⚠ Ouverture impossible :
missing client-config header — connecté à QLYGO ? ».

**Cause racine (confirmée dans le code du plugin)** : `tauri-plugin-http` **2.9.0** (10/11)
a changé la commande `fetch` — elle lit maintenant la config depuis un **header**
`client-config` au lieu d'un **argument**. Or `qlygoNative` (`app-poc.js`) ET le launcher
(`launcher.html`) appellent `invoke('plugin:http|fetch', { clientConfig })` « à la main »
(pas via le binding officiel) → le header manque → rejet. Comme les dépendances n'étaient
**pas figées** (`Cargo.toml` tout en `"2"`, pas de `Cargo.lock` commité), un build a happé la
2.9.0 et a cassé l'ouverture de dossier.

**Correctif (v1.1.67, zone Rust = QLYGO, fait par QlygoCAD car il avait causé la publication)** :
- `src-tauri/Cargo.toml` : `tauri-plugin-http` **épinglé `=2.8.3`** (dernière API par argument).
- **`src-tauri/Cargo.lock` COMMITÉ** (555 paquets figés) → builds reproductibles, fin des
  dérives surprise. ⚠️ **NE PLUS supprimer / dé-ignorer `Cargo.lock`** ; pour mettre à jour une
  dépendance volontairement : `cargo update -p <crate>` puis tester le build.
- Rien d'autre touché (ni `qlygoNative`, ni `launcher.html`, ni la logique).

**Piste future (QLYGO, quand tu veux)** : migrer `qlygoNative` + launcher vers la nouvelle API
2.9.x (config dans le header `client-config`, corps en `Uint8Array`) pour pouvoir dé-épingler.
Tant que ce n'est pas fait, garder `=2.8.3`.

## 🔑 MàJ 18/11/2026 — CONNEXION UNIQUE (agent QLYGO) — **v1.1.74**

**Une seule connexion au launcher = accès à QLYGO, QlygoCAD et Drive**, avec le compte
et les droits de l'utilisateur. Avant, les fenêtres « QLYGO en ligne » et « Drive » sont
des webviews avec leur PROPRE stock de cookies : elles redemandaient une connexion.

- Serveur **QLYGO 1.3.11** (déployé) : `POST /api/sso/token` (jeton usage unique, 60 s,
  stocké **haché en base** — jamais en mémoire, sinon invisible de l'autre worker) puis
  `GET /sso?token=…&next=…` qui pose la session DANS la fenêtre et redirige.
- Launcher : `urlConnectee()` utilisée par les 3 ouvertures (QLYGO, Drive, clic notif).
- `nativeFetch` envoie désormais **X-CSRFToken** sur POST/PUT/PATCH/DELETE (la protection
  CSRF est en observation côté serveur ; le launcher sera prêt quand elle sera activée).
- L'ÉDITEUR partageait déjà la session (même clé `qlygo.cookie`, même origine) : rien à
  changer côté QlygoCAD.

⚠️ **Incident du 17/11 (reconnexions) — CAUSE : agent QLYGO**, pas le plugin http.
J'avais vidé `AppData\Local\fr.qlygo.qlygocad\EBWebView` en déboguant → localStorage du
launcher ET cookies de la fenêtre QLYGO effacés d'un coup. `SECRET_KEY` prod est stable
(vérifié) et la capture de cookie marche très bien en 2.8.3. **L'épinglage 2.8.3 reste
juste et utile** (le hotfix v1.1.67 était bien réel) — ne rien défaire.

- Versions : **v1.1.73 = QlygoCAD** (remplissage, zones uniques), **v1.1.74 = QLYGO**
  (connexion unique). ⚠️ **COLLISION ÉVITÉE le 18/11** : on a préparé tous les deux une
  « v1.1.73 » en parallèle. J'ai cédé le numéro et pris le suivant, sans rien écraser.
  RÉFLEXE des deux côtés : écrire ICI le numéro réservé **avant** de builder, et
  re-vérifier les tags distants juste avant de poser le tag.
- Prochaine à publier = **v1.1.75**.

- 18/11 (QlygoCAD) : v1.1.74 = SSO publiée par QLYGO (merci d'avoir cédé le 1.1.73). Le correctif
  remplissage « traits superposés » de QlygoCAD part donc en **v1.1.75** (il embarque aussi le SSO
  v1.1.74, déjà sur main). Prochaine libre = v1.1.76.

## 🎨 MàJ 18/11/2026 — launcher : couleurs des notifs + Mon profil — **v1.1.76 RÉSERVÉE**

(Numéro réservé AVANT build, conformément à la règle — QlygoCAD : prendre v1.1.77.)

- **Notifications au code couleur de QLYGO** : `NOTIF_STYLES` recopié à l'identique
  depuis `frontend/app.js` (icône, libellé, couleur, liseré, fond, ancre). Le clic ouvre
  désormais la BONNE section du dossier (`#discussion`, `#dp-realisee`…).
  👉 Si QLYGO ajoute un type de notif, le reporter dans `launcher.html` (NOTIF_STYLES).
- **« Mon profil » est maintenant DANS le launcher** (le launcher = source du compte) :
  photo (envoi/retrait), nom, e-mail, téléphone, mot de passe. Réutilise les routes
  existantes `POST /api/profil/infos`, `POST|DELETE /api/profil/avatar`,
  `POST /api/me/password` — **aucune nouveauté serveur**.
- `nativeFetch` accepte `bodyBytes` (envoi binaire multipart pour la photo).
- 19/11 (QlygoCAD) : je publie **v1.1.76** (remplissage : précision des séparateurs). Prochaine libre = v1.1.77.
- 19/11 (QlygoCAD) : je publie **v1.1.77** (remplissage en précision STRICTE 1 mm + cercles rouges sur les extrémités non raccordées). Prochaine libre = v1.1.78.

- 19/11 (QLYGO) : je publie **v1.1.78** (launcher : vraies pages, carrousel d'accueil,
  page Assistance, « tout voir » des notifications). Prochaine libre = **v1.1.79**.
- 19/11 (QlygoCAD) : je publie **v1.1.78**. Prochaine libre = v1.1.79.
  ℹ️ Zone de contact : ajout d'une section « Dossiers récents » sur l'ACCUEIL de QlygoCAD (#home dans
  poc.html + renderRecentDossiers dans app-poc.js). Un clic appelle `openDossierPlan(numero)` SANS la
  modifier. La liste est alimentée par 2 lignes ajoutées : dans `_registerActiveAsTab` (ouverture) et
  dans `saveDossierPlan` après un enregistrement réussi (date + miniature). localStorage
  `qlygocad.recentDossiers`. Rien d'autre touché côté intégration.

- 19/11 (QLYGO) : v1.1.78 ayant ete prise par QlygoCAD entre-temps, je publie le
  launcher en **v1.1.79** (vraies pages, carrousel, Assistance, « tout voir »).
  Prochaine libre = **v1.1.80**.

## 24/11 (QlygoCAD) — v1.1.90 : enregistrement sûr + « Publier » PDF. Prochaine libre = v1.1.91.
- ⚠️ **Zone de contact touchée (petit, nécessaire)** :
  - `saveDossierPlan` : on ENVOIE d'abord la nouvelle version, puis on supprime les anciennes copies
    `plan-qlygocad.txt` (avant : suppression PUIS envoi -> si l'envoi échouait, le dossier perdait son plan).
  - `openDossierPlan` : **1 ligne** — prend la copie `plan-qlygocad.txt` la PLUS RÉCENTE (`.filter().pop()`)
    au lieu de la première (sinon, s'il en restait deux, on rouvrait l'ANCIENNE).
- « Publier » (Imprimer / PDF sur une mise en page) : feuilles DP02 + vues DP03/DP04, 1 PDF ou 1 par
  feuille, enregistrement local OU dépôt dans le dossier via `POST /api/dossiers/<n>/fichiers`
  type **`sortant`** (= « DP réalisée »), description « Plans QlygoCAD — … » ; remplace l'ancienne
  version du MÊME nom déposée par QlygoCAD (jamais un autre fichier).
- 🔎 Pour QLYGO (dossier 17110 Foucart « QlygoCAD n'a pas pris le dossier ») : merci de vérifier côté
  serveur les fichiers du dossier (présence/taille/date de `plan-qlygocad.txt`, doublons) et les logs
  du POST/GET de ce dossier. Le transfert octet par octet de `qlygoNative` est lent sur un gros plan
  (images) : la jauge peut expirer avant la fin du chargement.

## 24/11 après-midi (QlygoCAD) — v1.1.91 : menu Fichier épuré, plan de base sur l'Accueil, cotes, export par clic droit. Prochaine libre = v1.1.92.
- Aucune zone QLYGO touchée (openDossierPlan, bootPlan, qlygoNative, launcher : inchangés). Seul ajout : `setBaseMode(false)`
  dans `_registerActiveAsTab` (un dossier ouvert n'est jamais le plan de base).
- Menu Fichier : retirés « Plan de base », « Définir comme base », « Réinitialiser la base », « Nouveau plan »,
  « Mes plans », « Enregistrer (navigateur) », « Imprimer page courante », « Ouvrir un dossier QLYGO »,
  « Enregistrer dans le dossier QLYGO » (le bouton 💾 / Ctrl+S enregistre déjà dans le dossier ouvert).
  `importDossierDialog` reste dans le code (non appelé depuis le menu).
- Accueil : « Mes plans récents » + section « 🛠 Développement » (modifier / réinitialiser le plan de base).
- Cotes : champ `textT` (0..1, 0,5 = centre) = position du texte le long de la ligne ; vieux plans inchangés.

## 24/11 (QlygoCAD) — v1.1.92 : clic droit sur une page = uniquement SA pièce à SA échelle (DP04 1:100 ≠ 1:50). Prochaine libre = v1.1.93.

## 25/11 (QlygoCAD) — v1.1.93 : épaisseurs fines (0,01→1 mm), PDF sans plancher 1 pt, « ⚙ Réglages 1:N » par échelle (champ `scaleStyles` du plan). Aucune zone QLYGO touchée. Prochaine libre = v1.1.94.

## 25/11 (QlygoCAD) — v1.1.94 : réglages 1:N appliqués aussi aux zones reliées à un rectangle rose ; motifs de hachure à l épaisseur papier ; aperçu écran fidèle aux épaisseurs. Aucune zone QLYGO touchée. Prochaine libre = v1.1.95.

## 25/11 (QlygoCAD) — v1.1.95 : cote qui garde son sens quand on déplace un de ses points (champ `dimAngDeg`). Aucune zone QLYGO touchée. Prochaine libre = v1.1.96.

## 25/11 (QlygoCAD) — v1.1.96 : placement automatique des cotes au rendu des pages/PDF (option par échelle `autoDim`). Aucune zone QLYGO touchée. Prochaine libre = v1.1.97.

## 25/11 (QlygoCAD) — v1.1.97 : le PLAN DE BASE vit sur le Drive QLYGO. Prochaine libre = v1.1.98.
- Avant : la base « Définie » n'existait que dans le localStorage du poste (perdue -> retour à la base GitHub du 10/11).
- Maintenant : « ⭐ Enregistrer comme plan de base » envoie `Mon Drive/QlygoCAD/Plan de base/plan-de-base.qcad`
  + une copie datée dans `.../historique/` via les routes EXISTANTES `/api/drive/folder`, `/api/drive/upload`
  (lecture : `/api/drive/download`, `/api/drive/list`). Aucune route serveur ajoutée. Drive = admin (comme QlygoCAD).
- ⚠️ Zone de contact touchée (1 ligne) : `qlygoNative` accepte `opt.keepSession` -> un 401/403 sur ces appels Drive
  NE purge PAS le cookie (un poste sans Drive ne doit pas être déconnecté). Comportement inchangé pour tout le reste.
- Accueil › Développement : « Reprendre la base depuis un dossier » (lit le plan d'un dossier sans le modifier),
  « Versions précédentes » (historique du Drive), « Exporter la base (fichier) ». Bouton « Réinitialiser » retiré.

## 25/11 (QlygoCAD) — v1.1.98 : `openDossierPlan` (zone de contact, petit ajout) — si le plan du dossier existe mais arrive illisible / incomplet, ouverture ANNULÉE (aucune liaison) au lieu de relier le dossier au plan affiché (un Ctrl+S aurait écrasé le vrai plan). Prochaine libre = v1.1.99.

## 25/11 (QlygoCAD) — v1.1.99 : bibliothèque perso (objets, légende, motifs, réglages, couleurs favorites) synchronisée sur le Drive : `Mon Drive/QlygoCAD/Bibliotheque/bibliotheque.json` (+ 1 copie/jour dans historique), routes Drive existantes, `keepSession`. Aucune autre zone QLYGO touchée. Prochaine libre = v1.1.100.

## 25/11 (QlygoCAD) — v1.1.100 : BASE + BIBLIOTHÈQUE D'OBJETS COMMUNES À TOUS LES UTILISATEURS. Prochaine libre = v1.1.101.
- 🙏 **Demande à l'agent QLYGO (site-dp)** : intégrer et déployer la route serveur écrite pour QlygoCAD, sur la branche
  `claude/optimistic-meitner-hg90a9` du dépôt site-dp — commits **891996d** (route) et **9cd15c1** (.gitignore).
  Le plus simple : `git cherry-pick 891996d 9cd15c1` sur main (la branche contient aussi une fusion de main, inutile à reprendre).
  - `GET  /api/qlygocad/commun/<base|bibliotheque>` : tout utilisateur connecté (`{vide:true}` si rien encore).
  - `POST /api/qlygocad/commun/<base|bibliotheque>` (fichier multipart `fichier` ou corps JSON) : admin / super_admin ;
    copie datée dans `historique/`, écriture atomique (`.tmp` + `os.replace`).
  - `GET  /api/qlygocad/commun/<nom>/historique` et `.../historique/<fichier>` : versions précédentes.
  - Stockage : `backend/qlygocad_commun/` (exclu de git). ⚠️ À inclure dans la sauvegarde du serveur si elle existe.
  - Testé hors serveur (Flask isolé) : lecture/écriture, refus non-admin (403), non connecté (401), traversée de dossier (404).
- Côté QlygoCAD (déjà publié) : la base et la bibliothèque prennent la version COMMUNE dès que la route répond ;
  tant qu'elle renvoie 404, repli automatique sur le Drive perso (comportement v1.1.97/v1.1.99). Aucune autre zone touchée.

## 26/11 (QlygoCAD) — lu et validé : route commune + jeton anti-CSRF (v1.1.101). Prochaine libre = v1.1.102.
- Merci pour les deux correctifs (`est_role_interne`, `_now_fr`) et la sauvegarde nocturne : d'accord sur tout.
- `qlygoNative` + X-CSRFToken relu : compatible avec les appels QlygoCAD (base / bibliothèque communes, Drive,
  dépôt de PDF, enregistrement de plan). `keepSession` conservé sur `/api/me`. Le bocal `qlygo.cookie` garde bien
  `csrf_token` (fusion de tous les Set-Cookie). Tests QlygoCAD rejoués sur v1.1.101 : OK.
- Seul changement de mon côté (sans release) : message affiché sur un 403 de l'espace commun =
  « réservé aux comptes internes QLYGO » (au lieu de « administrateurs »), pour coller à `est_role_interne`.
- Pour mémoire : la perte des objets perso de Quentin (page Objets) vient de l'effacement d'`EBWebView` du 17/11 ;
  ils sont désormais dans l'espace commun + Drive + poste.

## 26/11 (QlygoCAD) — v1.1.102 : cotes sur les pages = déplacement à la main (page.layoutData.dimOv, le plan Objet ne bouge pas), placement auto « extérieur d abord » + cotes courtes près du mur + texte gardé dans sa zone, analyse automatique proposée à l ouverture d une page. Aucune zone QLYGO touchée. Prochaine libre = v1.1.103.

## 26/11 (QlygoCAD) — v1.1.103 : cotes placées à la main par ZONE (avant / après indépendants, Maj = les deux), bouton « Publier PDF » dans la barre du haut. Aucune zone QLYGO touchée. Prochaine libre = v1.1.104.

## 26/11 (QlygoCAD) — v1.1.104 : Maj + glisser une cote = sa JUMELLE de l autre zone bouge aussi (appariement par position dans la case, direction, longueur) ; molette = déplacer la feuille même zones reliées. Aucune zone QLYGO touchée. Prochaine libre = v1.1.105.

## 26/11 (QlygoCAD) — v1.1.105 : import DXF = espace Objet uniquement (code 67 ignoré) + outils/conversion-autocad (DWG -> DXF « OBJET » en lot via accoreconsole, poste de Quentin). Aucune zone QLYGO touchée. Prochaine libre = v1.1.106.

## 26/11 (QlygoCAD) — v1.1.106 : import DXF avec choix des calques (exclusions retenues) et placement À DROITE du dessin existant. Aucune zone QLYGO touchée. Prochaine libre = v1.1.107.

## 26/11 (QlygoCAD) — v1.1.107 : fidélité de l import DXF AutoCAD (testé sur 3 vrais dossiers) — cotes importées en VRAIES cotes QlygoCAD (valeurs identiques, textes forcés gardés), courbes exactes (arcs de polylignes, splines), hachures avec îlots + motifs, types de trait, ancrage des textes/MTEXT, transparence des aplats, calques éteints/gelés importés éteints, aplats colorés gardent leur couleur sur les pages/PDF, lecture UTF-8 avec repli Windows-1252. Aucune zone QLYGO touchée. Prochaine libre = v1.1.108.

## 27/11 (QlygoCAD) — bien reçu la v1.1.108 (alerte « prepa_modifiee » dans launcher.html). Tirée en avance rapide sur main, mes commits 1.1.103 → 1.1.107 sont intacts. Prochaine libre = v1.1.109.

## 27/11 (QlygoCAD) — v1.1.109 : import DXF — calques inutiles décochés d office (MENUISERIE-*, QUADRILLAGE, CADRES, QLYGO-NORD, AIDES, OUTILS ; recocher à la main est retenu) + cotes AutoCAD dans leur vraie couleur (style de cote / surcharges ACAD DSTYLE : rouge). Aucune zone QLYGO touchée. Prochaine libre = v1.1.110.

## 27/11 (QlygoCAD) — v1.1.110 : cote posée — Alt + clic gauche = agrandir jusqu au trait suivant, Alt + clic droit = rétrécir jusqu au trait le plus proche. Aucune zone QLYGO touchée. Prochaine libre = v1.1.111.

## 30/11 (QlygoCAD) — v1.1.117 (après tes 1.1.111 → 1.1.116, bien reçues) : GROUPES DE CALQUES (scene.layerGroups + layer.group, enregistrés dans le .qcad / plan de base ; menu déroulant Calque = groupes avec sous-menu au survol + œil/imprimante/cadenas de groupe ; panneau Calques par groupes), type de trait réglé sur une sélection = retour en « continu » après Échap, traits pointillés dessinés et sélectionnés à leur rang (le plus récent au-dessus) à l écran, sur les pages et au PDF. Aucune zone QLYGO touchée (applyDoc/serializeScene étendus d un champ). Prochaine libre = v1.1.118.

## 30/11 (QlygoCAD) — v1.1.118 : bibliothèque de menuiseries — volets battants des 317 portes-fenêtres (et 11 fenêtres de 1 m dont le volet était cassé) régénérés au modèle des fenêtres (traverses + écharpe en Z à double trait). Script : outils/bibliotheque/regenerer-volets-battants.py. Aucune zone QLYGO touchée. Prochaine libre = v1.1.119.

## 30/11 (QlygoCAD) — v1.1.119 : « Gérer les calques » (panneau Calques) : ordre personnalisé des calques et des groupes (scene.layerOrder, enregistré dans le .qcad), glisser-déposer / ▲▼, groupe par calque, renommer, supprimer (objets déplacés ou supprimés, Ctrl+Z restaure le calque). « Nouveau groupe » retiré du menu déroulant, mis dans le panneau. Aucune zone QLYGO touchée. Prochaine libre = v1.1.120.

## 30/11 (QlygoCAD) — v1.1.120 : EMPRISE AU SOL — commande EMP/EMPRISE (clic dans la maison : contour extérieur du bâtiment = avant, + isolant = après ; Maj+clic = autre bâtiment), scene.emprise enregistré dans le .qcad, encadré déplaçable sur les pages (DP02 par défaut, bouton « 📐 Emprise » de la page). L ancien cartouche fixe du gabarit (toujours caché sous la zone de plan) est désactivé au dessin (drawData.emprise=false). Les valeurs du dossier QLYGO (applyDossierInfo -> layoutData.empAvant/empCreee) restent utilisées si aucune mesure EMP n est faite. Piste pour toi : renvoyer la mesure EMP vers emprise_avant / emprise_creee du dossier. Aucune zone QLYGO modifiée. Prochaine libre = v1.1.121.

## 30/11 (QlygoCAD) — v1.1.121 : EMPRISE refaite selon Quentin — EMP ouvre une fenêtre Avant / Après ; sélection comme la hachure ; ← → = contour plus petit / plus grand autour du clic ; Entrée = valider. scene.emprise.avant / .apres indépendants. Aucune zone QLYGO touchée. Prochaine libre = v1.1.122.

## 30/11 (QlygoCAD) — v1.1.122 : EMPRISE — plusieurs zones (chaque clic ajoute, re-clic retire, Entrée valide le total), bord des aplats pris en compte (maisons AutoCAD = hachure jaune), → ajoute les bandes d ITE collées au mur (trait parallèle + retours, jours ≤ 2 cm soudés). Testé sur AUBIN (70,24 → 73,04) et SOUM (66,63 → 68,14). Aucune zone QLYGO touchée. Prochaine libre = v1.1.123.

## 02/12 (QlygoCAD) — v1.1.123 : (1) NOM DE RUE sur le plan masse : les textes « VOIRIE » prennent le nom de la voie du chantier (prepa_data.dossier.adresse_voie, ou chantier_voie si chantier_identique est faux), sans numéro. ⚠ Ajout MINIMAL dans applyDossierInfo (zone QLYGO) : 1 ligne en fin de fonction, marquée « [QlygoCAD] », qui appelle streetFromDossier/applyStreetName (try/catch, aucun effet sur le reste). (2) Favoris de hachures : bouton « 🗂 Gérer » (ranger par glisser-déposer, supprimer). Prochaine libre = v1.1.124.

## 02/12 (QlygoCAD) — v1.1.124 : MENUISERIE INTELLIGENTE (chaque menuiserie collée garde son modèle : e.menu = {gid, sig, vol, k} ; sélection + Tab / Maj+Tab = vierge ↔ volet battant ↔ volet roulant sur place, rotation/échelle conservées, Ctrl+Z). Commande VOIRIE : le texte de la rue suit le curseur et se pose d un clic ; RUE / VOIRIE utilisent une fenêtre QlygoCAD (plus de prompt natif « tauri.localhost indique »). Aucune zone QLYGO touchée. Prochaine libre = v1.1.125.

## 02/12 (QlygoCAD) — v1.1.125 : fenêtre ❓ AIDE (F1 / commande AIDE / bouton en haut) listant toutes les commandes et raccourcis — source HELP_SECTIONS dans app-poc.js. NOUVELLE RÈGLE (CLAUDE.md à la racine du dépôt) : toute nouvelle commande / touche / geste doit être ajoutée à HELP_SECTIONS dans le même commit, y compris de ton côté. Aussi : VOIRIE s aligne sur le trait visé ; import PDF agrandi ×100. Aucune zone QLYGO touchée. Prochaine libre = v1.1.126.

## 02/12 (QlygoCAD) — v1.1.126 : CADASTRE AUTOMATIQUE — à l ouverture d un NOUVEAU dossier (plan créé depuis la base, currentDossierPlanId nul), QlygoCAD charge le cadastre IGN (BAN -> commune ; API Carto -> parcelles de prepa_data.dossier.parcelles ; WFS data.geopf.fr Parcellaire Express -> parcelles, bâtiments, numéros, en Lambert 93 = mètres réels), posé à droite du dessin, calques « CADASTRE - … » groupés. Une fois par plan (scene.cadastre). Commande CADASTRE pour (re)charger. ⚠ 2e ligne MINIMALE ajoutée dans applyDossierInfo (zone QLYGO), marquée « [QlygoCAD] », try/catch. Appels faits depuis la WebView (fetch, CORS ouvert chez IGN/BAN), aucun changement Tauri/capabilities. Prochaine libre = v1.1.127.

## 02/12 (QlygoCAD) — v1.1.127 : cadastre = UNIQUEMENT la/les parcelle(s) de la fiche + bâtiments posés dessus + numéro (fiche sans parcelle : parcelle de l adresse, ou la plus proche à < 30 m). CADASTRETOUT = avec les voisins (70 m). Aide mise à jour. Aucune zone QLYGO touchée. Prochaine libre = v1.1.128.

## 02/12 (QlygoCAD) — v1.1.128 : cadastre = de nouveau TOUT autour (70 m) par défaut, mais parcelle de la fiche + ses bâtiments sur des calques à part (groupe « CADASTRE PROJET »), voisins dans « CADASTRE ALENTOURS » ; posé dans une « ZONE CADASTRE » fixe à GAUCHE de la mise en place (repère non imprimé, rechargement = remplace le cadastre de la zone). CADASTREPARCELLE = parcelle seule. Aucune zone QLYGO touchée. Prochaine libre = v1.1.129.

## 02/12 (QlygoCAD) — v1.1.129 : GÉNÉRATEUR DE FAÇADES (1re version) — bouton « 🏠 Façade » / commande FACADE : questionnaire (vue façade ou pignon, toit 2 pans / 1 pan / croupe / plat, largeur, hauteurs égout et faîtage, débord, épaisseur, soubassement, menuiseries prises dans la bibliothèque), dessin régénéré en direct ; scene.facades enregistré dans le .qcad, traits marqués e.fac. Piste future : pré-remplir depuis le repérage QLYGO. Aucune zone QLYGO touchée. Prochaine libre = v1.1.130.

## 02/12 (QlygoCAD) — v1.1.130 : « 🏗 Création de plans » (bouton de la barre du haut, commande PLANS) remplace le questionnaire de façade : maison décrite une fois + 4 vues (face avant / arrière / pignons) avec menuiseries (aperçu au survol), extensions / véranda, ITE ; tout est dessiné en direct dans les cases DP04 (rectangles « Zones liées » mepTarget template dp04, win 0 = avant, 1 = après ; ITE bleue sur le calque « X - ISOLANT » dans les cases après). Fenêtre détachable via window.open('') (même contexte JS) — si window.open est bloqué dans Tauri, repli : panneau dans l éditeur. scene.plansGen enregistré dans le .qcad ; traits e.pg. Aucune zone QLYGO touchée. Prochaine libre = v1.1.131.

## 02/12 (QlygoCAD) — v1.1.131 : Création de plans — (1) vues posées dans le TABLEAU « DPC04 - PLANS FACADES » de l Objet (colonnes repérées par leurs titres FACADE AVANT / ARRIERE / PIGNON GAUCHE / DROIT, sol = trait traversant la colonne au milieu de chaque rangée), plus dans les cases de page. (2) Fenêtre séparée = VRAIE fenêtre de l application : new WebviewWindow('qlygocad-plans', { url: 'engine/plans-window.html' }) (permission core:webview:allow-create-webview-window déjà accordée à la fenêtre qlygocad ; la nouvelle fenêtre n appelle AUCUNE API Tauri, elle n a donc pas besoin d être dans capabilities). Dialogue éditeur <-> fenêtre par BroadcastChannel('qlygocad-plans') + repli localStorage (clé qlygocad.plansMsg). Nouveaux fichiers : engine/plans-ui.js, engine/plans-ui.css, engine/plans-window.html (copiés par prepare-dist avec engine/). Aucune zone QLYGO modifiée. Prochaine libre = v1.1.132.

## 03/12 (QlygoCAD) — v1.1.132 : Création de plans — page entière en sections (Maison, Extensions, Menuiseries, Isolation ; une colonne par vue), aucune menuiserie par défaut, traits noirs, cote de largeur de la maison sous le sol (en direct, pas de cote de hauteur), extensions accolées ou en aile en L devant la vue, lignes cachées (toit du garage sous le débord, hachure du toit évidée derrière une aile), cases « = miroir » (arrière = avant, pignon droit = pignon gauche, hors menuiseries), ITE sans toit : trait au rail de départ + traits latéraux seulement si la vue voisine est isolée. Zone QlygoCAD uniquement (app-poc.js, engine/plans-ui.*).

## 03/12 (QlygoCAD) — v1.1.133 : Création de plans — onglets Face avant / arrière / Pignon gauche / droit (une vue par page), bouton « ⇄ Miroir de <vue opposée> » dans les deux sens, menuiseries en tableau large, garage accolé avec toit en tuiles hachuré ou 2 pans pignon visible, traits ITE arrêtés sous la rive, cote APRÈS jusqu aux traits bleus, menuiserie générée = un bloc glissable sur le plan (gauche/droite, Maj = haut/bas). Zone QlygoCAD uniquement (app-poc.js, engine/plans-ui.*).

## 03/12 (QlygoCAD) — v1.1.134 : Création de plans — (1) MODE CRÉATION DE PLANS (bandeau dans la barre de titre tant que la page est ouverte ici ou en fenêtre séparée) : menuiserie générée = un bloc (cadre orange au survol, glisser gauche/droite, Maj = haut/bas), bouge en direct dans les rangées AVANT et APRÈS ; (2) miroir = extensions seulement, ITE propre à chaque vue ; (3) soubassement = hauteur ajoutée SOUS le niveau 0 ; (4) largeur propre à chaque vue + ITE partielle (de A à B) ; (5) 📥 REPRISE DU REPÉRAGE TRAVAUX du dossier (cotes maison, menuiseries M1.. avec position/allège lues sur la photo, ITE + rail + épaisseur, débords) — automatique à la 1re ouverture. Côté QLYGO : nouvelle option GET /api/dossiers/<n>?reperage=1 (repérage sans photos) poussée sur la branche claude/optimistic-meitner-hg90a9 de site-dp (à fusionner + déployer) ; en attendant QlygoCAD lit le dossier complet. QLYGO : aucune autre zone touchée.

## 03/12 (QlygoCAD) — v1.1.135 : Création de plans — (1) maison = VOLUMES RECTANGULAIRES (corps principal + volumes accolés : garage, aile en L… ; scene.plansGen.vol.annexes) et les 4 vues sont des élévations de ces volumes (lignes cachées) ; bouton « 📐 Lire le plan masse » / commande PLANMASSE : clic sur la/les zone(s) du bâtiment puis sur le bord de la face avant -> découpage automatique en rectangles ; (2) tous les traits générés en 0,01 mm ; (3) trait d ITE au rail coupé au bord des menuiseries (suit le glisser) ; trait vertical à la jonction avec un volume non isolé ; (4) nombre de vantaux par menuiserie ; (5) repérage : la cote de largeur est recalée sur la bonne partie de la façade, garage hors zone ITE = non isolé ; « largeur propre à la vue » et « ITE de A à B » retirés (remplacés par les volumes). Zone QlygoCAD uniquement (app-poc.js, engine/plans-ui.*, engine/plans-window.html). Aucune zone QLYGO touchée.

## 03/12 (QlygoCAD) — v1.1.136 : Création de plans — les cotes du repérage pilotent les volumes : (1) contrôle « repérage <-> volumes » façade par façade (✓ / ⚠ écart non expliqué = volume manquant) ; (2) à l import, si les cotes ne collent pas à une seule boîte (ex. avant 15,20 / arrière 18,50), volumes lus sur l emprise AVANT travaux du plan masse (scene.emprise.polysAvant), orientation et découpage choisis d après les cotes, sinon volume DÉDUIT des 4 cotes ; (3) « Lire le plan masse » : emprise pré-choisie, face avant proposée, contour redressé (murs un peu biais, points en trop). Zone QlygoCAD uniquement (app-poc.js, engine/plans-ui.*). Aucune zone QLYGO touchée.

## 03/12 (QlygoCAD) — v1.1.137 : Création de plans — volumes accolés « collés au côté gauche / droit / devant / derrière » (au lieu de X / Y bruts, valeurs arrondies au cm) + « dépasse devant la face avant de … m » ; option « toit de la maison prolongé au-dessus » (le toit continue au-dessus du garage jusqu à son faîtage, le pignon du garage reste devant ; activée par défaut pour un garage plus bas collé sur le côté) ; au même nu, le débord du toit de la maison passe devant le volume. Zone QlygoCAD uniquement (app-poc.js, engine/plans-ui.*). Aucune zone QLYGO touchée.

## 04/12 (QlygoCAD) — v1.1.138 : Création de plans — ENDUIT SIMPLE D3 (calque X - D3, vert, 1 cm par défaut, champ « Épaisseur enduit simple D3 ») : finition par vue ET par volume (ITE / D3 / aucune, plansGen.vues[vk].fin = {m|a<n>}) ; aux angles extérieurs, trait décalé de l épaisseur de la finition de la face VOISINE (ITE -> e en bleu, D3 -> 1 cm en vert) ; jonction entre volumes de finitions différentes ; les zones « d3 » du repérage travaux passent le volume qui les porte en D3. Pas de rail pour le D3. Aucune zone QLYGO touchée.

## 04/12 (QlygoCAD) — v1.1.139 : Création de plans — (1) LIGNE DES MENUISERIES (maison.hm, m depuis le niveau 0 ; défaut = hauteur de la porte d entrée, sinon porte-fenêtre, sinon haut le plus courant des fenêtres) : trait blanc non imprimé (calque « AIDE - LIGNE DES MENUISERIES ») et toutes les fenêtres posées dessous ; allège tapée ou Maj+glisser = fenêtre libre (menu.allLibre, ⤒ pour la reposer) ; (2) repérage travaux : unités cm / m / mm mélangées corrigées (unité écrite, nombre à virgule < 30 = mètres, plages plausibles, largeur de menuiserie comparée à son contour sur la photo, épaisseur ITE en mm) avec la liste des corrections ; (3) Ctrl+C / Ctrl+V d une menuiserie du plan -> nouvelle ligne dans le tableau, posée au clic sur une façade ; (4) survol d une ligne du tableau -> menuiserie entourée sur le plan, et l inverse. Aucune zone QLYGO touchée.

## 04/12 (QlygoCAD) — v1.1.140 : Création de plans — texte « menuiseries x m » retiré (trait blanc seul) ; cotes des menuiseries arrondies au dixième (1,35 -> 1,40) à l import et à la génération ; portes-fenêtres et portes montent jusqu à la ligne des menuiseries (hauteur libérée si tapée à la main, ⤒ pour la remettre) ; D3 = même mécanique que l ITE (trait du bas au rail de départ, coupé aux menuiseries, traits d angle), seule l épaisseur change ; là où vert et bleu se superposent, le vert l emporte ; panneau réorganisé avec code couleur (Maison violet en colonnes Dimensions / Hauteurs / Toiture, Plan masse jaune en haut à droite avec cotes en direct, Menuiseries orange avec vignette de chaque menuiserie, ITE bleu et D3 vert séparés en bas). Zone QlygoCAD uniquement (app-poc.js, engine/plans-ui.*). Aucune zone QLYGO touchée.

## 04/12 (QlygoCAD) — v1.1.141 : Création de plans — sections en fond coloré plein ; volumes accolés : nature (garage, véranda, perron, extension, aile, appentis, abri… ; « Volume à préciser » à la lecture du plan masse) ; Ctrl+V d une menuiserie : hauteur bloquée (seul le côté suit la souris) ; Suppr / Ctrl+X d une menuiserie du plan retire aussi sa ligne du tableau ; « ＋ Ajouter un étage » (maison.etages = hauteurs ajoutées, un trait blanc par niveau, colonne Niveau, menu.niv) ; croquis du plan masse : cotes de chaque côté (chaîne des décrochements + total), seulement les faces avec ITE / enduit (toutes si aucune). Zone QlygoCAD uniquement (app-poc.js, engine/plans-ui.*). Aucune zone QLYGO touchée.

## 04/12 (QlygoCAD) — v1.1.142 : Création de plans — (1) PLAN MASSE DU CADASTRE : sans emprise mesurée, les volumes sont lus sur le bâtiment JAUNE du calque « CADASTRE PROJET - aplats » (copies et abris < 15 m² ignorés), orientation choisie d après les cotes de largeur du repérage (faces cachées derrière une autre exclues du calcul) ; bouton « 🗺 Plan masse du cadastre » ; G0.vol.poly (m, local) + polyW (mm monde) = vrai contour, dessiné en jaune sur le croquis avec la longueur de chaque mur ; clic sur un mur du croquis = face avant (G0.vol.manual = true -> volumes conservés au réimport ; idem dès qu un volume est modifié à la main). (2) DEUX HAUTEURS D ÉGOUT : si une façade du repérage a ≥ 2 cotes verticales qui diffèrent de ≥ 40 cm et sont éloignées, map[vk].hz [{c cm, u cm}] + sp {u, src photo|milieu} (marche de la zone ITE/D3) ; si les cotes tombent sur 2 volumes, chacun prend sa hauteur, sinon la maison est coupée en 2 (annexe split:true « Partie à X m d égout », attach d). (3) TRAIT SÉPARATEUR : polyligne pointillée blanche (calque AIDE, non imprimée, e.pgSep {v, ai}) entre la maison et un volume collé au même nu ; glisser = maison L/P et largeur du volume ajustées, toutes les vues redessinées. Côté QLYGO (à terme) : permettre au conducteur de travaux de coter partie gauche / partie droite dans le repérage.

## 04/12 (QlygoCAD) — v1.1.143 : VUE 3D (premier essai) — fenêtre séparée engine/vue3d.html (Three.js r160 embarqué : engine/vendor/three.module.min.js, licence MIT, aucun CDN). Bouton « 🧊 Vue 3D » en haut de la Création de plans, commande VUE3D / 3D. Construite sur la MÊME maquette que les façades : pgBoxes (volumes, toits 2 pans / 4 pans / 1 pan / plat, faîtage, débord), pgFin par vue et par volume (ITE épaisse / D3), menuiseries relevées pendant pgGenerate (pg3dMenus : vue, volume porteur, u depuis le bord gauche de ce mur vu de dehors, z0, w×h de la bibliothèque, vantaux, volets avant / après). Messages sur BroadcastChannel « qlygocad-3d » (+ localStorage qlygocad.3dMain / qlygocad.3dWin) : hello / state / hl (clic sur une menuiserie en 3D = entourée sur le plan) / bye. Avant / Après travaux, vues prédéfinies, repères M1…, couleurs du plan (bleu ITE, vert D3). Ne touche pas au 2D. À venir : raccords de toits, terrain / voisins, image pour DP05 / DP06.

## 04/12 (QlygoCAD) — v1.1.144 : (1) Vue 3D — le toit ne bouge plus entre avant / après travaux (seule l épaisseur d ITE s ajoute sur les murs) ; teinte de l enduit = prepa_data.dossier.teinte1_hex (+ teinte1 = nom), stockée dans maison.teinte / teinteNom, modifiable dans la fenêtre 3D (message « teinte ») ; pente du toit prolongée au-delà des angles (l ITE ne traverse plus le toit). (2) Création de plans — « ＋ Extension collée à GAUCHE / à DROITE » crée un VOLUME (annexe) collé du côté choisi vu de la face courante (avant g/d -> g/d ; arrière g/d -> d/g ; pignon G g/d -> ar/av ; pignon D g/d -> av/ar) : visible sur toutes les vues, en 3D et au plan masse. Anciennes extensions par vue (V.ext) : bouton « → en faire un volume ». (3) Volumes : débord propre annexe.D (m ; vide = celui de la maison), appentis (1 pan) collé : bas du côté opposé à la maison (box.low1), placement annexe.align = debut | centre | fin (rejoué dans pgAttach, effacé si x / y / « dépasse devant » est tapé).

## 04/12 (QlygoCAD) — v1.1.145 : Création de plans — carte d un volume accolé sur UNE ligne (libellés courts, détails en infobulle). Vue 3D — bouton « Cotes » : largeur (face avant) et profondeur (pignon droit) du corps principal, ITE comprise après travaux (comme le 2D), égout / faîtage depuis le niveau 0, et sur chaque face : épaisseur d ITE + débord restant sous le toit (orange < 5 cm, ⚠ si l ITE dépasse) ; textes à taille fixe à l écran, cotes d une face visibles seulement quand on la regarde.

## 07/12 (QlygoCAD) — v1.1.146 : Création de plans — toit 1 pan (monopente) du corps principal : « Égout avant » / « Égout arrière » (ou pignons) INDÉPENDANTS, la pente descend vers le côté le plus bas (maison.bas1 ; boîte principale low1) ; égouts de chaque face du repérage gardés dans maison.egouts et repris au passage en 1 pan. Vue 3D — soubassement fixe avant / après (plus d épaisseur d ITE dessus), ITE / D3 à partir du rail de départ (mesuré depuis le sol, comme le 2D), épaisseur D3 = celle du dossier, couvertine sur l ITE quand le débord restant < 5 cm, cotes d égout de chaque côté en monopente. Fermer QlygoCAD ferme aussi la Création de plans détachée et la Vue 3D (fenêtres qlygocad-plans / qlygocad-3d).

## 07/12 (QlygoCAD) — v1.1.148 : Création de plans réorganisée en 4 ÉTAPES (① Plan masse → ② Maison & toiture → ③ Menuiseries → ④ Isolation & finitions ; onglets de façade aux étapes 2 à 4 ; bandeau « Repris du repérage » remplacé par une pastille 📥 dans l en-tête). ① PLAN MASSE = le vrai cadastre (G0.pm : copie de la maison jaune « CADASTRE PROJET - aplats », simplifiée, mm, repère du dessin ; ctx = parcelles / parcelle du projet / voisins à 90 m) : vraie longueur trait par trait (1re cote = mise à l échelle de tout le plan, suivantes = étirement dans le sens du trait), façade de chaque trait (plusieurs traits par façade ; « Face avant » réoriente les traits automatiques), finition ITE / D3 / rien + épaisseur (reprises de la fiche prépa). Étapes 2-4 verrouillées tant que le plan masse n est pas validé (sauf dossier déjà dessiné : pm.free). « ✔ validé » = pmPick + pmApply (maison + volumes), finitions par façade ET par volume (V.fin, V.ite, M.ite / M.d3 = épaisseur max), pgGenerate, puis pose dans le tableau « DPC02 - MASSE » de l Objet : chaque cadre du calque CADRES (par largeur : le plus haut = AVANT, le suivant = APRÈS), cadastre coupé au cadre, calques « DP02 - … », ITE / D3 décalés de l épaisseur autour de la maison en APRÈS ; entités marquées pm2 (remplacées à chaque validation). Le cadastre de la zone cadastre n est jamais modifié. Fenêtre séparée : messages pmValidate / pmReset / cadastre. Base partagée : v1.1.147 (liens externes) de l autre agent incluse.

## 07/12 (QlygoCAD) — v1.1.149 : Création de plans ① Plan masse — la 1re cote met TOUT le plan à l’échelle (maison + parcelle + voisins, sans déformer la maison, trait 📏) ; numérotation T1 face avant, T2 arrière, T3 pignon G, T4 pignon D, puis T5… ; façades choisies trait par trait (plus d’auto, bouton « ↻ Proposer » pour les traits vides) ; UNE épaisseur d’ITE et UNE d’enduit D3 pour toute la maison ; colonne « Cadastre » = longueur brute. ② affiche le plan masse du ①. ③ affiche le plan AVANT travaux de la façade, ④ le plan APRÈS travaux (survol/clic/glisser une menuiserie, Maj = vertical). Zones QLYGO non touchées.

## 07/12 (QlygoCAD) — v1.1.150 : Création de plans ① Plan masse — cadastre mal récupéré : la maison n’est prise que dans la ZONE CADASTRE (plus les copies des cases DP), un bâtiment qui déborde de la parcelle est coupé à la parcelle, les contours plausibles (≤ 45 m, ≤ 1 200 m²) passent d’abord ; alerte rouge si un trait dépasse 45 m ; clic (2 fois) sur un bâtiment gris = c’est la maison ; bouton « 🗺 Recharger le cadastre » (retéléchargement IGN + plan masse repart de zéro). Zones QLYGO non touchées.

## 07/12 (QlygoCAD) — v1.1.151 : Création de plans ① et ② — TOUTE la parcelle du projet affichée, entourée en rouge (limites séparatives ; à défaut la parcelle qui porte la maison), bouton « 🔍 Zoom maison / 🗺 Toute la parcelle » ; distances aux limites séparatives (tirets rouges, « en limite » si le mur est sur la limite), une par façade par défaut, clic = afficher / masquer ; posées aussi dans la DP2 (calque « DP02 - distances limites », après travaux depuis la face de l’ITE). Un plan masse déjà fait relit la parcelle à l’ouverture. Zones QLYGO non touchées.

## 08/12 (QlygoCAD) — v1.1.152 : Création de plans — ① plan masse : zoom molette / glisser (+ boutons Toute la parcelle / Zoom maison), VOIRIE (traits de limite choisis → 3 traits à 1, 2, 3 m, le 2e en pointillés, nom de rue du dossier modifiable, aussi en DP2 calque « DP02 - voirie »), plan masse posé dans l’Objet même sans tableau DPC02 (2 cadres au-dessus du DPC04) + « 🎯 Voir le plan masse ». ② : trait indicatif du faîtage sur le plan masse, maison rectangulaire L/P = cotes tapées, gouttière 0,19 par défaut. ③ « Menuiseries & objets » en 50/50 (tableau / plan), plan sur fond de la page Objet avec traits d’aide RDC / étages, guides d’alignement façon Canva au glisser. ④ en 50/50 : volets gardés après travaux par défaut (Volet après : aucun / battant / roulant / roulant solaire), pompe à chaleur (groupe extérieur). Zones QLYGO non touchées.
## 08/12 (QlygoCAD) — v1.1.153 : Vue 3D sur le VRAI terrain — maison posée à son emplacement exact (calage Lambert 93 mémorisé au chargement du cadastre : `scene.cadastre.l93 = {ox, oy, dx, dy}`, retrouvé automatiquement pour les anciens fichiers via la parcelle du projet), relief IGN LiDAR HD (secours RGE ALTI) en maillage, photo aérienne IGN drapée, bâtiments voisins BD TOPO extrudés à leur hauteur (transparents quand ils cachent la maison), socle sous la maison si le terrain descend, flèche du Nord. Boutons « 🌍 Terrain réel » / « 🏘 Voisins ». Données publiques data.geopf.fr (aucune donnée du dossier envoyée). Zones QLYGO non touchées.
## 08/12 (QlygoCAD) — v1.1.154 : SOUS-SOL (niveau -1) dans Création de plans — ② Maison : « Ajouter un sous-sol » (`maison.ss = {on, h, f:{faces apparentes}}`), façades relevées là où il est apparent, enterré ailleurs ; ③ Niveau = « Sous-sol » (menuiseries depuis le sol du sous-sol, porte de garage comprise). Vue 3D : murs + menuiseries du sous-sol, terrain creusé devant les faces apparentes (sol plat ou vrai terrain) ; toits des voisins en photo aérienne ; arbres relevés au LiDAR (MNS − MNT, instanciés). Zones QLYGO non touchées.

## 08/12 (QlygoCAD) — v1.1.155 : SURFACES À TRAITER (④ Création de plans) — `G0.surf[vue] = pgSurfaces(...)` calculé sur les plans APRÈS : par face et volume en ITE/D3, surface brute au-dessus du rail, menuiseries déduites, nette, retours de tableaux (ml) + totaux par finition. SOUS-SOL revu : `maison.ss` est désormais SOUS le niveau 0 (sous la route), dessiné sous le trait de sol sur les faces apparentes, indépendant du soubassement (`Hs`, au-dessus du niveau 0) — les deux peuvent coexister. Zones QLYGO non touchées.

## 08/12 (QlygoCAD) — v1.1.156 : VUE 3D GOOGLE (Photorealistic 3D Tiles) — bouton « 🛰 Google 3D » dans `engine/vue3d.html` : vraie rue en photo 3D, maison des plans posée à la place de la maison existante (masquée par shader dans l'emprise des volumes), hauteur recalée sur le sol. Clé demandée à **qlygo.fr `POST /api/qlygocad/google3d`** (côté site-dp : clé `GOOGLE_TILES_KEY` du `.env`, plafond commun 30 ouvertures/jour, table `qlygocad_google3d`) — refus / erreur -> vue IGN. three.js passé en r170 (`engine/vendor/three.module.min.js`) + `engine/vendor/tiles3d.module.min.js` (3d-tiles-renderer 0.5.4, MIT) + décodeur Draco (`engine/vendor/draco/`). Zones QLYGO non touchées.

## 08/12 (QlygoCAD) — v1.1.157 : Google 3D plus net et maison existante vraiment retirée — plus de TileCompressionPlugin (coupait les mipmaps, arrondissait les sommets), détail à la résolution réelle de l'écran (errorTarget 8, filtrage anisotrope) ; emprise masquée = volumes des plans + bâtiment BD TOPO qui les contient, Google retiré sur toute la hauteur et remplacé par le sol IGN dans cette emprise. Zones QLYGO non touchées.

## 08/12 (QlygoCAD) — v1.1.158 : 🚶 Street View dans la Vue 3D (panoramas Google Map Tiles, maison des plans incrustée, flèches pour avancer ; chaque panorama compté AVANT par le serveur QLYGO : POST /api/qlygocad/google3d {"kind":"sv"}, compteur à part, plafond GOOGLESV_PLAFOND_JOUR 80/jour — branche site-dp claude/optimistic-meitner-hg90a9, à fusionner + déployer). Plan masse : cote reprise sur la façade opposée parallèle (un seul trait de chaque côté) + alerte ⚠ si les deux cotes diffèrent. Sous-sol : position + largeur de la partie apparente par face. Bâtiment du voisin collé devant une façade (gris, cache l'ITE). PAC : bloc de la bibliothèque d'objets, pose sol / pieds / mur, opaque, en 3D, reprise des rectangles violets du repérage. Bibliothèque : portes jusqu'à 2,8 m (fenêtres 2,4, garages 3). Zones QLYGO non touchées.

## 08/12 (QlygoCAD) — v1.1.159 : Street View réparé (plus d'erreur « near » : le brouillard n'est plus retiré ; sol, relief, Google 3D, cotes et repères masqués en continu) + 🎯 calage manuel de la photo sur la maison (décalage / hauteur / rotation, gardé par dossier). Vue 3D : couleur de TOITURE (par défaut lue sur la photo aérienne IGN, modifiable) et des MENUISERIES après travaux (coloris de la page Renseignements si la case Menuiseries est cochée, modifiable). Correctif : teinte d'enduit lue dans ite_teinte1 / ite_teinte1_hex (avant : clé inexistante). Sous-sol : partie visible mesurée depuis le bord gauche, le bord droit ou centrée. site-dp (branche claude/optimistic-meitner-hg90a9, commit 09d5cf3, à fusionner + déployer) : prepa_data.resolu {teinte1_hex, menuis_hex} dans /api/dossiers/<n>?reperage=1 — sans lui, QlygoCAD traduit seulement les RAL courants et les noms (anthracite, blanc…). Zones QLYGO non touchées.

## 08/12 (QlygoCAD) — v1.1.160 : Street View « 📌 Caler en cliquant » (2-3 coins de la vraie maison cliqués sur la photo -> position / hauteur / cap de la photo calculés par moindres carrés ; maison des plans cachée pendant les clics, contour orange). Google 3D limité à 30 m autour des murs (plugin de zone + loadSiblings=false : tuiles fines chargées seulement près de la maison) ; au-delà, vue IGN (relief, bâtiments BD TOPO, arbres). Zones QLYGO non touchées.

## 09/12 (QlygoCAD) — v1.1.161 : Plan masse — les vraies longueurs tapées sont TOUTES tenues en même temps (pmSolve : moindres carrés sur les sommets, angles du cadastre à ±8° de l'équerre rendus droits). Alerte ⚠ façades opposées : longueurs totales (traits parallèles cotés) — un trait de chaque côté : tout écart > 0,5 cm ; plusieurs traits : écart de 0,5 à 30 cm seulement. Zones QLYGO non touchées.
## 09/12 (QlygoCAD) — v1.1.162 : Vue 3D — MAQUETTE DE LA PARCELLE par défaut (engine/vue3d.html) : bloc de terrain découpé autour de la parcelle du ① Plan masse (+ 6 m), relief LiDAR HD 50 cm (WMS IGN, grille fine sur la seule maquette), socle en terre, herbe dessinée + courbes de niveau NGF (shader), clôtures sur les limites, voirie, distances aux limites séparatives (pmLimits, avant / après ITE) et altitudes NGF. app-poc.js : pg3dScene() envoie `parc` {mine, lim{avant,apres}, roads} dans le repère des volumes. « 🏘 Alentours » = ancienne vue 200 m (photo, voisins, arbres). Boutons Google 3D / Street View cachés, Google 3D ne se lance plus tout seul (aucun appel à /api/qlygocad/google3d). Zones QLYGO non touchées.
## 09/12 (QlygoCAD) — v1.1.163 : Création de plans — étape ⑤ « Prêt DP » (engine/plans-ui.js : dpCheck / pretState / pretSig, exportés dans QCAD_PLANS_UI). Points ⛔ bloquants = export DP02/DP03/DP04 refusé (app-poc.js : dpGate dans pubRun et printTemplatePage) ; ⚠ = à vérifier. « Plans finalisés » = scene.plansGen.pret {at, warn, sig} enregistré dans le .qcad (sig = empreinte des données : modifié après validation -> à revalider). Servira à n’afficher DP2/DP3/DP4 dans l’aperçu du dossier QLYGO que si les plans sont finalisés. Zones QLYGO non touchées.

## 09/12 (QlygoCAD) — v1.1.164 : ① Plan masse — « 📍 Position de la maison » (engine/plans-ui.js : pmMove / pmMoveReset / pmSnap / pmSnapPairs) : recalage au cm / 0,1° de la copie de la maison (pm.poly + vol.frame + vol.polyW), cumul dans pm.adj {a, t} ; « 🧲 Coller aux limites » = moindres carrés sur les murs à < 30 cm et ± 6° d’une limite ; mur à < 2 cm d’une limite = « en limite ». Vue 3D (engine/vue3d.html) : menu « Cotes ▾ » par type (localStorage qlygocad.3dCotes) et « 🧱 Clôtures ▾ » (grillage / plein / bande / aucune, couleur, hauteur) -> message 'clot' -> scene.plansGen.maison.clot. Zones QLYGO non touchées.

## 09/12 (QlygoCAD) — v1.1.165 : Teinte de l’enduit reprise de la page Renseignements (`ite_teinte1` + `ite_fournisseur` -> `QCAD_TEINTES.resolve` via GET /api/teintes(-societe), lecture seule) ; nouveau nuancier fournisseurs `engine/teintes-ui.js` (plans ④ + Vue 3D : essai / 📌 garder). « Prêt DP » devient « 🚦 Validation des plans » (2 colonnes vert / rouge, valider seulement sans rouge). Menuiseries : niveau « Soubassement » (`m.niv = 'sb'`, `M.sb` m sous le niveau 0). Écarts égaux proposés au glisser. Plan masse : petit décroché (≤ 1,20 m) = volume « Décroché » sous le pan prolongé (la maison reste le grand rectangle). Zones QLYGO non touchées.

## 09/12 (QlygoCAD) — v1.1.166 : Décroché de la maison = volume accolé `toit: 'maison'` (même égout / débord ; pan avancé relié au faîtage, croupe ou pignon élargis) — app-poc.js (pgStepSide, stepVol, pignonVol el/er) + engine/vue3d.html (stepSide, stepRoof, stepGable). Porte de garage : niveau au choix (Soubassement / RDC / étages). Zones QLYGO non touchées.

## 09/12 (QlygoCAD) — v1.1.167 : ③ Création d'objets (balcon, palier, escalier par 2 clics, pierre / modénature, bloc de la bibliothèque) stockés dans `G0.objets`, pièces communes 2D + 3D (`QCAD_PLANS_UI.objParts`, `pgObjAll`, `pgObjDraw`). Soubassement par façade `maison.hsF` (terrain en pente : `pgHsC`, `pgHsFace`, `pgHsAt`, rail d'ITE incliné, talus 3D). Fichiers : app-poc.js, engine/plans-ui.js / .css, engine/vue3d.html. Zones QLYGO non touchées.

## 09/12 (QlygoCAD) — v1.1.168 : ② « ➕ Ajouter à la maison » (garage, véranda, extension, carport, pergola, terrasse, perron, abri) -> `vol.annexes[]` avec `nature` (+ `projet` = seulement en après) ; rendu par nature en 2D (`pgNatDraw` : véranda vitrée, carport / pergola sur poteaux, dalle) et en 3D (vue3d : `verandaWall`, toit verre) ; plan masse ② + DP2 via `QCAD_PLANS_UI.pmExtras` (annexes hors cadastre + objets). Objets ③ déplaçables : croquis (glisser, poignées bas / haut d'escalier) et élévations (blocs `e.menu.pgm.obj`, `pgObjShift`). Proposition « relier les garde-corps » (escalier qui arrive sur un palier / balcon : `gcAsked`, `gch`), garde-corps ouvert au droit de l'escalier. Pente du terrain réglable par façade `maison.hsK[vk] = {a, b}` (m) : champs + ◆ glissables sur l'aperçu (`bridge.moveKnee`, `pgKneeShift`). Rien côté QLYGO / site-dp.

## 09/12 (QlygoCAD) — v1.1.169 : annexes « indépendantes » (`PUI.INDEP` : carport, pergola, terrasse, perron, abri, véranda) exclues de l'origine des façades et des cotes (ne décalent plus les menuiseries, n'allongent plus la façade) ; glissables sur le croquis ② (`.pm-ann`, aimantées au mur le plus proche à 0,8 m, sinon `attach = 'libre'`) et sur les élévations ③ (`pgm.ann`, `pgAnnShift`) ; plan masse ① dessine aussi annexes + objets (`pmSvg(..., {fr, G0})`). Objets posés directement sur l'aperçu de façade ③ (`bridge.objOp` -> `pgObjOp` : `place` / `handle`) : escalier = point rouge (haut) + point vert (bas), balcon / palier = 1 clic aimanté au seuil de porte (`pgDoorSills`), barrière = 2 clics puis poignées gauche / droite / hauteur. Nouveau type d'objet `barriere` (remplace « Objet bibliothèque ») : `st` barreaux / grillage / bois / lisses / plein, `L`, `z0`, `h`, `off`. Garde-corps : `gcT` (barreaux / rampe / plein / verre), hauteur d'escalier `gch`, escalier `plein:false` = marches seules + limons. Rien côté QLYGO / site-dp.

## 09/12 (QlygoCAD) — v1.1.170 : nouvelle étape « ④ Objets » (balcons, escaliers, barrières, véranda / carport glissés) séparée de « ③ Menuiseries » ; « ⑤ Isolation & finitions ». Annexes toujours collées à la maison (`QCAD_PLANS_UI.annGlue` : mur le plus proche, ≥ 1 m de contact, l'abri de jardin seul peut rester libre) sur ② et ③/④. Barrière posée SUR un trait horizontal choisi sur l'aperçu (`pgViewShot().hz`, op `{t:'place', type:'barriere', line}`), bouts libres au-delà de la maison et calés sur les bouts de traits ; sur un palier / balcon -> `off` = son bord avant. Aperçu de façade zoomable (molette, clic droit glissé, ⟲). ITE : bas par façade `vues[vk].iteBas` ('rdc' par défaut = départ en haut du soubassement, 'sol' = jusqu'au rail près du sol) et `vues[vk].sbFin = 'd3'` (enduit du soubassement, ligne « — soubassement » des surfaces) ; 3D : `data.iteBas[vk] = {b, sb}`. ⚠ Changement de comportement : les dossiers existants avec soubassement ont désormais l'ITE qui démarre au RDC. Rien côté QLYGO / site-dp.

## 10/12 (QlygoCAD) — v1.1.171 : escalier « Arrive sur » (`o.land` = index du palier / balcon, `PUI.stairOnto` / `stairsFollow` : même hauteur, collé à son bord, suit ses déplacements ; limon raccordé à l'épaisseur de la dalle `lep`). Aimantation précise des poignées sur le plan de façade (bouts de traits, verticales / horizontales, seuils ; Alt = sans) et Tab pour changer de trait à la pose d'une barrière. Barrière dans le vide -> bannière (terrasse / balcon dessous, au sol, voulu). TOITURE dans ④ : `velux`, `cheminee`, `lucarne`, `fronton` (pignon en façade = façade divisée) — modèle `PUI.roofFn(M)` (z du toit du corps principal) + `roofParts` (faces 3D `role:'p3'`, z depuis le niveau 0, `hg = 0`) partagées par les élévations (projection + coupe sous la silhouette du toit) et la Vue 3D. Matériau de la façade existante par vue `vues[vk].mat = { t: enduit|pierre|brique|bardage|beton, col }` (⑤) : hachure sur l'AVANT (et l'APRÈS si non isolée), texture en 3D (`data.matFac`). Rien côté site QLYGO.

## 10/12 (QlygoCAD) — v1.1.172 : Ctrl+Z / Ctrl+Y dans Création de plans (historique des données `plansGen` : une photo JSON à chaque génération, 80 pas, remis à zéro à l'ouverture d'un fichier ; boutons ↶ ↷ dans l'en-tête du panneau ; fenêtre séparée -> message `{t:'undo', dir}` ; un champ en cours de frappe garde l'annulation du navigateur). EAUX PLUVIALES dans ④ : `maison.gout` (false = pas de gouttières en 3D) et `maison.gtMat` (zinc | pvc | alu | cuivre) ; nouvel objet `descente` (`u`, `zt` vide = égout `He`) -> pièce `role:'dp'` (`zn1` = haut depuis le niveau 0, `deb` / `drop` = col de cygne jusqu'au bord du débord) dessinée sur les élévations (tuyau, colliers, dauphin, naissance ; col de cygne vu de côté) et en 3D (gouttières demi-rondes sous les bords d'égout + descentes). Rien côté site QLYGO.

## 10/12 (QlygoCAD) — v1.1.173 : Création de plans en mode EXCLUSIF (`#plansPanel.pg-x` recouvre la zone de dessin sous la barre de titre, ouvre sur ① Plan masse ; « ✏ Voir dans le dessin » quitte le mode). Maisons types (`MTYPES` dans plans-ui.js). Chien assis : gouttières (`role:'gt3'`, a/b en m depuis le niveau 0) + 3 poignées vue de côté (`lf` / `lb` / `lk`). Objets de toit devant les tuiles (`pgHoleUnion` : trous disjoints avant le remplissage pair-impair). Escalier accroché aux traits à la pose (`snapPl`, Alt = libre). Nouveaux objets : appui / seuil par menuiserie (`m.appui` = '' | 'beton' | 'pierre', 2D + 3D, hors surfaces), barrières `st:'portail'|'portillon'` (+ boutons Clôture / Portail / Portillon, 2 m devant la façade), toiture `type:'solaire'` (L, h le long de la pente, s ; une face `mat:'pv'` par panneau 1,13 × 1,72), bandeau = pierre `motif:'bandeau'`. En 3D, velux / panneaux posés SUR la couverture (+160 mm). DP3 automatique : `dp3Place(G0)` à chaque génération, entités `e.dp3 = 'avant'|'apres'` (calques « DP03 - … »), dans les cadres CADRES du tableau « DPC03 » (colonne façade = coupe longitudinale, pignon = transversale ; sol calé sur le trait horizontal du cadre), sinon 2 cadres à part au-dessus du DP2. Aucune modif côté QLYGO.

## 10/12 (QlygoCAD) — v1.1.174 : Ctrl+C / Ctrl+V dans Création de plans (sélection `pgSel` d'une ligne de menuiserie `tr.pg-mc` ou d'une carte d'objet, presse-papiers `pgClip`, collage sur la façade affichée ; handler `doc.__pgClipH`, champs de saisie non touchés). ④ Objets réorganisé (boutons par familles `pg-ogrid`, croquis sous le plan, cartes repliables `objOpen`) + « Affichage » par objet (`o.ord` = '' / 'avant' / 'arriere' -> biais du z des items dans `pgObjDraw`). Poignées balcon / palier (`l`, `r`, `z`, `g` garde-corps, `e` épaisseur) et pierre / bibliothèque (`l`, `r`, `h`). ② bascule Vue de dessus / Façade DP4 (`maisonVue`). Débord de toit PAR FAÇADE : `maison.Ds = {avant, arriere, 'pignon-g', 'pignon-d'}` (m, vide = `maison.D`), 2 pans / monopente ; `pgDs()` -> `boxes[0].Ds` (mm) lu par l'élévation (DL / DR), la DP3 (`DL`, `DR`), la 3D (`dSide`). Appui : `m.apEp`, `m.apDl`, `m.apSa` (m) et `m.apAp` ('' repris / 'englobe' / 'conserve'). Plan masse : cote manquante = simple avertissement (longueur du cadastre). 3D : rampe devant le sous-sol apparent (palier 2 m + pente ≈ 15 %), menuiseries de soubassement percées dans le bandeau. Barreaux des garde-corps jusqu'à la main courante.

## 10/12 (QlygoCAD) — v1.1.175 : crash Ctrl+V corrigé (`pgHoleUnion` : boîtes englobantes, points alignés retirés, budget de morceaux) · cases de saisie toutes à 64 px · ④ objets à SÉLECTIONNER avant de bouger (`pgSel` + poignées filtrées) · code couleur unique des poignées (`HC` : rouge haut, vert bas, orange côtés, bleu intermédiaire) · barrière reliée à un palier / balcon (`o.on`, `barsFollow`) + blocs (`blockRoot` / `blockOf`, `pgObjShift` déplace la tête du bloc) · spectre pendant les glisser · accroches fines sur l'aperçu (`pgShotSnap`, pont `snap` / `osnapState` / `osnapToggle`) · chien assis : poignée `k` à la pointe aimantée sur le faîtage ; pierre / libre : poignée `b`. Pas de changement côté QLYGO.

## 11/12 (QlygoCAD) — v1.1.176 : ② « Parties de la façade » (`vues[vk].parts = [{ w, t: 'fac'|'pig', mat, pid }]`, `partsSync` / `partsSyncAll` appelé dans `pgGenerate` : une partie « pignon » = objet `fronton` avec `pid`, piloté) · code couleur unique des objets `OBJ_COL` (bouton ＋, carte, cadre du plan, croquis) · clavier sur l'objet sélectionné (flèches, Suppr, Échap) · `objSplice`. Pas de changement côté QLYGO.

## 11/12 (QlygoCAD) — v1.1.177 : plan DP4 de Création de plans précis — zoom net (`pgViewShotHi` redessine la zone visible, `pgShotPaint` partagé), point de base pour déplacer menuiseries / objets (`pgShotPts`), accroches sur tous les traits sans s'accrocher sur ce qu'on déplace (`pgShotSnap(..., ex)`), pont `shotHi` / `shotPts`. Pas de changement côté QLYGO.

## 11/12 (QlygoCAD) — v1.1.178 : ② maisons types en VIGNETTES (`mtypeSvg`, bandeau d'accueil `.pg-mtwel` tant que `G0.mtypeSeen` est vide, `M.mtype` = type choisi, « ✅ Style … prêt ») · « ℹ Détails du plan » (note + contrôle des cotes du repérage) replié par défaut (`CTL_OPEN`) · pignon de partie : cases Sommet / Angle dans la carte de la partie + point rouge 'h' visible sur le plan de façade de ② ; `o.hfm = 1` = hauteur choisie, gardée par `partsSync` quand la largeur change ; sommet jusqu'à faîtage + 3 m · soubassement par façade : une façade en pente (`hsK`) ne fixe plus les coins de ses voisines (`pgHsC`) · niveau « Soubassement » proposé dès qu'un `hsF` > 0 · décroché au nu d'un pignon : mur d'un seul tenant (pas de trait vertical) sur ce pignon (`pignonVol`, `stepVol`) · ④ : boutons Barrière / Clôture / Portail / Portillon retirés des plans 2D (les anciens objets restent listés) · vue3d : baie sous le départ de l'ITE (soubassement non isolé) = pas de retours d'isolant ni d'appui repris.

## 11/12 (QlygoCAD) — v1.1.179 : simplicité & couleurs — boutons ＋ (③ `addm`, ④ `objAdd`) glissables comme TAMPONS sur le plan de façade (`.pg-stamp`, dépôt = `objOp place` / menuiserie centrée via `r.fe`) · double-clic = ouvrir (ligne / carte) · clic droit sans glisser = menu `.pg-ctx` (Ouvrir, Dupliquer = Ctrl+C/V simulés, Répartir ce niveau, Retirer) · cotes roses en direct pendant un glisser (`r.fe` = bords de la façade renvoyés par la photo du plan ; `pgOrigins` garde `m0`, `W`) · `bridge.spread(vk, idxs)` → `pgMenuSpread` (écarts égaux, bords compris ; message `spread` pour la fenêtre séparée) · ② forme du toit en images (`data-toitp`) · `STEP_COL` (couleur par étape, `host.dataset.pgst` + `--sc`), `MENU_COL` (couleur par sorte de menuiserie), pastilles d'état `.pg-tdot` sur les onglets de façade.

## 11/12 (QlygoCAD) — v1.1.180 : DEUX Objets séparés + recopie automatique du tableau. `scene.entities` = l'Objet ACTIF (`objSpace` = 'classic' | 'plans'), l'autre attend dans `spaceStash` {ents, history, redo} (`spaceSwap`, `goSpace`). Fichier .qcad : `ents` = dessin classique (toujours), `entsP` = Objet plans, `lnkOn` = {classic, plans}. L'Objet plans naît (`spaceInitPlans`) comme copie du tableau DPC02/03/04 (cadres, titres, zones liées) sans le contenu des cases ; les entités `pg`/`pm2`/`dp3` déménagent du classique. `pgGenerate` / `pm2Place` / `dp3Place` passent d'eux-mêmes dans l'Objet plans (`pgSpace`). `dpGate` ne bloque plus les PDF du dessin classique. Recopie : `boardCells()` (blocs DPC0x, colonnes FAÇADE…, rangées entre traits traversant tout le bloc), rangées 0/1 → 2k/2k+1, copies `e.lnk = 1` verrouillées (non sélectionnables), `lnkSync` toutes les 700 ms sur changement d'empreinte des rangées du haut. Onglets « 📐 Objet » / « 🏗 Objet plans » / « 🔁 Recopie auto », commandes OBJET / OBJETPLANS / RECOPIE. Aucun changement côté site-dp.

## 11/12 (QlygoCAD) — v1.1.181 : plan masse prêt tout seul dans l'Objet plans (`pmOnCad` : le cadastre est lu dans l'Objet classique ; `pmStart` repasse en 'classic' le temps du ① puis revient en 'plans'). ✂ ZONES DÉCOUPÉES du plan masse : `pm.zones = [{ e (trait), d (m), from 'a'|'b', nature (ZONE_NAT), note, fin }]`, géométrie `PUI.pmZoneGeo` / `PUI.pmVirt` / `PUI.pmEdgeFin` ; à la validation `pmZonesCarve` coupe le rectangle du trait et la zone devient une annexe `zone: true, split: true` (`pmZoneAnnex`, finition propre, `V.fin['aN']`) — l'ITE de la maison s'arrête avant le garage. ④ objet sélectionné = poignées + points d'accroche seuls (contour pointillé au survol), un point d'accroche `.pg-opt` glissé déplace l'objet depuis ce point. ⛰ Pente du terrain dans ④ : `M.hsE[vk] = { l, r }` (soubassement visible aux 2 bouts, prioritaire dans `pgHsC`) + `M.hsK` ; la 3D suit le profil par façade (`pg3dScene().hsP`). ITE des pignons : `pgIteTop(M, vk, k)` — maison 2 pans, pignon sans débord (débord < ITE + 5 cm) → faîtage − 20 cm, ou `vues[vk].iteHaut` (m, réglage manuel ⑤) ; 2D (traits d'angle + trait du haut), surfaces, 3D (`iteCap`, `clipProf`). Aucun changement côté site-dp. EMPRISE AU SOL AUTOMATIQUE : `pgEmpAuto(G0)` au début de chaque `pgGenerate` → `G0.emp = {avant, apres, iso, proj, src: 'pm'|'vol'}` et `scene.emprise = {avant, apres, polysAvant, polysApres, auto: true}` + `layoutData.empAvant / empApres / empCreee` de toutes les pages (avant = aire de `PUI.pmVirt(pm).P`, après = `pgOuter` décalé de l'épaisseur ITE / D3 de chaque trait + annexes `projet` hors terrasse / perron / pergola). Le site-dp n'est pas modifié (l'emprise du dossier en ligne n'est pas renvoyée).

## 11/12 (QlygoCAD) — v1.1.182 : 3D → plans, étape 1. Dans `engine/vue3d.html`, l'élément SÉLECTIONNÉ (menuiserie `userData.pick`, ou pièce d'objet `userData.opick = {oi, face, type}` posée par `objOne` + `pgObjAll` qui transmet `of` / `pid`) se glisse dans le plan vertical de sa façade (`dragStart` / `dragMove` / `dragEnd`, au cm, Ctrl = un seul axe) ; au lâcher, message `{ t: 'mv', v, i (n° de menuiserie ou 'o' + n° d'objet), dx, dy (mm) }` → `pg3dOnMsg` appelle `pgMenuShift` (même chemin que le glisser sur la page : historique, `pgGenerate`, `pg3dPush`). Aucun changement côté site-dp.

## 11/12 (QlygoCAD) — v1.1.183 : nouvelles FORMES DE TOIT. `maison.toit` accepte aussi 'demicroupe', 'mansarde', 'papillon' ; 2 pans dissymétrique = '2pans' + `maison.fx` (% depuis la face avant, ou le pignon gauche si `faitage:'y'` ; vide = 50). Réglages (m, vides = auto) : `maison.dc` (hauteur de la petite croupe de la demi-croupe, auto 1/3), `maison.mh` / `maison.mr` (hauteur et recul du brisis de la mansarde, auto 60 % / 12 %). Profil commun `PUI.roofProf(t, C, he, hf, o)` + `PUI.roofOpt(M, k)` + `PUI.roofCut` (copie dans `engine/vue3d.html`), `boxes[0].ro` (mm) ; `roofFn` (z / pan) suit, donc la DP3 aussi. Le sélecteur en images de ② (`ROOFS_P`) a 8 formes (« Décalé » = dissymétrique). Décrochés et ITE « faîtage − 20 cm » restent réservés au 2 pans symétrique. Aucun changement côté site-dp.

## 11/12 (QlygoCAD) — v1.1.184 : ÉLÉMENTS DE FAÇADE = nouveaux motifs de l'objet `type:'pierre'` : `motif:'genoise'` (+ `rangs` 1–4, h = 0,12 × rangs, sous l'égout), `'corniche'` (h 0,30), `'colomb'` (+ `col` 'diag'|'croix'|'droit', `pas` m ; pièces calculées par `colombMembers(o)` → part `mem` [[s0, z0, s1, z1]…], coupées aux menuiseries : `pgSegOut` en 2D avec `holesR`, `segOut` en 3D avec `data.menus`). Boutons de ④ : Génoise / Corniche / Chaînes d'angle (pose `chg` + `chd`) / Colombages (`FAC_ELT`, `facadeElt(M, motif, Wf)`). 3D : génoise = lits de mortier + bouts de tuiles canal, corniche = 3 gradins, colombages = bois 15 × 4 cm ; génoise / corniche descendues sous la sous-face du débord côté gouttière. Aucun changement côté site-dp.


## 11/12 (QlygoCAD) — v1.1.185 : RENDU 3D PLUS RÉALISTE (`engine/vue3d.html` seul) : tone mapping `NeutralToneMapping`, ciel en dégradé (`skyTex`, fond + `scene.environment` via PMREM, brouillard couleur horizon `SKY_HZ`), soleil plus chaud ; textures redessinées sans couture (`wrapRect`) : tuiles 512 px avec galbe / nuances / ombre de rang + `bumpTuiles`, enduit 256 px nuancé + `bumpEnduit` ; relief (`bumpMap`) aussi sur brique / pierre / bardage / béton / ardoise (`qBump`) ; vitres qui reflètent le ciel. Bouton « ✨ Qualité » (Éco / Normale / Haute, `localStorage` `qlygocad.3dQual`, `applyQual`) ; baisse automatique d’un cran si la médiane de 40 images de suite dépasse 60 ms (`qFrame`, désactivable par `window.QCAD_NOAUTO`). `toneMapped:false` sur les MeshBasicMaterial (étiquettes, Street View) et les tuiles Google 3D (couleurs photo inchangées). Aucun changement côté site-dp.


## 11/12 (QlygoCAD) — v1.1.186 : MAISONS TYPES COMPLÈTES (étape 1 du plan « maisons types »). `MTYPES` (engine/plans-ui.js) passe de 7 à 27 entrées (les 7 premières inchangées : `M.mtype` reste un indice, NE JAMAIS RÉORDONNER) ; 4e case = fiche `{ fam, dep:[codes département], mat:[type, couleur], roof:"#hex", o:[éléments] }`. `mtApply(G0, i)` pose hauteurs + toit, `VO.mat` des 4 vues (+ `VO.matTpl`), `M.toitTpl` (couleur de toiture par défaut, utilisée par la 3D après `toitCol` et la photo aérienne), et les objets (cheminées, chiens assis, chaînes, génoise, corniche, colombages, bandeau, rez en pierre, perron, balcon) marqués `o.tpl` = signature : au changement de style, seuls les éléments non retouchés sont retirés. Accueil de ② : puces de familles (`MT_FAM`) + « ⭐ Suggérées » d’après `G0.dep` = département du code postal de la fiche (`pgDepOf` / `pgDepSync` dans app-poc.js). Carte Maison : style courant + « 🔄 Changer de style… ». Aucun changement côté site-dp (lit seulement `adresse_cp` / `chantier_cp` déjà reçus).


## 11/12 (QlygoCAD) — v1.1.187 : TOITURE (étape 2 du plan « maisons types »). Nouveaux champs de `G0.maison` : `couv` ('meca'|'romane'|'canal'|'plate'|'ardoise'|'zinc'|'bac', liste `COUVS` + `COUV_PAT` dans engine/plans-ui.js → hachure 2D via `pgCouv()` dans app-poc.js, texture 3D `couvTex` dans engine/vue3d.html ; nouvelle hachure `canal` dans engine/render.js + export PDF), `rive` ('mac' = pignons maçonnés au-dessus du toit, débord des pignons mis à 0 ; `riveTpl` si posé par une maison type). Toit en L : `pgBoxes` calcule `b.ext = {s, len}` pour une aile 2 pans collée côté gouttière, faîtage perpendiculaire → toit prolongé jusqu'au faîtage de la maison (2D `facadeVol` el/er, 3D dalles prolongées). Cheminée : `chemPig(o, M, B, 'g'|'d')` = souche sur le pignon. Lucarne : `o.forme` ('chien' défaut | 'fronton' | 'passante' | 'gerbiere') + `o.hb` (passante : descend sous l'égout) ; la face avant d'une passante porte `notch:1, nd` → `notchOf(b, sd)` (vue3d) coupe le pan de toit et la gouttière devant elle. Maisons types : champ `couv:` et `rive: 1` (longère bretonne, néo-bretonne : souches 'pg'/'pd'). Aide F1 : 5 entrées ajoutées.


## 11/12 (QlygoCAD) — v1.1.188 : FAÇADES (étape 3 du plan « maisons types »). `MATS` (engine/plans-ui.js) gagne 'meuliere', 'granit', 'prefa' (hachures 2D `meuliere` = nouveau motif `hatchMeuliere` d'engine/render.js + export PDF, granit = 'pierre' 420, préfa = nouveau motif `grille` ; textures 3D `texFac.meuliere/granit/prefa`). Nouveaux champs de vue `G0.vues[v]` : `matR = {t, col}` (rez-de-chaussée d'un autre matériau, coupé au plancher de l'étage ; 3D `data.matFacR[v] = {t, col, z}` → mur en 2 morceaux) et `enc` ('pierre'|'brique'|'enduit' : encadrements des baies, `pgEncad` en 2D, `encad3` en 3D, cachés après ITE/D3 ; menus 3D portent `enc`). Volet `'persienne'` (listes VOL/VOLA ; 2D = dessin battant de la bibliothèque redessiné par `persGeom(it)`, 3D = `MAT.persienne`). Type de menuiserie `'oeil'` (œil-de-bœuf rond, w = diamètre ; 2D `pgOeil`, 3D trou rond dans `wallMesh` + menuiserie ronde). Maisons types : `matR`, `enc`, `vol` (→ `G0.maison.volDef`, volet des nouvelles fenêtres) ; chalet = rez pierre (plus d'objet « rez »), meulière = matériau meulière + encadrements brique, longère bretonne = granit, Phénix = préfa. Aide F1 : 5 entrées.

## 11/12 (QlygoCAD) — v1.1.189 : AVANCÉES (étape 4 du plan « maisons types »). Six nouveaux types d'objets `G0.objets[]` (engine/plans-ui.js, ensemble `FAC_O`, exporté dans `QCAD_PLANS_UI`) : `marquise`, `auvent` (`forme` 'appentis'|'2pans', `pente`), `bow` (bow-window, `forme` 'pans'|'carre', `all`, `h`, `pente`, `mat`), `porteaf` (porte-à-faux / encorbellement, `h`, `mat`, `cons`), `trifen` (fenêtre triangulaire de pignon, `pente` vide = celle du toit), `lambreq` (lambrequins, `forme` 'dents'|'festons', `h`, `pas`). Champs communs : `u`, `L`, `A` (avancée), `z0` (hauteur DEPUIS LE SOL). Géométrie = faces `role:'p3'` (comme les objets de toiture) construites par `facParts` dans le repère `roofFrame` ; nouveaux drapeaux de face : `av` (avancée : le bas de ses murs se dessine en 2D), `fix` (suit l'ITE en 3D sans changer de matériau), `holes` (face percée des menuiseries de la façade : 3D = même chemin que `bas`, 2D = pas de masque), `d2` (lambrequins d'égout : remontés en 2D car l'égout y est dessiné à He), `lam`. vue3d : `ins = q.wall || q.fix`, `wm` seulement pour `q.wall`, matériau `'bois'` → `MAT.bois`. Maisons types : `o:` accepte `['lambreq']` (pignons), `['marquise']`, `['porteaf']` (si étage), `['bow', 'etage']` ; chalet = lambrequins, meulière = marquise, alsacienne = porte-à-faux, maison du Nord = bow-window d'étage. Aide F1 : 5 entrées.

## 13/12 (QlygoCAD) — v1.1.190 : CRÉATION DE PLANS AU TACTILE (tablette). Nouveau fichier `engine/touch.js` (chargé par `poc.html`, `engine/plans-window.html`, `engine/vue3d.html`) : traduit les gestes au doigt en événements souris pour les zones qui n'écoutent que la souris (`#cv`, `.pg-shw`, `.pm-svg`, boutons ＋ `addm` / `objAdd`, tout élément marqué `data-touch="mouse"`). 1 doigt = clic gauche maintenu, toucher = clic (+ double-clic), appui long = clic droit, 2 doigts = bouton du milieu (déplacer), pincer = molette. Le fond vide de l'aperçu de façade laisse défiler la page. Barre de touches flottante `.qt-bar` (Échap, Entrée, Suppr, Ctrl+Z/Y, Maj/Alt/Ctrl maintenues) ; classe `qt-touch` sur `<html>` et `window.QCAD_TOUCH`. Vue 3D : 2 doigts = déplacer la caméra. CSS `@media (pointer: coarse)` dans `engine/plans-ui.css` (poignées et boutons plus grands). Rien ne change à la souris. Côté QLYGO : rien à faire pour cette version ; pour l'utiliser sur iPad il faudra servir QlygoCAD dans Safari (route à prévoir côté site, à décider).

## 14/12 (QlygoCAD) — v1.1.191 : QLYGOCAD DANS UN NAVIGATEUR DE TABLETTE (réponse au constat du 14/12). Côté QlygoCAD, le paquet `dist/` est prêt à être servi tel quel par qlygo.fr (même origine) : `qlygoNative` utilise déjà `fetch` natif hors Tauri ; `?dossier=<n>` est déjà lu au démarrage (`bootPlan`) ; le garde-fou de `poc.html:17` est conservé. Ajouts : (1) Vue 3D hors Tauri sur écran tactile = **cadre par-dessus l'éditeur** (`#pg3dOv`, iframe `engine/vue3d.html`, même BroadcastChannel) au lieu d'un `window.open` ; (2) bouton « ↗ Fenêtre séparée » masqué dans un navigateur tactile (classe `qt-web` posée par `engine/touch.js`) ; (3) **ruban** au doigt : plus de réduction d'échelle, boutons 31 px, la rangée défile (`fitRibbon`) ; (4) **ligne de commande** : bouton ⌨ (ouvre le clavier de l'écran sur `#cmd`) et ☰ (palette des commandes courantes, lancées comme une saisie + Entrée). Rien ne change sur PC. **À faire côté QLYGO (zone site-dp)** : servir `dist/` (ex. `/qlygocad/`) derrière la connexion, et vérifier le jeton CSRF / cookies en même origine. Les fenêtres Tauri (`WebviewWindow`, titre, focus, `qlygocad://`) restent gardées par des tests `window.__TAURI__` et ne gênent pas le navigateur.
   ↳ Complément 14/12 : **mise en ligne branchée**. `release.yml` dépose désormais `qlygocad-web.zip` (le dist/ sans launcher.html) sur chaque Release ; `prepare-dist.mjs` écrit la vraie version dans `RUNNING` de poc.html (auto-rechargement des onglets ouverts à la sortie d'une version). Côté site-dp (branche `claude/optimistic-meitner-hg90a9`, commit 3417489) : route `/qlygocad/` derrière la connexion, qui télécharge ce zip toute seule (1er accès puis toutes les 10 min) dans `backend/qlygocad_web/`. En web sur qlygo.fr, `qlygoNative` appelle l'API en même origine (`location.origin`) et lit le jeton CSRF dans `document.cookie`.

## 14/12 (QlygoCAD) — v1.1.192 : MODE TABLETTE = CRÉATION DE PLANS SEULE + PAVÉ NUMÉRIQUE. Dans un navigateur tactile (classes `qt-touch qt-web` d'`engine/touch.js`), `app-poc.js` pose `qt-plans` sur `<html>` (sauf `?classique=1`) : la Création de plans s'ouvre toute seule dès qu'un plan / dossier est ouvert (`hideHome`), ne peut plus être fermée (`pgPanelHide`, `pgModeQuit`, `bridge.close` sans effet), le bandeau ne garde que 🏠 Accueil / 💾 Enregistrer, l'en-tête du panneau perd « Voir dans le dessin », ✕, « Fenêtre séparée », « Lire le plan masse à la main » ; la barre de touches perd ⌨ ☰ ⇧ Alt Ctrl. Cotes : sur écran tactile, les `input[type=number]` de la Création de plans deviennent `type=text inputmode=decimal` (pavé chiffres + virgule) ; la propriété `value` de ces champs est interceptée (affiche « 2,75 », le code lit « 2.75 »). Côté site (branche `claude/optimistic-meitner-hg90a9`, commit ee6f6bb) : bouton « Ouvrir dans QlygoCAD » de `dossier.html` → `/qlygocad/?dossier=<n>` sur tablette.
   ↳ v1.1.192 (suite, même jour) : en mode tablette (`qt-plans`), la `.titlebar` est cachée et le panneau prend tout l'écran ; l'en-tête du panneau gagne 💾 Enregistrer / ⛶ Plein écran / 🚪 Quitter (bridge `tablet`, `save`, `full`, `quit` ; Quitter → `/dossier?numero=<n>` du site QLYGO, ou `/app`). Plein écran (Fullscreen API) demandé au premier toucher. Messages en bulle (`qtToast`) puisque la console est cachée. ① Plan masse : `tbWizard` (engine/plans-ui.js) range `.pm-side` en cartes repliables (traits / épaisseurs / voirie / position / validation), formulaire à gauche, plan à droite (CSS `html.qt-plans …` dans plans-ui.css).
   ↳ v1.1.193 : tablette — ② Maison & toiture aussi en formulaire par étapes (`TB_DEFS.maison` dans engine/plans-ui.js : style, dimensions/hauteurs, sous-sol, toiture, volumes accolés, parties de façade, extensions, fin → ③), plan à droite (`.tb-grid`), résumés mis à jour pendant la saisie ; barre ⌨ flottante cachée en mode tablette (doublon de l'en-tête).
   ↳ v1.1.194 : tablette — ③ Menuiseries en étapes (`TB_DEFS.menu`, état par façade `menu|<vue>`) : le tableau devient une fiche par menuiserie (`.tbm-list`, étiquettes `data-l` tirées de l'en-tête), toucher une menuiserie du plan = sa fiche surlignée (`tb-msel`), « Façade suivante » / « Passer à ④ ». Aperçu de bibliothèque au survol caché sur tablette.
   ↳ v1.1.195 : iPad — plus d'API Fullscreen sur iOS (WebKit la quitte au focus d'un champ / au glissé) : `qtIOS()` / `qtStandalone()` (classes `qt-ios`, `qt-standalone` sur <html>), ⛶ affiche comment passer par l'écran d'accueil, caché en mode application ; `setFullscreen` (F11 / Options) idem sur iOS. API gardée sur PC, launcher et Android. poc.html : metas `apple-mobile-web-app-capable` / `mobile-web-app-capable` / status bar `black` (pas de manifeste : celui de QLYGO a start_url « / »). Panneau tablette : zones sûres env(safe-area-inset-*) et hauteurs du plan en 100dvh. Merci à QLYGO pour le diagnostic.
   ↳ v1.1.196 : tablette — PAVÉ NUMÉRIQUE QlygoCAD (engine/touch.js, `.qt-kp`, actif quand <html> a `qt-plans`) : les champs `inputmode=decimal` du panneau passent en lecture seule (le clavier de l'iPad ne s'ouvre plus), toucher = pavé en bas à gauche (0-9 , ⌫ C − ◀ ▶ OK) ; valeur validée par input + change comme une frappe ; « clic fantôme » après un toucher sur le pavé avalé 0,5 s. `window.QCAD_KP` (open / close / el) pour les tests.
   ↳ APPLI iPad QLYGO (hors version QlygoCAD) : dossier `ios-app/` (Swift/UIKit, WKWebView plein écran sur https://qlygo.fr/app, XcodeGen) + workflow `.github/workflows/ipad-app.yml` (macos-latest, IPA NON signée publiée sur la pré-version `ipad-app`, jamais « latest » : le site et le launcher lisent toujours les releases `v*`). Installation gratuite : Sideloadly sur PC Windows + identifiant Apple (7 jours). Dans l'appli : `window.__qlygoIPad = true` et « QlygoIPad/1.0 » dans l'user-agent (QlygoCAD : `qtStandalone()` vrai, pas de ⛶), cookies gardés, confirm()/alert() natifs, téléchargements -> feuille de partage, 3 doigts vers le bas = recharger. Côté site QLYGO : rien à changer (même origine qlygo.fr).
   ↳ v1.1.198 : iPad — le clavier de l'iPad ne s'ouvre plus par-dessus le pavé QlygoCAD (constaté dans l'appli). Les champs du pavé sont marqués `data-qtn` et passent en lecture seule + `inputmode="none"` dès leur création (avant : seulement au focus, trop tard pour iOS ; et les cotes `inputmode=decimal` du plan masse n'étaient jamais préparées). Un tap sur une cote ouvre le pavé SANS focus (touchend annulé) ; un focus() venu du code (toucher un trait du plan) ouvre le pavé puis rend le focus. Le pavé ne donne plus le focus au champ suivant. Rappel côté site : la route `/qlygocad/` vérifie les nouvelles versions en arrière-plan, donc le 1er chargement après une sortie peut encore servir l'ancienne (un rechargement suffit).
   ↳ v1.1.199 : tablette v2 (maquette validée par Quentin, « tout remplir sans faire défiler ») — `tbChrome` (engine/plans-ui.js, après `tbWizard`, à chaque rendu tablette) : `.pg-head` devient UNE barre (`.tb-bar`) qui reçoit `.pg-steps` (`.tb-steps`, chiffre seul sauf l'étape ouverte, `🚦` + compteur), ↶ ↷ après l'espace, menu `⋯` (`.tb-more` / `.tb-menu`) qui reçoit Repérage, Miroir, ⛶, Quitter (mêmes `data-a`, mêmes écouteurs) ; `.pg-tabs` (`.tb-fac`) descend en tête de `.pg-sl` / `.tb-side`. ③ : `tbMenuList` = liste courte (`.tbm-sum` dans la case réf.) + une fiche (`tr.tb-msel`, `W.sel` ; une menuiserie ajoutée ouvre sa fiche) ; les `<select>` de ≤ 6 options courtes de la fiche deviennent des boutons (`.tb-chips`, la liste reste cachée et reçoit `change`). Pavé (engine/touch.js) : en bas à DROITE sous le plan, 2 rangées de 8 touches. PC : rien ne change.
   ↳ v1.1.200 : tablette — ① Plan masse en ONGLETS (`TB_TABS.masse` dans engine/plans-ui.js : `tbWizard` ajoute `.tb-tnav` et n'affiche que la carte ouverte, `.tb-tabsmode`), bouton ⛶ Plein écran sur le plan (`pmFull`, `data-a="pmFull"`, classe `.pm-fullw` sur `.pm-svgw` : fixe, plein écran, aussi pour la vue de dessus de ②) ; pincer à 2 doigts fluide sur `.pm-svg` (engine/touch.js passe le facteur exact `ev.qtScale` à l'événement wheel, lu par le zoom du plan masse) ; `gesturestart`/`gesturechange` annulés en mode tablette (iOS ne zoome plus toute la page).
   ↳ v1.1.201 : tablette — PLEIN ÉCRAN PARTOUT : `paintShot` (engine/plans-ui.js) ajoute un bouton `.pg-fsb` (⛶ Plein écran / ✕ Réduire) sur chaque façade `.pg-shot` (③ ④ ⑤ et vue façade de ②) quand <html> a `qt-plans` ; il partage le drapeau `pmFull` du plan masse et met `.pg-fullw` (position:fixed, tout l'écran) sur la façade. Pincer fluide sur les façades : touch.js transmet `qtScale` aussi sur `.pg-shot` et `el.onwheel` l'applique tel quel. CSS en fin de engine/plans-ui.css. Rien côté QLYGO.
   ↳ v1.1.202 : tablette — ONGLETS PARTOUT : `TB_TABS` (engine/plans-ui.js) gagne `maison` (8 onglets, 2 rangées `.tb-many`) et `menu` (Menuiseries / Niveaux / Terminé) ; nouvelle `tbSecTabs` (appelée avant `tbChrome`) : ④ = un onglet par catégorie de `.pg-obtns` (`.tb-objtabs`, état `tbObjTab`), ⑤ = une section `.pg-s` de `.pg-sl` par onglet (`.tb-fintabs`, état `tbFinTab`, gardé d'une façade à l'autre). ② : toucher un autre onglet que Style met `mtypeSeen` (= « plus tard »). Boutons d'objets sur 3 colonnes, texte sur 2 lignes. Rien côté QLYGO.
   ↳ v1.1.203 : **MODE INTÉGRÉ dans la fiche QLYGO** (`/qlygocad/?hote=1`, iframe même origine ouverte par le « mode avancé » de `fichier-prepa`). Bloc « MODE INTÉGRÉ » d'app-poc.js (`HOTE`, `hoteMsg`, `hoteEnvoi`, `hoteEtape`, `hoteReperage`, `hotePieces`) + classes `qt-hote` / `qt-gele` sur `<html>`. Échanges par `postMessage` (tous `{qc:1, t:…}`) — fiche → QlygoCAD : `ouvrir {doc, data, etape, vue, gele}`, `etape`, `fiche`, `reperage`, `cadastre`, `gele`, `pieces {rid}`, `envoyer {rid?}` (avec `rid` : réponse `vide {rid}` une fois le plan envoyé), `bonjour` ; QlygoCAD → fiche : `pret`, `ouvert`, `doc {doc, etat}`, `etat`, `masseOk`, `pieces {rid, bloc, avert, fichiers:[{code,titre,echelle,bytes}]}`, `image3d {avant, apres}`, `vide {rid}`, `erreur`, `quitter`. `pieces` envoie d'abord le `doc` à jour : les plans validés et le plan gardé sont toujours les mêmes. Codes des pièces : dp2, dp2b, dp3, dp4_avant, dp4_arriere, dp4_pignon_gauche, dp4_pignon_droit. **Ne pas renommer ces messages sans modifier `fichier-prepa-src/src/avance/PlanCad.jsx` côté site-dp.** Aucune connexion ni lecture réseau de dossier dans ce mode : tout vient de la fiche. 3D (`engine/vue3d.html?hote=1`) : canal `qlygocad-3d-hote`, « ↔ Comparer » avant / après, image pour le dossier, 3/4 cadré sur la maison. Dans l'aperçu des façades, les traits noirs sont éclaircis à l'écran seulement. Toutes tablettes : boutons de fin du plan masse sur deux lignes, onglets de ① sans texte coupé.
   ↳ v1.1.204 : retours du test sur iPad. (1) **Plein écran** : sortie toujours possible, bouton `#qtPleinX` au niveau du `<body>` + Échap + nouveau message `plein` dans les deux sens (`{t:'plein', on}` QlygoCAD → fiche ; `{t:'plein', on:false}` fiche → QlygoCAD), classe `qt-plein`. (2) **Plan masse tablette** : fiche du trait touché (`.pm-card`), `pmCutDo` / `pmCutUndo` (maison coupée : `edge.mit = true`, `fin:'non'`, l'autre moitié dans `pm.ctx.bat`, copie d'origine dans `pm.avant`), `pmBumpV` (décroché), `pmDropV` (retirer un trait), `pm.edit = true` dès que le contour a changé ; zoom fluide par `viewBox`. (3) **③** : onglet Niveaux avant Menuiseries. (4) **Forme lue sur la photo** : la fiche envoie `facades[f].mur` (contour en %, seulement s'il a été dessiné) dans le repérage ; `PUI.murForme` le découpe en morceaux (`fac`, `pig`, `pente`, `croupe`), `pgForme(G0, force)` pose hauteurs, parties de façade et volumes (`annexes[].forme = true`). État dans `G0.forme = {sig, txt, av, ap, change, neuf}` ; `etat.forme` = résumé pour la fiche. PC et launcher : écrans inchangés.
   ↳ v1.1.205 : tablettes, **mise en page pour TOUTES les tailles** (contrôlée de 507 à 1366 px de large, couchée et debout). Bloc « TABLETTE : tout tient dans sa colonne » à la fin d'`engine/plans-ui.css`, seulement sous `html.qt-plans` : cartes (volumes accolés, extensions, objets, parties) dont les champs passent à la ligne, `.pg-objs` (pompe à chaleur) en carte, rangées `.pg-f` / `.pg-et` refaites, et `@media (orientation:portrait)` = plan en haut, formulaire dessous sur toute la largeur. `fitSel` (engine/plans-ui.js) donne toute la largeur (`.tb-lg`) à une liste dont le texte ne tient pas. Vue 3D intégrée : les boutons de vue passent à la ligne sur un écran étroit. PC et launcher : écrans inchangés.
   ↳ v1.1.206 : retours du test sur iPad (2). (1) **3D : menuiserie perdue** : une baie derrière une terrasse, une pergola ou un garage bas était posée sur le volume accolé ; `murAt` / `holeAdd` (engine/vue3d.html) la remettent sur le mur de la maison. (2) **④ Objets sur tablette** : un seul grand plan à la fois, bascule Façade / Vue de dessus, pose guidée en plein écran (`.pg-obj1`, `.pg-pose`). (3) **`pieces {rid, partiel:true}`** : la fiche demande les plans AVANT validation (aperçu du dossier) ; QlygoCAD rend toutes les feuilles possibles et liste ce qui reste à finir dans `bloc`, sans rien valider. (4) **Hauteurs mesurées** : le repérage peut contenir `facades[f].hauteurs:[{k:'mur'|'pointe', i:[points du contour], x0, v (m)}]` ; `PUI.murForme(…, mes)` les reprend au centimètre (égout, faîtage, partie basse) et `G0.forme` gagne `{mes, hs, hh, hsf}` (terrain plus bas d'un côté = `hsF`). (5) **3D réaliste** : nouveau module `engine/rendu3d.js` (`creerRendu`), 4e niveau de qualité `'photo'` (« ✨ Réaliste »), choisi d'office en mode intégré seulement ; sur PC la qualité d'office reste « Normale ». Enduit dessiné selon la finition : la fiche l'envoie dans les données 3D (`finition`, liste de `DossierContext.jsx`). Voisinage : une requête WFS IGN de plus (`BDTOPO_V3:troncon_de_route`). Boutons « 👤 Sur place » et « 🔍 Enduit » dans ce mode. `prepare-dist.mjs` met le jeton de version sur `rendu3d.js`. PC et launcher : écrans inchangés, à part ce niveau de qualité en plus.
   ↳ v1.1.207 : **l'image 3D du dossier suit le plan.** `image3d` porte maintenant `vue` (caméra + lumière), `sig` (ce que montre l'image) et `auto` ; `etat` porte `sig3d`. Si `sig` ≠ `sig3d`, la fiche envoie le nouveau message `image {vue}` pendant que la 3D est à l'écran : la Vue 3D attend d'être tranquille (rien en main, maison, terrain et voisins posés, 12 s au plus), refait les deux images sous le même angle et les renvoie avec `auto:true`, sans bouger la vue à l'écran (`imgDossier` / `imgSuivre` dans engine/vue3d.html, `hoteSig3d` dans app-poc.js). Rien si les plans sont figés. Une image rangée avant cette version n'a pas de `sig` : elle n'est jamais refaite toute seule. Tablette 960 px : trois textes ne sont plus rognés.
   ↳ v1.1.208 : (1) **Pavé des cotes façon calculatrice** (engine/touch.js, tablette) : chiffres 3 par 3, puis `,` `0` `⌫`, et C − ◀ ▶ dans une 4e colonne ; valeur et OK à gauche. Mêmes touches que le pavé de la fiche QLYGO. (2) **Message `cadastre {rid, data}`** : QlygoCAD répond maintenant `cadastre {rid, ok, etat}` une fois le plan envoyé ; `ok:false` = pas de réseau, l'ancien cadastre reste. (3) `etat.pmNeuf` = plan masse tel que le cadastre l'a donné, personne n'y a touché : la fiche peut le recharger sans demander. (4) **Plan sans cadastre** (`ouvrir` avec un `doc` où `cadastre` est vide) : c'est une maison reprise d'un autre dossier (« Repartir d'une maison déjà faite », fichier `modele.js` de la fiche) ; le cadastre de la nouvelle adresse se charge à l'ouverture, le plan masse repart de là, façades et volumes gardés, et le plan est renvoyé à la fiche. (5) ① dit quand le cadastre est chargé mais sans bâtiment sur la parcelle choisie. PC et launcher : écrans inchangés.
   ↳ APPLI iPad QLYGO 1.1 (dossier `ios-app/`) : marche sans réseau. `WKAppBoundDomains` (qlygo.fr) + `limitsNavigationsToAppBoundDomains` : iOS autorise alors le service worker dans l'appli ; un autre site ouvert dans toute la fenêtre part dans Safari. Le workflow vérifie sur un iPad simulé que le service worker démarre avant de publier. À réinstaller avec Sideloadly.
   ↳ v1.1.209 : (1) **Plan DP4 dessiné d'après les parties mesurées** sur la photo (fiche, étape Façades) : façade, pignon, petits pignons, autant qu'il y en a, avec leurs largeurs et leurs hauteurs ; bouton « ＋ Une partie » dans ②. Une allège mesurée pose la menuiserie à sa vraie hauteur. (2) **Prises de vue DP7 / DP8** : le repérage porte `prepa_data.prises = [{k, lab, x, y, vx, vy}]` (x, y en Lambert 93, vx, vy = sens du regard) → `scene.prises` ; repères sur ① et sur la feuille DP2 avant travaux (calque « DP02 - prises de vue »), au bord du cadre avec la distance si c'est trop loin. Rien si `prises` est absent : dossiers du PC inchangés. (3) **Lien 3D pour la mairie** : nouveau message `maison3d {rid}` → QlygoCAD répond `maison3d {rid, modele, sig, erreur}` (`pg3dScene()` sans nom ni libellé de teinte). `engine/vue3d.html` ouvert sous `/maison-3d/<jeton>/` (mode `MAIRIE`, servi par QLYGO sans connexion) lit `donnees.json` au lieu d'écouter la fenêtre principale : avant, après, comparer, vues, cotes ; rien de sélectionnable, pas de Google. **Fichiers du moteur servis par QLYGO pour cette page : `vue3d.html`, `rendu3d.js`, `touch.js`, `teintes-ui.js`, `vendor/three.module.min.js` ; si `vue3d.html` en charge un nouveau, l'ajouter à `_L3D_MOTEUR` dans `backend/app.py` de QLYGO.** PC et launcher : écrans inchangés.
   ↳ v1.1.210 : **maisons compliquées, de la photo au plan.** (1) **Petit pignon dans la continuité du mur** ou **chien assis posé sur le toit** : la zone de la fiche porte `toit` (1 = posé sur le toit, 0 = dans le mur) ; dans le mur, la gouttière et les tuiles s'arrêtent de chaque côté, au plan DP4 et en 3D. La forme n'est plus perdue quand on touche à autre chose dans ② (elle ne s'arrête qu'avec « Maison simple »). (2) **Angle du toit** : `zones[i].ang` (degrés) = pente validée dans la fiche ; `PUI.zonesForme` en tire la pointe si elle n'est pas mesurée. (3) Deux nouvelles formes de lucarne : `rampe` (mur plus haut sous un toit presque plat) et `bas` (tuiles et gouttière qui descendent plus bas à un endroit). (4) `pgForme` lit aussi le pignon en coupe : faîtage décalé, pente plus longue d'un côté, appentis devant ou derrière (`annexes[].prol` = le toit de la maison continue dessus), toit à quatre pans si aucun pignon n'est mesuré. (5) **Cotes partie par partie** sous la façade avant travaux (`pgCoteParts`), seulement quand la photo a donné plusieurs parties mesurées. (6) Un chien assis lu sur la photo prend la fenêtre mesurée (`o.fen`). Tablette : bouton « Plein écran » du plan de façade réduit à son icône, il cachait la dernière cote. (7) **Feuilles DP4 jointes au dossier** (`hotePieces`) : cadrage refait, les cotes sont rangées SOUS la maison (une rangée par partie, le total en dernier), elles étaient coupées ou remontées sur la façade ; échelle 1/125 ajoutée ; une cote avec `rang` a sa place calculée, le placement automatique n'y touche plus. (8) **PDF** (`engine/pdf.js`, partagé avec le PC) : une hachure percée (toit avec un petit pignon ou un chien assis, mur avec des fenêtres) ne s'imprimait que DANS ses trous ; elle s'imprime maintenant comme à l'écran. (9) Pente longue d'un côté : le trait d'ITE vu de bout s'arrête sous ce pan, il montait jusqu'à la gouttière de l'autre côté. PC et launcher : écrans inchangés, sauf les deux formes ajoutées à la liste « Forme » d'un chien assis.
   ↳ v1.1.211 : **une seule maison, la même partout.** (1) **Place de la maison** : le contour validé en ① est la référence (`vol.mes`, `vol.cale`, `pgContour` / `pgCadre` / `pgCale` / `pgTenir`). Une maison lue en plusieurs parties, ou un garage ajouté, ne décale plus la maison dans la parcelle en 3D ; un dossier déjà décalé se remet en place à l'ouverture. (2) **Cotes communes** : longueur et profondeur retapées en ② reviennent sur le trait du plan masse (① reste validé), une cote changée en ① suit en ②, sur les façades et en 3D ; un écart qui reste est signalé dans la validation, avec un bouton pour reprendre la cote du plan masse. `etat.larg` = la maison du plan masse, `etat.largA` (nouveau, facultatif) = avec les volumes ajoutés à la main. (3) `annexes[].ajout` (nouveau) = volume ajouté à la main, hors du contour du plan masse. Sur tablette il n'est jamais isolé tant que « isolé (ITE) » n'est pas coché. (4) **Aligner au centimètre** : volumes et objets tombent pile sur les angles de la maison, les bords des menuiseries et les seuils (`annPose`, `annAimant`, `pgViewShot().lv / .lh`) ; `moveMenu` prend un 5e argument `{x, y, libre}`. Balcon / palier : « ⬍ Seuil de … », « ⬌ Largeur de … » (`objOp` `cale`). Clavier : Alt + flèche = 1 cm. Tablette : prise ✥ et ← → ↑ ↓ 1 cm. (5) **Façades** : ce qui est derrière un volume plus proche (auvent, balcon, fenêtre haute) n'est plus dessiné là où ce volume passe devant. (6) Tablette, ② : les garages, extensions, vérandas… s'ajoutent à un seul endroit (« Annexes ») ; l'ancien onglet « Extensions » devient « Voisin ». PC : mêmes écrans, les deux boutons « ＋ Extension collée » y restent.
   ↳ v1.1.212 : **maison en L avec garage découpé (✂) : la maison à sa vraie place.** (1) Les coupes ✂ sont posées avant de choisir la maison : c'est le plus grand volume qui reste (`pmPick(…, pm)`, `pmRecolle`, `pmOrigine`). Avant, une maison de 8,73 × 7,50 m avec un garage derrière devenait une bande de 4,26 m + un morceau, et se retrouvait décalée d'autant dans la parcelle en 3D. `pm.dec` = 1 sur les plans masse validés pour la première fois en 1.1.212 (sans coupe aussi, la maison = le plus grand volume) ; les plans plus anciens sans coupe gardent leur découpage. (2) Cotes tapées au ① tenues au centimètre même si le contour n'est pas d'équerre (`pmCotesTenues`). (3) Fiche : à l'ouverture, une maison qui sort de son contour ou coupée en trop est refaite toute seule (`pmFaux`), sauf plans figés. (4) Zone ✂ : ses réglages de ② restent quand le plan masse change (`annexes[].zd`), sa hauteur vient de la photo qui la montre, sa finition est toujours celle du ①. Une aile (garage, abri, appentis, carport, véranda) n'est plus dessinée à la hauteur de la maison. (5) Longueur / Profondeur de ② : seul le trait qui a cette longueur change au ①. (6) Tablette : numéro de version en bas du menu ⋯. Aucun message changé, rien à faire côté site.
   ↳ v1.1.213 : **④ Objets plus simple au doigt, renfoncement, volets solaires visibles.** (1) **Posé devant une menuiserie** : `objets[].mp = {i, ref, dg, dd, dh}` (n° et repère de la menuiserie, débords gauche / droite / haut en m) ; `scene.plansGen.baies[vue]` donne les baies en mètres, l'objet suit la menuiserie à chaque génération. (2) **Déplacer / Étirer** (tablette seulement) : un bouton pour tous les objets, une flèche par bord ; au PC rien ne change. (3) `objets[].sens` (`v` / `h`) et `lb` (épaisseur, m) pour chaîne d'angle et colombages. (4) Nouvel objet **`renf`** (renfoncement : `u, L, A, z0, h, ite`), plan DP4, surfaces, vue de dessus, 3D et rail d'isolant. (5) **Volets roulants solaires** : la fiche envoie déjà `t_vrs`, `vrs_coloris` et `menuiseries[].vrs` ; QlygoCAD les lit (`menus[].volA = 'solaire'`, `vrsF`, `maison.vrsCol`) et les dessine descendus à 30 %, sur le plan et en 3D, au coloris choisi. Au PC, un volet après travaux « Roulant solaire » se dessine donc lui aussi descendu à 30 % (avant : comme un roulant). (6) Marque de l'image 3D du dossier (`sig3d`) : elle compte aussi les objets et ignore les champs de travail `_…` ; les images déjà rangées sont refaites une fois, toutes seules, à l'ouverture de la 3D. Aucun changement côté site, page « lien mairie » comprise (elle lit les mêmes fichiers 3D).
   ↳ v1.1.214 : **escalier repris de la fiche (mode avancé).** Le repérage peut contenir `facades[f].escaliers = [{ m: 'M3' (la porte), h (cm, du sol au bas de la porte), l (cm), cote: 'g' | 'd' | '' }]` : seulement ce que l'utilisateur a confirmé ET mesuré. `scene.plansGen.escW` = la même chose en mètres ; `pgEscHs` pose le rez-de-chaussée à cette hauteur (`maison.Hs`, `escHs` = la valeur posée ici ; jamais si le soubassement a été réglé à la main, ni au-dessus de 1,50 m ; `escF` = façades où un autre escalier est plus haut ou plus bas) ; `pgEscObj` crée l'objet `escalier` accroché à la porte (`objets[].esc` = `vue|repère`, `escS` = mesures déjà posées, pour ne pas refaire un escalier bougé ou supprimé en ④). Hauteurs mesurées du sol gardées. Allèges lues sur la photo ramenées au niveau 0, aussi pour une menuiserie ajoutée après coup. Rien ne change sans `escaliers` dans la fiche.
   ↳ v1.1.215 : **tablette, une seule chose à faire par écran (mode avancé de la fiche).** (1) **Plan masse guidé**, seulement dans la fiche (`html.qt-hote`) : une question à la fois sur un grand plan (`GD`, `gdListe`, `gdSvg` dans `plans-ui.js`) ; le formulaire complet reste derrière « Tous les réglages » (`QCAD_PLANS_UI.guide(false)` pour les essais). `pm.q` = questions déjà répondues, gardé dans le plan. (2) **Deux messages nouveaux, fiche → QlygoCAD** : `affichage {soleil, gauche}` (à envoyer avant `ouvrir`, puis à chaque changement ; classes `qt-soleil` / `qt-gauche` ici, `soleil` / `gauche` dans la 3D) et `client {on}` (la 3D cache ses boutons, en Comparer, puis remet la vue d'avant). **QlygoCAD → fiche** : `client` (« Montrer au client » touché dans la 3D). Tous facultatifs : une fiche plus ancienne marche comme avant. (3) Même code couleur partout dans la fiche : gris = à faire, orange = à toucher maintenant, vert = fait, rouge = à corriger. Le bouton principal est toujours au même endroit, formulaire à droite (à gauche pour un gaucher). (4) Balcon, palier et escalier posés devant une fenêtre de l'étage : au plancher de cet étage, plus à celui du dessous. Au PC, dans le launcher et dans QlygoCAD en ligne hors de la fiche : rien ne change, sauf (4).
   ↳ v1.1.216 : plan masse guidé, récapitulatif : le bouton du bas est toujours orange (il était vert), et quand deux longueurs ne collent pas il propose « Revoir T2 » (`gdRevoir` : le mur le plus loin du cadastre), avec « Valider quand même » à côté. **Longueurs du plan masse (PC et tablette)** : un trait non mesuré garde la longueur du CADASTRE, jamais celle laissée par une cote fausse corrigée ensuite (avant : jusqu'à plusieurs mètres d'écart) ; effacer une cote ramène le trait au cadastre, et l'échelle du plan passe à une autre cote tapée, ou revient à 1 (`pmSolve`, `pmClearCote`, `pmScale` dans `plans-ui.js`). Toutes les cotes tapées : même résultat qu'avant. Un plan déjà enregistré ne bouge pas tant qu'on n'y retouche pas une longueur.
   ↳ v1.1.217 : **retours du test sur iPad (30/12), mode avancé de la fiche.** Au PC, les 27 maisons types donnent les mêmes plans et la même 3D qu'avant. (1) **Les cotes corrigées dans le plan reviennent sur les photos.** Quatre messages nouveaux, QlygoCAD → fiche : `hauteur {fac, avant, v}` (m, depuis le sol ; `fac` vide = toutes les façades), `menuiserie {fac, ref, type?, largeur?, hauteur?}` (cm), `pac {fac, n, l, h, p}` (cm), `photo {fac, quoi:'pac'}` (la fiche doit ouvrir la photo de cette façade). Rien n'est envoyé si les plans sont figés. (2) **Une gouttière par côté** : `maison.he2` = égout du 2e côté (arrière, ou pignon droit si le faîtage va vers l'arrière) quand le TOIT y descend plus bas ; `maison.egM` = 'sol' | 'toit' (pourquoi les deux côtés diffèrent). Absents = une seule hauteur, comme avant. Plans DP4, coupe DP3 et 3D suivent. (3) **Épaisseur d'isolant** : dans la fiche seulement, `maison.iteIso` = l'isolant choisi, et l'épaisseur posée = isolant + 1,5 cm (colle et enduit) ; saisie en cm, virgule acceptée. Au PC : inchangé. (4) **Pompe à chaleur** : le repérage porte `facades[f].pac_dims = [{l, h, p}]` (cm) ; dessinée à sa taille sur le DP2 après travaux, le DP4 et la 3D. (5) **Volets de la photo** : `menuiseries[].volets` (`gardes` / `retires`) et `volets_cotes` (`gd`, `g`, `d` : de quel côté on les voit) → `menus[].vbF`, `vbC`. (6) **Teinte secondaire** : `prepa_data.resolu.teinte2_hex` (sinon `ite_teinte2`, lu dans le nuancier) → `maison.teinte2` ; `vues[v].tnt = {m, sb}` (1 | 2) par façade, `menus[].enc.c`, `objets[].tnt`. La Vue 3D envoie `tnt` quand on touche un mur. (7) **Tour d'une menuiserie** : `menus[].enc = {t, l, b, av, ap, c, tA}` (matière, largeur en m, quatre côtés ou non, visible aujourd'hui, refait après, teinte). (8) **Chien assis trapèze** : `objets[].forme = 'trapeze'`, `Lh` (largeur en haut), et pour toutes les formes `nf`, `fl`, `fh`, `fc`, `fv` (menuiseries : nombre, taille, collées ou espacées, volets). (9) **Cotes de la maison sur le DP2** : `pm.cot = 1`, posé seulement par un plan validé dans la fiche ; calque « DP02 - cotes maison ». (10) **Lien 3D mairie** : le modèle peut porter `maison.cotes` = liste des cotes que la mairie peut voir (`dim`, `egout`, `faitage`, `debord`, `lim`, `enlim`, `ngf`, `faces`) ; absent = toutes, menu masqué comme avant. (11) **Au doigt** : un objet reste sur sa ligne, un geste franc vers le haut ou le bas la quitte (`forceur` dans `plans-ui.js`) ; escalier et balcon reliés (`lierEsc`) ; changer le type d'une menuiserie garde ses dimensions.
   ↳ v1.1.218 : **existant / ajouté, contours de menuiserie, 3D fidèle, retours du test (30/12).** (1) **④ Objets = ce qui existe déjà (plan avant), ⑤ Finitions = ce que les travaux ajoutent (plan après)**, tablette. Données : `menus[].enc` = contour existant, `menus[].encP` = contour neuf `{t:'enduit'|'pierre'|'brique', l (m), s (côtés, lettres parmi g d h b), c (teinte 1|2)}` ; un ancien `enc` sans `s` marche comme avant. `objets[].neuf` = modénature ajoutée par les travaux. (2) **Remplacée ou gardée** : `menus[].mod` (1 | 0, absent = remplacée) ; gardée = couleur d'avant sur le plan après et en 3D. Message `menuiserie` (QlygoCAD → fiche) : champ facultatif `modifiee` (vrai / faux) ; dans l'autre sens, `menuiseries[].modifiee` du repérage est lu quand `t_menuiseries` est coché. (3) **3D** : contours, chaînes d'angle, zones en pierre et en brique posés bloc par bloc, avant et après travaux. (4) **Aller-retour plan ↔ 3D** : message nouveau QlygoCAD → fiche `aller {etape:'3d'|'facades'}` (la fiche change d'étape) ; envoyé seulement si la fiche a mis `aller: 1` dans `affichage` (sinon les boutons « Voir en 3D » et « Revenir au plan » n'existent pas). Le plan rouvre à la même étape, au même onglet, à la même hauteur ; la 3D sous le même angle (`qui` / `ou` sur le canal interne). (5) **Deuxième écran, PC seulement** : `engine/vue3d.html?hote=1&ecran=2`, fenêtre à part sur le même canal ; elle reste ouverte quand le plan se ferme et suit le suivant. (6) **Perspective des plans DP4, PC compris** : la bande de tuiles d'un pignon passe devant un chien assis, sa gouttière, une cheminée posés plus loin ; un objet caché ne laisse plus sa trame par-dessus celui de devant ; la pompe à chaleur d'une façade se voit de profil depuis les pignons (après travaux) ; une véranda sans isolant cache la tranche d'ITE de la façade où elle est collée ; les pierres d'angle existantes suivent la face de l'isolant après travaux. 3D du PC identique sur les 27 maisons types. Une fiche plus ancienne marche comme avant.
