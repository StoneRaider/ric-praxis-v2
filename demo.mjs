import {createPool,migrate,transaction} from './db.mjs';
import {change} from './actions.mjs';

export async function examples(pool){
  return transaction(pool,async c=>{
    await c.query('LOCK TABLE initiatives IN SHARE ROW EXCLUSIVE MODE');
    if((await c.query('SELECT 1 FROM initiatives LIMIT 1')).rowCount) return;
    const people=[];
    for(const name of ['Camille','Inès','Noé','Marc','Lou']){
      const {rows:[user]}=await c.query("INSERT INTO users(name,issuer,subject) VALUES($1,'example',$1) RETURNING id,role",[name]);
      people.push(user);
    }
    const moderator={id:crypto.randomUUID(),role:'mod'};
    // Toutes les écritures restent dans la transaction de préparation.

    async function add(title,description,topic,phase,ideas=[]){
      const founder=people[0];
      const id=await change(pool,founder,{actor:founder.id,type:'create',title,description,topic},c);
      const act=(user,type,expectedPhase,fields)=>change(pool,user,{id,actor:user.id,type,expectedPhase,...fields},c);
      await act(moderator,'approve','pending');
      for(const user of people.slice(0,phase==='support'?2:3)) await act(user,'support','support');
      for(const [i,text] of ideas.entries()) await act(people[i],'argue','debate',{side:i%2?'contre':'pour',text});
      if(['vote','closed'].includes(phase)) await act(moderator,'open','debate');
      if(phase==='closed'){
        for(const [i,choice] of ['oui','non','oui','oui','blanc'].entries()) await act(people[i],'vote','vote',{choice});
        await act(moderator,'close','vote');
      }
    }
    await add('Publier les dépenses de la commune en données ouvertes','Diffuser un tableau des dépenses chaque trimestre, sans données personnelles.','Économie','closed');
    await add('Organiser une permanence médicale le samedi matin','Expérimenter cette ouverture pendant six mois au centre de santé municipal.','Santé','support');
    await add('Ouvrir les cours d’école le week-end','Rendre les cours végétalisées accessibles aux familles en journée avec une présence municipale.','Environnement','vote',[
      'Les familles sans jardin auraient accès à un espace frais près de chez elles.',
      'La surveillance le dimanche mobiliserait du personnel supplémentaire.']);
    await add('Réserver 5 % du budget d’investissement aux projets citoyens','Chaque année, les habitants proposeraient des projets de quartier et choisiraient ceux à financer.','Démocratie','debate',[
      'Les habitants repèrent les besoins du quartier, comme un passage piéton mal éclairé ou une place sans banc.',
      'Les quartiers les mieux organisés risquent de capter une part disproportionnée des crédits.',
      'Connaître l’enveloppe disponible aide à discuter du coût de chaque proposition.',
      'Une part fixe du budget réduit la marge disponible pour les travaux urgents.']);
  });
}
if(import.meta.main){
  const pool=createPool();
  try{await migrate(pool);await examples(pool)}
  finally{await pool.end()}
}
