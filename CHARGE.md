# Banc de charge · 20 décembre 2026

**Un million de profils externes synthétiques stockés. 100 000 votes HTTP validés. Un million de bulletins recomptés, dont 900 000 préparés par SQL.** Au maximum 96 clients de vote et 8 clients de lecture en parallèle. Aucune mesure avec un million d’utilisateurs connectés simultanément.

## Dernière exécution locale

Windows, 24 processeurs logiques, environ 63 Gio de RAM, PostgreSQL 17.12 sous Docker, Node 26.13.0. Un serveur, un pool de 24 connexions et le générateur de charge sur la même machine. Latence de bout en bout mesurée par le client local jusqu’à la lecture de la réponse JSON. Voir [charge.json](charge.json).

| Opérations HTTP | Nombre | Clients | Durée (s) | Succès/s | p50 (ms) | p95 (ms) | p99 (ms) | Erreurs |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Inscriptions par mot de passe | 32 | 4 | 1,91 | 16,8 | 240 | 258 | 264 | 0 |
| Connexions par mot de passe | 32 | 4 | 1,88 | 17 | 232 | 251 | 252 | 0 |
| Consultation authentifiée | 2 000 | 32 | 0,86 | 2 313,8 | 12 | 21 | 81 | 0 |
| Votes | 5 000 | 8 | 4,48 | 1 115,3 | 7 | 9 | 12 | 0 |
| Votes | 20 000 | 32 | 7,92 | 2 523,9 | 12 | 17 | 19 | 0 |
| Votes avec lectures concurrentes | 75 000 | 96 | 35,94 | 2 087 | 45 | 56 | 63 | 0 |
| Lectures pendant ce dernier palier | 10 000 | 8 | 37,25 | 268,5 | 37 | 48 | 52 | 0 |

Au dernier palier, 95 % des votes ont reçu une réponse en 56 ms ou moins. Les deux dernières séries démarrent ensemble. Les clients enchaînent les requêtes sans pause. Un nouvel appel part après chaque réponse. Le ralentissement éventuel de la cible réduit donc le débit proposé.

## Préparation et décompte

Le million de profils a été créé directement en SQL en 6,42 s. Les 32 inscriptions supplémentaires ont servi à mesurer séparément le coût des mots de passe. Le limiteur d’authentification était désactivé pour ce petit échantillon local. Il a été réactivé avant l’ouverture du scrutin et pendant toute la charge de vote. Les 100 000 sessions distinctes du banc ont été précréées.

Une consultation unique a reçu 900 000 inscriptions au registre de participation et autant de bulletins par injection de données en 40,51 s. Les 100 000 comptes restants ont voté par la vraie route HTTP. Le décompte final donne 600 000 oui, 200 000 non, 200 000 blancs, soit 75 % des exprimés. La clôture a pris 137 ms. Le test vérifie les totaux de l’urne, du registre et des compteurs. Les tables et index occupaient environ 497 Mio hors journaux, volume Docker et sauvegardes.

## Reproduire

Après les étapes du README, exécuter `npm run load` sur une machine de test disponible. Le script génère un schéma temporaire au nom aléatoire sur la base de démo locale et le retire en fin d’essai. Il remplace charge.json si tous les contrôles aboutissent. Prévoir plusieurs gigaoctets libres. Aucun paramètre de cible distante.

Les résultats portent sur des pointes courtes et une question. Les performances de connexion sont mesurées sur 32 comptes seulement. Il reste à éprouver le réseau réel, les caches froids, les arrivées massives, l’intégration Praxis, la tenue sur plusieurs heures et les pannes. Aucun engagement de disponibilité ou de capacité nationale.
