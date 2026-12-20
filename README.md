# Initiatives citoyennes · V2

**Prototype non officiel proposé à Praxis.** Un espace pour déposer une mesure, en débattre et tester le décompte d’une consultation locale. Aucune affiliation, aucun accès aux comptes de Praxis. Utiliser uniquement des données fictives et un mot de passe réservé à la démonstration.

**Équipe technique de Praxis** · [Héberger la V2 sur votre serveur et la tester à distance](HEBERGEMENT.md)

![Écran de démonstration](docs/accueil.png)

## Lancer sur son ordinateur

Prérequis testés sous Windows avec Node.js 26, npm, Docker Desktop démarré en mode conteneurs Linux et Chrome. Le téléchargement des dépendances et de PostgreSQL nécessite Internet au premier lancement. Dans un terminal à la racine du dossier extrait, exécuter ces commandes une par une.

```sh
npm ci --ignore-scripts
npm run db
npm run demo
```

Ouvrir l’adresse locale affichée et garder le terminal ouvert. Le port est attribué au lancement. Le dépôt GitHub contient le code, aucune instance publique. La base et le serveur ne doivent pas être exposés à Internet.

- **Visiteur** — explorer les quatre exemples et le résultat d’un scrutin déjà clos.
- **Membre** — choisir Inscription et saisir un pseudo, une adresse fictive comme `essai@example.test` et un mot de passe inédit de 12 à 128 caractères. Essayer de soutenir la permanence médicale, puis ajouter et noter des arguments. Sur une copie neuve, il manque un seul soutien.
- **Connexion Praxis simulée** — dans Connexion, le bouton d’essai donne accès à un même profil fictif partagé. Aucun mot de passe Praxis n’est demandé. Pour désactiver cette simulation, relancer avec `npm start` au lieu de `npm run demo`.
- **Modération** — créer un autre compte fictif, par exemple `moderation@example.test`. Sur le PC qui héberge la démo, ouvrir un second terminal dans ce dossier et exécuter `node server.mjs promote moderation@example.test`. Actualiser la page. La rubrique Modération affiche la file de validation, les statistiques et les commandes de scrutin. La modération ne vote pas.

Les onglets d’un même profil de navigateur partagent la session. Employer un profil de navigateur dédié, puis une fenêtre privée pour essayer un deuxième compte. Le cookie local reste accessible aux autres services de la même adresse sur le chemin /api. Fermer la session après essai.

## Essayer un cycle complet

1. Déposer une nouvelle mesure. Seuls son auteur et la modération la voient.
2. La publier ou motiver le refus. La question est figée une fois publiée.
3. Recueillir trois soutiens différents pour passer automatiquement au débat. L’auteur peut soutenir.
4. Ajouter des arguments pour et contre. Donner ou retirer un point sur chaque argument puis observer le classement.
5. Avec le profil de modération, ouvrir le vote. Le débat est alors figé. Chaque compte membre peut voter une fois.
6. Clore et examiner le bilan. Trois oui, un non et un blanc donnent cinq bulletins et 75 % de oui sur quatre suffrages exprimés. Le consensus exige au moins 75 % sans arrondi et au moins un suffrage exprimé.

Ctrl+C arrête le serveur. Pour arrêter la base sans perdre les essais, exécuter `node infra.mjs stop`. Relancer avec `npm run db`, puis `npm run demo`. Conserver le dossier à la même adresse et ne jamais partager son sous-dossier .local. Les exemples sont ajoutés uniquement si la table des initiatives est vide.

## Vérifier et intégrer

- Base démarrée, `npm test` exécute les tests dans des schémas temporaires isolés. Le [rapport de charge](CHARGE.md) précise comment reproduire les mesures.
- [Architecture et contrats](ARCHITECTURE.md) et [guide de raccordement](INTEGRATION.md).
- Les règles de démonstration, notamment les trois soutiens, le scrutin sans quorum et le calendrier manuel, sont configurées pour un essai. Les résultats décrivent les seuls participants.
- La création d’un compte repose sur une adresse unique déclarée. Aucune vérification d’adresse ou d’identité civile. Les bulletins et les participations sont séparés dans deux tables, avec des possibilités de corrélation par l’opérateur. Ce logiciel n’est pas destiné à un véritable scrutin.
- Code sous licence MIT. Police Poppins sous SIL OFL dans public/OFL.txt. Références visuelles inspirées de la [page des référendums](https://praxismedia.fr/liste-referendums/) et du [projet Praxis](https://praxismedia.fr/le-projet/). Aucun droit sur les marques ou signes de Praxis n’est conféré.
