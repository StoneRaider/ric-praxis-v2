# Héberger la V2 chez Praxis

**Pour un essai privé avec des données fictives.** La V2 fonctionne sur un serveur de test avec accès SSH. Le navigateur y accède par un tunnel. Gardez les ports de l’application et de PostgreSQL fermés sur Internet. La dernière section précise les travaux nécessaires avant une ouverture aux adhérents.

## 1. Sur le serveur de test

Prévoir Git, Node.js 26 avec npm, Docker démarré en mode Linux et un compte autorisé à l’utiliser. Dans une session SSH, choisir un dossier durable et exécuter chaque commande dans l’ordre.

```sh
git clone https://github.com/StoneRaider/ric-praxis-v2.git
cd ric-praxis-v2
npm ci --ignore-scripts
npm run db
npm test
npm run demo
```

Vérifier que les tests passent. La dernière commande crée quatre exemples si la base est vide et affiche une adresse comme `http://127.0.0.1:45678`. Garder cette session ouverte. Pour essayer sans la connexion Praxis simulée, utiliser `npm start` à la place de `npm run demo`.

## 2. Sur le poste du testeur

Ouvrir un deuxième terminal. Remplacer `compte@serveur` par votre destination SSH et **les deux occurrences de 45678** par le port affiché sur le serveur.

```sh
ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:45678:127.0.0.1:45678 compte@serveur
```

Garder le tunnel ouvert et copier l’adresse exacte affichée à l’étape 1 dans un profil de navigateur dédié. Conserver `127.0.0.1` et le même port aux deux extrémités, car la V2 vérifie l’hôte et l’origine. Si le port est occupé sur le poste, relancer le serveur applicatif pour obtenir un nouveau port, puis recréer le tunnel. [Référence OpenSSH](https://man.openbsd.org/ssh.1#L)

Vérifier que les quatre exemples apparaissent sur une base neuve. Créer un compte fictif et soutenir la permanence médicale pour ouvrir le débat. Pour tester la modération, créer un deuxième compte fictif puis, dans un autre terminal **sur le serveur**, depuis le dossier du projet, exécuter `node server.mjs promote moderation@example.test` en utilisant l’adresse de ce deuxième compte. Actualiser sa page. [Parcours complet](README.md#essayer-un-cycle-complet)

## 3. Arrêt et reprise

Se déconnecter, puis arrêter le tunnel et l’application avec Ctrl+C dans leurs terminaux respectifs. Sur le serveur, `node infra.mjs stop` arrête PostgreSQL. Conserver le conteneur, le dossier du projet au même emplacement et sa configuration privée `.local/`. Ne jamais publier cette configuration. Pour reprendre, relancer `npm run db`, puis `npm run demo` et refaire le tunnel avec le nouveau port. La conservation du conteneur ne remplace pas une sauvegarde.

## Avant toute ouverture aux adhérents

La version actuelle écoute uniquement en local sur un port variable. Un nom de domaine et un proxy seuls ne suffisent pas. L’équipe technique devra notamment préparer les adaptations suivantes en préproduction.

- **Accès web** · Dans `server.mjs`, prévoir un port interne stable et valider l’origine HTTPS publique exacte derrière un proxy de confiance. Dans `auth.mjs`, activer les cookies sécurisés et remplacer la simulation par les comptes Praxis.
- **Exploitation** · Adapter `db.mjs` pour un compte PostgreSQL à droits limités, gérer les secrets, superviser le service et tester la restauration des sauvegardes.
- **Scrutin** · Faire vérifier l’unicité des participants et le secret du vote. Refaire les essais de charge sur l’infrastructure cible avant tout usage réel.

Voir le [guide de raccordement](INTEGRATION.md) et les [mesures de charge](CHARGE.md).
