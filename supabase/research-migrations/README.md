# Market Research Module 2

Appliquer [20261228020000_market_lab_module2.sql](20261228020000_market_lab_module2.sql) dans le SQL Editor du projet **Supabase Research**. Ce dossier se trouve hors du flux de migrations Storefront. Les tables du module sont réservées au rôle serveur `service_role`. L’API réutilise la session Admin existante pour contrôler l’accès.

## Variables et planification

| Variable | Utilisation |
| --- | --- |
| `NEXT_PUBLIC_RESEARCH_SUPABASE_URL`, `RESEARCH_SUPABASE_SERVICE_ROLE_KEY` | Connexion au projet Research distinct, nécessaire à tous les relevés et runs. |
| `SERPAPI_KEYS` | Clés séparées par des virgules pour Google Search dans Chine, Spy, Temu et Sourcing, et Google Trends dans Spy. Les résultats de recherche sont des références publiques. |
| `GEMINI_API_KEY`, `RESEARCH_GEMINI_API_KEY`, `RESEARCH_GEMINI_MODEL`, `GEMINI_MODEL` | Clé et modèle Gemini. Les variables `RESEARCH_*` sont prioritaires. Les fiches générées contiennent un score, une hypothèse de persona, un test et les preuves manquantes en FR, AR et darija. |
| `CRON_SECRET` | Autorise l’appel planifié avec `Authorization: Bearer <secret>`. Utiliser un secret aléatoire de 24 caractères minimum. |
| `MARKET_LAB_SCHEDULE` | Objet JSON facultatif contenant une requête quotidienne par onglet. Chaque valeur accepte `query`, `markets` (1 à 3 pays) et `niche` facultatif. |
| `MARKET_LAB_AUTO_SCORE` | Liste facultative de sections séparées par des virgules. À chaque appel planifié, Gemini peut analyser un relevé en attente, à raison d’un au maximum par période de 23 heures. |
| `MARKET_LAB_CONNECTOR_ORIGINS` | Origines HTTPS exactes approuvées pour les connecteurs HTTP, séparées par des virgules. |
| `MARKET_LAB_<ID>_URL`, `MARKET_LAB_<ID>_TOKEN` | Adresse du connecteur et jeton Bearer éventuel, lus côté serveur. |
| `MARKET_LAB_INSTAGRAM_WEBHOOK_TOKEN` | Secret facultatif pour les collecteurs n8n ou workers. Utiliser au moins 24 caractères aléatoires. |

Exemple de `MARKET_LAB_SCHEDULE` :

```json
{
  "spy": { "query": "activités éducatives sans écran", "markets": ["MA", "FR"] },
  "persona": { "query": "@compte_concurrent #activitesenfants", "markets": ["MA"] }
}
```

Vercel appelle `GET /api/market-lab/cron` à 03 h 30 UTC. Pour Cloudflare ou un autre hébergement, le workflow GitHub `market-lab-scan.yml` appelle la même route à la même heure. Définir la variable de dépôt `MARKET_LAB_CRON_URL` avec l’URL HTTPS complète et le secret GitHub `CRON_SECRET` avec la valeur configurée sur le serveur. Un planificateur externe peut aussi appeler cette route. Supabase déduplique les runs planifiés par onglet et jour UTC.

## Connecteurs HTTP

| Onglet | Identifiants |
| --- | --- |
| China & Early Signals | `DOUYIN`, `XIAOHONGSHU`, `KALODATA` |
| Multi-Market Spy | `ADS_LIBRARY` |
| Temu & Fast Commerce | `TEMU` |
| Traffic & Overlap | `SIMILARWEB`, `WEBSIMILAR` |
| Zero-Storage Verifier | `COD` |
| Persona IG | `INSTAGRAM` |
| Alibaba Sourcing | `ALIBABA` |

Configurer chaque URL par environnement ou dans `public.market_lab_connectors` sur Research avec `id`, `endpoint` et `enabled`. L’URL d’environnement est prioritaire. Une ligne `enabled = false` désactive le connecteur. Configurer son jeton côté serveur. Les intégrations HTTP attendent un endpoint fournisseur compatible ou un relais qui normalise la réponse. Elles suivent les droits d’accès associés à chaque fournisseur.

Le serveur envoie un `POST` JSON `{ "version": 1, "section": "traffic", "query": "example.com", "markets": ["MA"], "niche": "TefLook" }`. Le connecteur répond avec `{ "records": [...] }` et au plus 100 relevés. Chaque relevé contient `source`, `signals` et, si disponibles, `confidence` (0–100), `fetchedAt` (horodatage) et `rawRef` (URL ou identifiant). Le modèle CSV de l’onglet donne les clés de `signals`. Le connecteur Instagram répond avec un payload Instagram ou `{ "batches": [...] }` (jusqu’à 5 comptes).

Un résultat Google Search ne fournit que le titre, le lien et l’extrait disponible. Les indices Google Trends sont relatifs, de 0 à 100. Le fournisseur doit renseigner les mesures de trafic, les prix, les MOQ et les justificatifs COD lorsqu’il dispose de ces données. Le cache Research dure 30 minutes pour les collectes réussies et complètes. Chaque connecteur a un délai minimal de 30 secondes entre requêtes réseau. Un relevé identique est ignoré et une évolution des données peut créer une nouvelle observation.

## Instagram · Extension, n8n ou worker

Envoyer une capture par compte avec `POST /api/market-lab/instagram`, `Content-Type: application/json` et `Authorization: Bearer <token>`. Les extensions Chrome peuvent appeler l’endpoint depuis leur service worker avec l’origine du site en permission d’hôte. L’admin génère le jeton d’extension depuis Persona IG. Le serveur stocke son empreinte. Un nouveau jeton remplace le précédent pour le même admin et expire après 24 heures. Pour les jobs côté serveur, utiliser le secret webhook. Un appel par jeton est accepté toutes les trois secondes.

Le bouton « Copier le payload » fournit un point de départ. Adapter les dates à la collecte, ajouter au plus 100 publications publiques et conserver `observedAt` lors d’une relance du même envoi. `completeWindow` doit être vrai uniquement si toutes les publications de la période ont été observées. La cadence est calculée pour une période complète d’au moins sept jours. Renseigner les compteurs indisponibles en les omettant. Le schéma exact est défini dans [instagram.ts](../../src/lib/market-lab/instagram.ts).

```json
{
  "version": 1,
  "account": "compte_public",
  "observedAt": "2026-12-28T09:00:00Z",
  "windowStart": "2026-12-21T09:00:00Z",
  "completeWindow": false,
  "posts": [
    {
      "url": "https://www.instagram.com/reel/IDENTIFIANT/",
      "publishedAt": "2026-12-24T12:00:00Z",
      "format": "reel",
      "hashtags": ["#activitesenfants"],
      "hook": "Texte observé"
    }
  ]
}
```

Les imports JSON/CSV acceptent les anciens exports du module, par fichiers de 2 Mo et 2 000 relevés maximum. Les exports incluent les observations et leurs références. Les fiches Gemini restent associées aux relevés dans Research et sont incluses dans les transferts vers les modules destinataires.
