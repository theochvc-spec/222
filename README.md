# PoolProspect — Agent de prospection piscine
## Application web complète — 100% APIs gratuites françaises

---

## APIs utilisées (0 € / mois)
| API | Usage | Coût |
|-----|-------|------|
| **Base Adresse Nationale (BAN)** | Géocodage d'adresses françaises | Gratuit |
| **Overpass API (OpenStreetMap)** | Détection bâtiments résidentiels | Gratuit |
| **IGN data.geopf.fr** | Altimétrie, topographie | Gratuit |
| **Leaflet.js** | Carte interactive | Gratuit |

---

## Installation locale (test sur votre PC)

### Prérequis
- Node.js 18+ installé : https://nodejs.org

### Étapes
```bash
# 1. Installer les dépendances
cd backend
npm install

# 2. Lancer le serveur
npm start

# 3. Ouvrir dans le navigateur
# http://localhost:3000
```

---

## Déploiement en production (gratuit)

### Option A — Railway (recommandé, le plus simple)
1. Créez un compte sur https://railway.app
2. Cliquez "New Project" → "Deploy from GitHub"
3. Importez ce dossier
4. Railway détecte automatiquement Node.js et déploie
5. Votre URL : `https://votre-projet.railway.app`
   - Plan gratuit : 500h/mois (suffisant pour démo)
   - Plan Hobby (5$/mois) : illimité

### Option B — Render (gratuit)
1. Créez un compte sur https://render.com
2. "New Web Service" → connectez votre repo GitHub
3. Build Command : `cd backend && npm install`
4. Start Command : `node backend/server.js`
5. Plan gratuit disponible (mise en veille après 15min d'inactivité)

### Option C — VPS OVH/Scaleway (le plus stable, ~3€/mois)
```bash
# Sur votre VPS
git clone <votre-repo> /var/www/poolprospect
cd /var/www/poolprospect/backend
npm install --production
# Utilisez PM2 pour garder le serveur actif
npm install -g pm2
pm2 start server.js --name poolprospect
pm2 save
```

---

## Structure du projet
```
piscine-pro/
├── backend/
│   ├── server.js          ← Serveur Express + routes API
│   └── package.json
└── frontend/
    └── public/
        └── index.html     ← Application frontend complète
```

## Routes API
| Route | Description |
|-------|-------------|
| `GET /api/geocode?q=Savenay` | Géolocalise une commune (BAN) |
| `GET /api/houses?lat=&lng=&radius=&minSurface=` | Détecte les maisons (Overpass) |
| `GET /api/ign/elevation?lat=&lng=` | Altitude IGN |
| `POST /api/score` | Calcul du score piscine |
| `POST /api/export` | Génère le rapport texte |

---

## Personnalisation pour vente aux entreprises

### Ajouter votre logo
Dans `index.html`, ligne `.logo-text` : remplacez "PoolProspect" par votre marque.

### Modifier le scoring
Dans `server.js`, la fonction `/api/score` — ajustez les points selon vos critères métier.

### Ajouter un formulaire de contact
Intégrez un formulaire pour que le prospect demande un devis directement depuis le rapport.

### Export PDF professionnel
Ajoutez la librairie `puppeteer` ou `pdfkit` dans le backend pour générer de vrais PDFs.

---

## Tarification suggérée pour vos clients (entreprises de piscine)

| Formule | Prix | Inclus |
|---------|------|--------|
| Accès mensuel | 49 €/mois | Recherches illimitées, export PDF |
| Accès annuel | 399 €/an | Tout inclus + support prioritaire |
| Licence blanche | 999 € | Votre marque, votre domaine |

---

*Développé avec OpenStreetMap, IGN Géoportail, et Base Adresse Nationale*
*Coût infrastructure : 0 € (APIs publiques) + ~3-5 €/mois hébergement*
