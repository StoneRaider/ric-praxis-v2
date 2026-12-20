# Raccordement à une plateforme existante

## Périmètre du prototype

La connexion locale est opérationnelle. Le serveur stocke un dérivé du mot de passe avec sel individuel, limite les tentatives et peut révoquer une session. Les clés de session sont aléatoires et seul leur condensat est conservé dans PostgreSQL. La simulation Praxis est explicitement activée en mode démo. Le profil de simulation est unique, commun à tous les testeurs et sans pouvoir de modération.

Le système de comptes et la pile technique de Praxis restent à confirmer par leur équipe. Aucune clé, aucune liste d’adhérents et aucun mot de passe Praxis ne doivent être transmis pour tester ce dépôt.

## Étapes à convenir avec Praxis

1. Définir les droits des visiteurs, inscrits, abonnés et modérateurs ainsi que les règles de suspension. Distinguer une adresse unique, un compte unique et une personne physique unique.
2. Remplacer la branche mock dans auth.mjs par un fournisseur validé par Praxis. Si OpenID Connect est disponible, utiliser une bibliothèque maintenue, une redirection enregistrée et des contrôles complets des réponses. Après validation côté serveur, associer la paire stable fournisseur et sujet aux colonnes issuer et subject. La contrainte unique garantit qu’une même paire ne crée pas deux comptes. Ne jamais accepter ces identifiants directement du navigateur ni lier automatiquement deux profils sur la seule adresse déclarée.
3. Décider comment migrer les droits et éviter les doubles comptes entre inscription locale et fédérée. En accès réservé aux membres, supprimer l’inscription libre et les comptes de démonstration. Tester la révocation des droits sur un environnement dédié.
4. Remplacer le décompte expérimental par un mécanisme de scrutin revu par des spécialistes. La séparation SQL ne protège pas contre la corrélation par les journaux, les sauvegardes ou les transactions. Préciser le quorum, les délais, la recevabilité, les modalités de contestation et la vérifiabilité.
5. Prévoir une instance de préproduction avec données fictives. Refaire les essais à partir de machines distinctes, inclure le fournisseur d’identité et une montée en charge progressive. Mesurer aussi la consultation de nombreuses propositions différentes, le classement de débats très fournis et les pointes de connexion.

## Travaux avant toute exposition réseau

Le conteneur local utilise un compte PostgreSQL privilégié. Créer des rôles de base distincts avec droits minimaux, des migrations versionnées et un stockage de secrets géré. Prévoir TLS, cookies sécurisés, vérification des adresses, récupération de compte, authentification renforcée de la modération, journalisation expurgée et politique de conservation. Définir les responsabilités sur les données et le contenu avant collecte.

Prévoir des serveurs applicatifs redondants, un budget de connexions partagé, des limites de débit distribuées, une supervision, une politique d’expiration des sessions et des sauvegardes restaurées en exercice. La base unique actuelle, les limites locales par processus, les recomptages de statistiques et la recherche textuelle ne constituent pas une architecture de production haute disponibilité. Les mesures de ce dépôt sont locales.
