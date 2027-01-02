<div align="center">

# dsh-mcp-extras

**Plugin client MCP indépendant pour DeepSeek Harness : ajoute les modèles de prompts MCP et les abonnements aux ressources avec rafraîchissement en cache via `stdio` et `streamable-http`.**

[简体中文](README.md) | [English](README-en.md) | [繁體中文](README-zh-TW.md) | [日本語](README-ja.md) | [한국어](README-ko.md) | [हिन्दी](README-hi.md) | [Español](README-es.md) | [Português](README-pt.md) | **Français** | [Deutsch](README-de.md) | [Русский](README-ru.md)

`v0.2.2` · DSH `>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0` · Node `^24.22.3 || >=26.13.1` · [Apache-2.0](LICENSE) · [Détails marché](docs/MARKET-en.md)

</div>

`dsh-mcp-extras` (ID de ligne Cordis `perrylink-mcp-extras`) ouvre des connexions persistantes indépendantes `@modelcontextprotocol/client@2.2.0` pour apporter `prompts/list`, `prompts/get`, `resources/subscribe` et le rafraîchissement de cache sur `notifications/resources/updated`. Sans serveur configuré, aucun outil n'est enregistré.

## Démarrage rapide

1. Installez le plugin dans votre espace DSH :

```bash
dsh plugin --profile <name> add dsh-mcp-extras
```

2. Déclarez au moins un serveur MCP sous `perrylink-mcp-extras` dans `cordis.patch.yml` (voir [docs/configuration.md](docs/configuration.md)) :

```yaml
- id: perrylink-mcp-extras
  config:
    servers:
      local:
        transport: stdio
        command: node
        args: ['/abs/path/to/your-mcp-server.mjs']
```

3. Premier essai recommandé :

> Liste les modèles de prompts MCP du serveur `local` avec `mcp_prompt_list`, ou abonne-toi à un URI de ressource avec `mcp_resource_subscribe`.

## Capacités principales

- **Modèles de prompts MCP** : Listage paginé (`mcp_prompt_list`) et rendu paramétré (`mcp_prompt_get`).
- **Abonnements aux ressources** : `mcp_resource_subscribe` capture l'instantané initial, `notifications/resources/updated` fusionne les rafraîchissements et `mcp_resource_unsubscribe` fige le dernier instantané.
- **Double mode de lecture (`live` / `cache`)** : `mcp_resource_read` gère lecture directe ou lecture depuis le cache d'abonnement.
- **Connexions paresseuses et validation stricte** : Prend en charge `stdio` et `streamable-http`, rejette les champs inconnus et identifiants intégrés dans les URL.

## Commandes, outils et interface

Enregistre 7 outils lorsque `config.servers` est non vide (sans interface Web dédiée) :

| Outil | Paramètres clés | Usage |
| --- | --- | --- |
| `mcp_extras_servers` | — | Liste serveurs configurés, état, capacités et abonnements |
| `mcp_prompt_list` | `server?`, `cursor?` | Liste les modèles de prompts MCP |
| `mcp_prompt_get` | `server?`, `name`, `arguments?` | Récupère et rend un modèle de prompt |
| `mcp_resource_list` | `server?`, `kind?`, `cursor?` | Liste ressources ou modèles d'URI (`kind: "templates"`) |
| `mcp_resource_read` | `server?`, `uri`, `source?` | Lit une ressource (`live` par défaut ou `cache`) |
| `mcp_resource_subscribe` | `server?`, `uri` | S'abonne à une ressource et crée le cache initial |
| `mcp_resource_unsubscribe` | `server?`, `uri` | Se désabonne et fige le dernier instantané |

## Configuration

Les budgets globaux et transports se configurent sous `perrylink-mcp-extras` dans `cordis.patch.yml` ([docs/configuration.md](docs/configuration.md)) :

| Clé | Défaut | Description |
| --- | --- | --- |
| `servers` | `{}` | Carte des serveurs MCP nommés (`stdio` ou `streamable-http`) |
| `connectTimeoutMs` | `15000` | Délai d'établissement de connexion MCP (ms) |
| `requestTimeoutMs` | `30000` | Délai par requête MCP (ms) |
| `closeTimeoutMs` | `5000` | Délai de fermeture de connexion (ms) |
| `maxResultChars` | `30000` | Budget maximal en caractères des réponses d'outils |
| `maxSubscriptions` | `16` | Nombre maximal d'abonnements actifs simultanés |
| `maxListPages` | `16` | Nombre maximal de pages en pagination automatique |
| `maxResponseBytes` | `8388608` | Taille maximale d'une réponse HTTP en octets (8 MiB) |
| `allowInsecureHttp` | `false` | Autoriser HTTP en clair hors boucle locale |
| `promptSection` | `true` | Injecter la section système `## MCP extras servers` |

## Limites de sécurité et compatibilité

- **Connexions indépendantes et filtrage d'environnement** : Ne partage pas les connexions MCP intégrées ; les sous-processus `stdio` nettoient les variables sensibles avant d'appliquer `env`.
- **Gardes HTTP et déconnexions** : Autorise HTTPS et HTTP local par défaut ; une déconnexion marque les abonnements `stale` sans reconnexion automatique.
- **Compatibilité** : DeepSeek Harness `>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0`, Node.js `^24.22.3 || >=26.13.1`, dépendance `@modelcontextprotocol/client@2.2.0` ([docs/family.md](docs/family.md)).

## Développement et licence

```bash
pnpm install
pnpm run check
```

Publié sous licence [Apache-2.0](LICENSE). Voir [docs/MARKET-en.md](docs/MARKET-en.md) et [docs/MARKET-zh.md](docs/MARKET-zh.md).
