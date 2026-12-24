/* portal.js – code commun aux espaces agent et administrateur */
const {useState,useEffect}=React;
const h=React.createElement;
const API=window.API_URL||"/api";
const ETAPES=["Dossier reçu","Vérification des pièces","Enrôlement biométrique","Fabrication","Prêt au retrait"];
const dateFr=s=>{try{return new Date(s.replace(" ","T")+"Z").toLocaleString("fr-FR");}catch(_){return s;}};
const ilYa=s=>{const m=Math.max(0,Math.round((Date.now()-new Date(s.replace(" ","T")+"Z"))/60000));return m<1?"à l’instant":m<60?"il y a "+m+" min":m<1440?"il y a "+Math.round(m/60)+" h":"il y a "+Math.round(m/1440)+" j";};
const Tbl=(cols,rows)=>h("div",{className:"tw"},h("table",null,h("thead",null,h("tr",null,cols.map(x=>h("th",{key:x},x)))),h("tbody",null,rows)));

function usePortail(espace){
  const cle="t_"+espace;
  const [tok,setTok]=useState(()=>{try{return sessionStorage.getItem(cle)||"";}catch(_){return "";}});
  const [me,setMe]=useState(null);
  const [err,setErr]=useState("");
  const garder=t=>{setTok(t);try{sessionStorage.setItem(cle,t);}catch(_){}};
  const sortir=()=>{setTok("");setMe(null);try{sessionStorage.removeItem(cle);}catch(_){}};
  async function call(path,opts){
    const r=await fetch(API+path,{...opts,headers:{"Content-Type":"application/json",Authorization:"Bearer "+tok}});
    const d=await r.json().catch(()=>({}));
    if(r.status===401&&tok){sortir();throw new Error(d.erreur||"Session expirée, reconnectez-vous.");}
    if(!r.ok)throw new Error(d.erreur||"Erreur serveur");
    return d;
  }
  async function login(cred){
    let r;
    try{r=await fetch(API+"/admin/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...cred,espace})});}
    catch(_){throw new Error("Serveur non joignable. Lancez server.js.");}
    const d=await r.json().catch(()=>({}));
    if(!r.ok)throw new Error(d.erreur||"Erreur");
    garder(d.token);
  }
  async function telecharger(path,nom){
    const r=await fetch(API+path,{headers:{Authorization:"Bearer "+tok}});
    if(!r.ok)throw new Error("Téléchargement impossible");
    const u=URL.createObjectURL(await r.blob());const a=document.createElement("a");
    a.href=u;a.download=nom;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1000);
  }
  useEffect(()=>{
    if(!tok)return;
    call("/admin/me").then(m=>{
      if((espace==="admin")!==(m.role==="admin")){sortir();setErr("Ce compte n’appartient pas à cet espace.");return;}
      setMe(m);
    }).catch(x=>setErr(x.message));
  },[tok]);
  return {tok,me,setMe,err,setErr,garder,sortir,call,login,telecharger};
}

function ChangerMdp({p,intro}){
  const [pw,setPw]=useState({ancien:"",nouveau:""});
  const [err,setErr]=useState("");const [ok,setOk]=useState(false);
  async function envoyer(e){
    e.preventDefault();setErr("");setOk(false);
    try{const d=await p.call("/admin/password",{method:"POST",body:JSON.stringify(pw)});setPw({ancien:"",nouveau:""});setOk(true);if(p.me&&p.me.mc)p.setMe(null);p.garder(d.token);}
    catch(x){setErr(x.message);}
  }
  return h("div",null,intro&&h("p",{className:"sub"},intro),
    h("form",{className:"f",onSubmit:envoyer},
      h("label",null,"Mot de passe actuel",h("input",{type:"password",value:pw.ancien,onChange:e=>setPw({...pw,ancien:e.target.value}),autoComplete:"current-password"})),
      h("label",null,"Nouveau mot de passe (10 caractères minimum)",h("input",{type:"password",value:pw.nouveau,onChange:e=>setPw({...pw,nouveau:e.target.value}),autoComplete:"new-password"})),
      err&&h("div",{className:"err",role:"alert"},err),ok&&h("div",{className:"msg",role:"status"},"Mot de passe changé."),
      h("button",{className:"btn",type:"submit"},"Enregistrer")));
}

/* Affiche : connexion → changement de mot de passe obligatoire → tableau de bord */
function Portail({espace,titre,aide,avant,Contenu}){
  const p=usePortail(espace);
  const [cred,setCred]=useState({email:"",password:""});
  async function connexion(e){e.preventDefault();p.setErr("");try{await p.login(cred);}catch(x){p.setErr(x.message);}}
  const entete=h("header",{className:"top"},h("div",{className:"wrap bar"},h("b",null,titre),p.me&&h("span",{className:"qui"},p.me.nom||p.me.email),p.tok&&h("button",{className:"out",onClick:p.sortir},"Se déconnecter")));
  let corps;
  if(!p.tok)corps=h("div",null,h("h1",null,"Connexion"),h("p",{className:"sub"},aide),avant,
    h("form",{className:"f",onSubmit:connexion},
      h("label",null,"Email",h("input",{type:"email",value:cred.email,onChange:e=>setCred({...cred,email:e.target.value}),autoComplete:"username"})),
      h("label",null,"Mot de passe",h("input",{type:"password",value:cred.password,onChange:e=>setCred({...cred,password:e.target.value}),autoComplete:"current-password"})),
      p.err&&h("div",{className:"err",role:"alert"},p.err),
      h("button",{className:"btn",type:"submit"},"Se connecter")),
    h("p",{className:"sub",style:{marginTop:14}},"Mot de passe oublié ? Demandez à votre administrateur de le réinitialiser. ",h("a",{href:"index.html"},"Retour au site public")));
  else if(!p.me)corps=p.err?h("div",{className:"err",role:"alert"},p.err):h("p",{className:"sub"},"Chargement…");
  else if(p.me.mc)corps=h("div",null,h("h1",null,"Choisissez votre mot de passe"),h(ChangerMdp,{p,intro:"Première connexion : remplacez le mot de passe temporaire."}));
  else corps=h(Contenu,{p});
  return h(React.Fragment,null,entete,h("main",null,h("div",{className:"wrap"},corps)));
}
