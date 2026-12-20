const $ = selector=>document.querySelector(selector);
const main=$('#main'), modal=$('#modal');
const phases={pending:'En modération',support:'En soutien',debate:'En débat',vote:'Au vote',closed:'Résultats',rejected:'Refusée'};
const help=[
  ['Proposer','Un citoyen dépose une mesure. La modération la publie ou motive son refus.'],
  ['Soutenir','Trois soutiens distincts suffisent pour ouvrir le débat dans cette démo.'],
  ['Débattre','Chacun peut publier des arguments pour ou contre et leur attribuer des points.'],
  ['Voter','La modération ouvre le vote. Chaque compte citoyen dispose d’une voix.'],
  ['Mesurer le consensus','À la clôture, il faut au moins 75 % de oui parmi les oui et les non. Les blancs sont comptés à part.']
];
const defaultView=()=>({filter:'all',mine:false,query:'',page:1});
let state, view=defaultView(), argPage=1, revision=0, pendingRead, busy=false, searchTimer, toastTimer;
const isMember=()=>state.role==='member';
const isMod=()=>state.role==='mod';
const current=()=>state?.items.find(p=>p.id===location.hash.slice(1));
const username=id=>state.profiles[id]??'Compte inconnu';
const esc=value=>String(value).replace(/[&<>"']/g,c=>`&#${c.charCodeAt(0)};`);
const icons={
  plus:'M12 5v14M5 12h14',arrow:'M4 12h16m-6-6 6 6-6 6',
  back:'M20 12H4m6-6-6 6 6 6',search:'M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0ZM16 16l6 6',
  support:'M12 21 3 12C-2 5 7 0 12 7c5-7 14-2 9 5Z',
  debate:'M3 4h15v11H9l-5 4v-4H3ZM20 9h2v11l-4-3h-5',
  vote:'M7 10 5 5l10-4 4 9M6 11h13M3 13v8h18v-8M10 6l2 1 2-3',
  closed:'M4 20v-6m7 6V4m7 16V9',pending:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 6v6l4 2',
  rejected:'M6 6l12 12M6 18 18 6',check:'m4 12 5 5L20 6'
};
const icon=name=>`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${esc(icons[name])}"/></svg>`;
const number=(n,word)=>`${Number(n)} ${word}${n>1?'s':''}`;
const badge=p=>`<span class="badge ${esc(p.phase)}">${icon(p.phase)}${esc(phases[p.phase])}</span>`;
const button=(act,label,cls='primary')=>`<button class="${cls}" data-do="${act}">${label}</button>`;
const date=s=>new Date(s).toLocaleString('fr-FR',{dateStyle:'medium',timeStyle:'short'});
const guide=()=>`<ol>${help.map(([label,txt])=>`<li><strong>${label}</strong><p>${txt}</p></li>`).join('')}</ol>`;
function notify(message){
  const el=$('#toast');
  el.textContent=message;
  el.hidden=false;
  clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>el.hidden=true,3700);
}
function displayModal(title,content){
  ++revision;
  modal.innerHTML=`<button class="dismiss" data-do="cancel" aria-label="Fermer">${icon('rejected')}</button>
    <h2 id="modalTitle">${esc(title)}</h2>${content}<p role="alert"></p>`;
  if(!modal.open) modal.showModal();
}
function percent(r){
  const n=Number(r.oui)+Number(r.non);
  if(n && 4*r.oui<3*n && 100*r.oui/n>=74.995) return 'Moins de 75 % de oui';
  return n?`${(100*r.oui/n).toLocaleString('fr-FR',{maximumFractionDigits:2})} % de oui`:'Aucun suffrage exprimé';
}
function card(p){
  const summary={
    support:`${Number(p.supports)} / 3 soutiens`,debate:number(p.argCount,'argument'),
    vote:number(p.votes,'vote'),closed:p.result&&percent(p.result),pending:'En attente de décision',rejected:'Voir le motif'
  };
  const labels={support:p.supported?'Soutenue':'Je soutiens',debate:'Je débats',vote:p.voted?'Vote enregistré':'Je vote',closed:'Voir les résultats'};
  const label=isMember()||p.phase==='closed'?labels[p.phase]:'Consulter';
  return `<a class="card" href="#${esc(p.id)}"><div class="meta">${badge(p)}<span>${esc(p.topic)}</span></div>
    <h3>${esc(p.title)}</h3><div class="bottom"><span>${esc(summary[p.phase])}</span>
    <b>${esc(label||'Consulter')} ${icon('arrow')}</b></div></a>`;
}
function pagination(page,pages,key){
  if(!(pages>1)) return '';
  const label=key==='page'?'initiatives':'arguments';
  return `<div class="pagination" role="group" aria-label="Pages des ${label}">
    <button class="link" data-${key}="${page-1}" ${page<=1?'disabled':''}>${icon('back')} Précédente</button>
    <span>Page ${Number(page)} sur ${Number(pages)}</span>
    <button class="link" data-${key}="${Number(page)+1}" ${page>=pages?'disabled':''}>Suivante ${icon('arrow')}</button></div>`;
}
function results(){
  const filters=['all','debate','vote','support','closed'];
  if(state.actor) filters.push('pending','rejected');
  return `<div id="tabs">${filters.map(f=>`<button data-filter="${f}" aria-pressed="${f===view.filter}">${phases[f]||'Toutes'}</button>`).join('')}</div>
    <div id="cards">${state.items.map(card).join('')||
      `<p class="panel">Aucune initiative à afficher. ${button('reset','Voir toutes les initiatives','link')}</p>`}</div>
    ${pagination(view.page,state.pages,'page')}`;
}
function stats(){
  const labels={pending:'À examiner',debate:'En débat',vote:'Au vote',closed:'Clôturées'};
  return `<section id="stats" tabindex="-1"><h2>Modération</h2>
    <div class="metrics"><div><strong>${Number(state.stats.users)}</strong>Comptes</div>
    ${Object.entries(labels).map(([f,label])=>`<button data-filter="${f}" aria-pressed="${view.filter===f}"><strong>${Number(state.stats[f])}</strong>${label}</button>`).join('')}</div></section>`;
}
function home(){
  return `<section class="hero"><div><div class="eyebrow">Référendum d’initiative citoyenne</div>
    <h1>Initiatives citoyennes<span>.</span></h1>
    <p>${isMod()?'Examinez les propositions, ouvrez les votes et publiez les résultats.':isMember()?
      'Proposez une mesure, débattez des arguments et faites émerger les consensus.':
      'En visite libre, découvrez les mesures et les débats. Connectez-vous pour participer.'}</p>
    ${isMod()?button('pending','Examiner les propositions'):isMember()?button('create',icon('plus')+' Je propose une mesure'):button('join','Se connecter pour proposer')}</div>
    <img src="/urne.svg" alt=""></section>
    ${isMod()&&state.stats?stats():''}
    <div class="grid"><section id="initiatives" tabindex="-1"><div class="line"><h2>${view.mine?'Mon activité':'Les initiatives'}</h2>
    <label class="search">${icon('search')}<input type="search" aria-label="Rechercher une initiative" placeholder="Rechercher" value="${esc(view.query)}"></label></div>
    <div id="results" aria-live="polite">${results()}</div></section>
    <aside><div class="panel"><h2>Comment ça marche ?</h2>${guide()}
    ${button('help','Mode d’emploi '+icon('arrow'),'link')}</div></aside></div>`;
}
function debate(p){
  const can=p.phase==='debate'&&isMember();
  return `<section id="debate" tabindex="-1"><div class="line"><h2>Le débat</h2>${can?button('argue',icon('plus')+' Argumenter'):''}</div>
    <p>${number(p.argCount,'argument')} · Classement par points.${can?' Cliquez sur un compteur pour donner ou retirer un point.':''}</p>
    <div class="columns">${['pour','contre'].map(side=>{
      const args=p.args.filter(a=>a.side===side);
      return `<div><h3 class="${side}">${side==='pour'?'Pour':'Contre'}</h3>`+
        (args.map(a=>`<article class="panel"><p class="body">${esc(a.text)}</p><div class="bottom"><bdi>${esc(username(a.author))}</bdi>
          ${can?`<button class="point" data-arg="${esc(a.id)}" aria-pressed="${Boolean(a.mine)}" title="${a.mine?'Retirer':'Donner'} un point">${icon(a.mine?'check':'plus')}${number(a.count,'point')}</button>`:number(a.count,'point')}</div></article>`).join('')||
          `<p>Aucun argument ${p.argPages>1?'sur cette page':'pour le moment'}.</p>`)+'</div>';
    }).join('')}</div>${pagination(argPage,p.argPages,'arg-page')}</section>`;
}
function result(p){
  const r=p.result;
  return `<h2>${r.consensus?'Consensus atteint':'Consensus non atteint'}</h2><h3>${percent(r)}</h3>
    ${['oui','non','blanc'].map(c=>`<div class="score">${c}<progress aria-label="${c}" value="${Number(r[c])}" max="${Number(p.votes)||1}"></progress><b>${Number(r[c])}</b></div>`).join('')}
    <p>${number(p.votes,'bulletin')} · Seuil de 75 % sur les oui et les non. Les barres incluent les blancs dans le total.</p>`;
}
function controls(p){
  const login=button('join','Se connecter pour participer');
  switch(p.phase){
    case 'pending':return isMod()?`<p>Vérifiez la formulation et les éventuels doublons avant publication.</p>${button('approve','Publier')}${button('reject','Refuser','outline')}`:'Votre proposition attend une décision de la modération.';
    case 'rejected':return `<b>Motif du refus</b><p class="body">${esc(p.reason)}</p>`;
    case 'support':return `<h3>${Number(p.supports)} / 3 soutiens</h3><progress aria-label="Soutiens" value="${Number(p.supports)}" max="3"></progress><p>Le troisième soutien ouvre le débat.</p>
      ${isMod()?'':!isMember()?login:p.supported?'Votre soutien est enregistré.':button('support','Je soutiens')}`;
    case 'debate':return isMod()?button('open','Ouvrir le vote'):isMember()?'Le débat est ouvert jusqu’à la mise au vote par la modération.':login;
    case 'vote':return `<h3>${number(p.votes,'vote')} enregistré${p.votes>1?'s':''}</h3><p>Les résultats seront visibles à la clôture du vote.</p>
      ${isMod()?button('close','Clore le vote'):!isMember()?login:p.voted?'Votre vote est enregistré.':button('vote','Je vote')}`;
    case 'closed':return result(p);
  }
}
function detail(p){
  return `<button class="link back" data-do="back">${icon('back')} Retour aux initiatives</button>
    <div class="grid"><section><div class="meta">${badge(p)} <span>${esc(p.topic)} · <bdi>${esc(username(p.author))}</bdi></span></div>
    <h1>${esc(p.title)}</h1><p class="body">${esc(p.description)}</p>
    <section class="action">${controls(p)}</section>
    ${['debate','vote','closed'].includes(p.phase)?debate(p):''}</section>
    <aside><div class="panel"><h2>Historique</h2>
    <ol>${p.history.map(h=>`<li><strong>${esc(phases[h.phase])}</strong><p>${esc(date(h.date))}</p></li>`).join('')}</ol>
    ${button('help','Mode d’emploi','link')}</div></aside></div>`;
}
function account(){
  if(!state.actor) return button('login','Connexion','link')+button('register','Inscription');
  const name=username(state.actor);
  return `<button id="profile" class="profile" data-do="profile" aria-haspopup="dialog">
    <span id="avatar" aria-hidden="true">${esc(Array.from(name)[0]||'')}</span><bdi>${esc(name)}</bdi></button>`;
}
function renderHeader(){
  $('#account').innerHTML=account();
  $('[data-do="mine"]').hidden=!isMember();
  $('[data-do="admin"]').hidden=!isMod();
  $('[data-home]').classList.toggle('selected',!view.mine);
  $('[data-do="mine"]').classList.toggle('selected',view.mine);
}
function render(){
  const p=current();
  renderHeader();
  main.innerHTML=p?detail(p):home();
}
async function api(action){
  const res=await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(action)});
  const data=await res.json();
  if(!res.ok){
    const error=new Error(data.error||'Demande refusée.');
    error.status=res.status;
    throw error;
  }
  return data;
}
const errorMessage=e=>e.status?e.message:'Serveur indisponible. Vérifiez le lanceur local.';
function moveTo(selector){
  const target=$(selector)||main;
  target.focus({preventScroll:true});
  if(target===main) window.scrollTo(0,0);
  else target.scrollIntoView({block:'start'});
}
async function load(target){
  if(busy||modal.open) return;
  clearTimeout(searchTimer);
  const version=++revision;
  pendingRead=version;
  const id=location.hash.slice(1);
  try {
    const data=await api(id?{type:'list',id,argPage}:{type:'list',...view,query:view.query.trim()});
    if(version!==revision||modal.open||id!==location.hash.slice(1)) return;
    if(id&&!data.items.some(p=>p.id===id)){
      notify('Cette initiative est introuvable ou inaccessible.');
      return reset();
    }
    const previous=state;
    state=data;
    if(previous&&(data.actor!==previous.actor||data.role!==previous.role)){
      view=defaultView();
      argPage=1;
      notify('La session a changé. Vérifiez le compte actif avant de continuer.');
      main.textContent='Chargement…';
      renderHeader();
      return load('#main');
    }
    if(id){
      const p=current();
      if(argPage>Math.max(1,p.argPages)){
        argPage=Math.max(1,p.argPages);
        return load('#debate');
      }
    } else {
      view.page=Number(data.page);
      if(view.page>Math.max(1,data.pages)){
        view.page=Math.max(1,data.pages);
        return load('#initiatives');
      }
    }
    if(!target&&$('#results, .back')&&JSON.stringify(previous)===JSON.stringify(data)) return;
    if(!id&&$('#results')){
      // Keep the search input focused while replacing the filtered list.
      $('#results').innerHTML=results();
      if(isMod()&&state.stats&&$('#stats')) $('#stats').outerHTML=stats();
    } else render();
    if(target) moveTo(target);
  } catch(e){
    if(version!==revision||modal.open) return;
    notify(errorMessage(e));
    if((id||view.mine||view.filter!=='all')&&[400,401,403,404].includes(e.status)) return reset();
    if(!state||target||!main.children.length){
      main.innerHTML=`<p class="panel">${esc(errorMessage(e))} ${button('retry','Réessayer','link')}</p>`;
    }
  } finally {
    if(pendingRead===version) pendingRead=undefined;
  }
}
function reset(mine=false,filter='all',target){
  if(modal.open) modal.close();
  view={...defaultView(),mine,filter};
  argPage=1;
  if(location.hash) history.pushState(null,'','/');
  main.textContent='Chargement…';
  return load(target||(mine||filter!=='all'?'#initiatives':'#main'));
}
const authTypes=['login','register','mock','logout'];
async function mutate(type,fields={}){
  if(busy||!state) return;
  // Bind the operation to the displayed identity. Never retry under a new cookie.
  const action={type,...fields,actor:state.actor};
  if(type!=='create'&&!authTypes.includes(type)){
    const p=current();
    if(!p) return;
    action.id=p.id;
    action.expectedPhase=p.phase;
  }
  busy=true;
  ++revision;
  clearTimeout(searchTimer);
  const hash=location.hash;
  const submit=modal.querySelector('[type=submit]');
  if(submit) submit.disabled=true;

  try {
    const data=await api(action);
    if(authTypes.includes(type)){
      $('#toast').hidden=true;
      state=null;
      view=defaultView();
      argPage=1;
      $('#account').replaceChildren();
      main.textContent='Chargement…';
      if(type==='logout') history.replaceState(null,'','/');
    } else if(type==='create'&&hash===location.hash){
      history.pushState(null,'','#'+encodeURIComponent(data.changed));
      argPage=1;
      main.textContent='Chargement…';
    }
    const messages={support:'Votre soutien a été enregistré.',argue:'Votre argument a été publié.',vote:'Votre vote a été enregistré.',logout:'Vous êtes déconnecté.'};
    if(messages[type]) notify(messages[type]);
  } catch(e){
    const message=errorMessage(e);
    if(modal.open&&(e.status!==409||type==='register'&&message==='Inscription impossible.')&&(![401,403,404].includes(e.status)||authTypes.includes(type))){
      $('#modal [role="alert"]').textContent=message;
      return;
    }
    notify(message);
  } finally {
    busy=false;
    if(submit) submit.disabled=false;
  }
  modal.close();
  await load(hash!==location.hash||!state?'#main':undefined);
}
function form(type,title,fields,submit){
  displayModal(title,`<form method="post" data-action="${type}">${fields}<button class="primary" type="submit">${submit}</button></form>`);
  modal.querySelector('input,textarea,select')?.focus();
}
function access(type){
  const signup=type==='register';
  const action=signup?'Créer mon compte':'Se connecter';
  const fields=`<p>Utilisez des données fictives et un mot de passe réservé à cette démo locale.</p>
    ${signup?'<label>Pseudo<input name="name" autocomplete="nickname" minlength="2" maxlength="40" required></label>':''}
    <label>Adresse e-mail fictive<input name="email" type="email" autocomplete="username" required></label>
    <label>Mot de passe${signup?' (12 à 128 caractères)':''}<input name="password" type="password" autocomplete="${signup?'new-password':'current-password'}" minlength="12" maxlength="128" required></label>`;
  form(type,signup?'Inscription':'Connexion',fields,action);
  modal.querySelector('form').insertAdjacentHTML('afterend',`<div class="access">
    ${signup?button('login','Déjà inscrit ? Se connecter','link'):button('register','Créer un compte','link')}
    ${state.mock?button('mock','Essayer avec Praxis (simulation)','outline'):''}</div>`);
}
function perform(type){
  switch(type){
    case 'cancel':modal.close();return load();
    case 'retry':return load('#main');
    case 'back':return location.hash='';
    case 'mine':return reset(true);
    case 'admin':return reset(false,'pending','#stats');
    case 'pending':return reset(false,'pending');
    case 'reset':return reset();
    case 'join':return access('login');
    case 'login':case 'register':return access(type);
    case 'profile':return displayModal('Mon profil',`<h3><bdi>${esc(username(state.actor))}</bdi></h3>
      <p>${isMod()?'Modération':'Membre'} · Session partagée entre les onglets de ce navigateur.</p>
      ${isMod()?button('admin','Modération'):button('mine','Mon activité')}${button('logout','Se déconnecter','outline')}`);
    case 'help':return displayModal('Mode d’emploi',`<p>Les initiatives publiées sont accessibles en visite libre. Créez un compte fictif ou connectez-vous pour participer.</p>
      <p>Les onglets partagent la même session. Pour essayer plusieurs comptes à la fois, utilisez des profils de navigateur distincts.</p>${guide()}
      <p>Ce prototype local ne vérifie pas l’identité des participants et ne garantit pas le secret du vote. N’utilisez aucune donnée réelle.</p>${button('cancel','Compris')}`);
    case 'create':return form(type,'Je propose une mesure',`<p>Exemple fictif uniquement. La modération vérifiera la proposition avant publication.</p>
      <label>Titre de la mesure<input name="title" minlength="10" maxlength="160" placeholder="Une action concrète, en 10 à 160 caractères" required></label>
      <label>Thème<select name="topic">${state.topics.map(t=>`<option>${esc(t)}</option>`).join('')}</select></label>
      <label>Contexte et objectif<textarea name="description" minlength="10" maxlength="1200" placeholder="Pourquoi cette mesure ? De 10 à 1 200 caractères." required></textarea></label>`,'Soumettre à la modération');
    case 'reject':return form(type,'Motiver le refus','<label>Motif visible par l’auteur<textarea name="reason" minlength="3" maxlength="300" required></textarea></label>','Confirmer le refus');
    case 'argue':return form(type,'Ajouter un argument',`<label>Position<select name="side"><option value="pour">Pour</option><option value="contre">Contre</option></select></label>
      <label>Votre argument<textarea name="text" minlength="10" maxlength="700" placeholder="De 10 à 700 caractères" required></textarea></label>`,'Publier mon argument');
    case 'vote':return form(type,'Votre bulletin',`<p>${esc(current().title)}</p>
      <fieldset><legend>Votre choix définitif</legend>${['Oui','Non','Blanc'].map(v=>`<label><input type="radio" name="choice" value="${v.toLowerCase()}" required> ${v}</label>`).join('')}</fieldset>
      <p>Un vote par compte, sans modification possible. Le secret du vote n’est pas garanti dans cette démo.</p>`,'Confirmer mon vote');
    case 'close':case 'open':return form(type,type==='open'?'Ouvrir le vote ?':'Clore le vote ?',`<p>${type==='open'?'Le débat sera figé. Les arguments resteront consultables.':'Plus aucun vote ne sera accepté et les résultats seront publiés immédiatement.'}</p>`,'Confirmer');
    case 'logout':case 'mock':case 'approve':case 'support':return mutate(type);
  }
}
document.addEventListener('click',e=>{
  const el=e.target.closest('button,a');
  if(!el) return;
  if(busy){e.preventDefault();return;}
  if(el.dataset.do==='retry') return perform('retry');
  if(!state){e.preventDefault();return;}
  if(el.getAttribute('href')==='#'){e.preventDefault();return reset();}
  const {filter,page,argPage:args,do:action,arg}=el.dataset;
  if(filter){
    view.filter=filter;
    view.page=1;
    return load('#initiatives');
  }
  if(page){view.page=Number(page);return load('#initiatives');}
  if(args){argPage=Number(args);return load('#debate');}
  if(action) return perform(action);
  if(arg) mutate('point',{argId:arg,active:el.getAttribute('aria-pressed')!=='true'});
});
modal.addEventListener('submit',e=>{
  e.preventDefault();
  mutate(e.target.dataset.action,Object.fromEntries(new FormData(e.target)));
});
modal.addEventListener('cancel',e=>{
  e.preventDefault();
  if(!busy) perform('cancel');
});
modal.addEventListener('close',()=>{if(!modal.open) modal.replaceChildren();});
main.addEventListener('input',e=>{
  if(e.target.type!=='search') return;
  view.query=e.target.value;
  view.page=1;
  ++revision;
  clearTimeout(searchTimer);
  searchTimer=setTimeout(()=>load(),250);
});
window.addEventListener('hashchange',()=>{
  modal.close();
  argPage=1;
  main.textContent='Chargement…';
  load(location.hash?'#main':'#initiatives');
});
function refresh(){
  if(!document.hidden&&state&&!pendingRead) load();
}
window.addEventListener('focus',refresh);
setInterval(refresh,4500);
load();
