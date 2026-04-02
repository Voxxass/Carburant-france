const S={fuel:"gazole",dept:null,q:"",sort:"price_asc",brand:"",noHw:false,
  page:0,lim:30,days:90,dd:{},nat:{},dn:{},
  map:null,geo:null,mk:null,chart:null,
  favs:JSON.parse(localStorage.getItem("fav")||"[]"),
  cmp:JSON.parse(localStorage.getItem("cmp")||"[]"),
  theme:localStorage.getItem("th")||"dark"};

const FL={"gazole":"Gazole","sp95":"SP95","sp98":"SP98","e10":"E10","e85":"E85","gplc":"GPLc"};
const FC={"gazole":"#3b82f6","sp95":"#22c55e","e10":"#a855f7","sp98":"#f59e0b","e85":"#14b8a6","gplc":"#f43f5e"};
const GEO="https://raw.githubusercontent.com/gregoiredavid/france-geojson/master/departements-version-simplifiee.geojson";

const $=s=>document.querySelector(s),$$=s=>document.querySelectorAll(s);
const api=async p=>(await fetch(p)).json();
const fmt=v=>(v??0).toFixed(3).replace(".",",")+" €";
const fmts=v=>(v??0).toFixed(3).replace(".",",");
const relT=i=>{if(!i)return"—";return new Date(i).toLocaleString("fr-FR",{day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit"})};

function freshness(maj){
  if(!maj)return"";
  try{const h=Math.floor((new Date()-new Date(maj))/3600000);
    if(h<1)return"< 1h";if(h<24)return h+"h";return Math.floor(h/24)+"j"}catch(e){return""}
}

function toast(m){const t=$("#toast");t.textContent=m;t.classList.add("show");setTimeout(()=>t.classList.remove("show"),3000)}
function pc(p,a){if(!a)return"";return(p-a)<-.02?"c":(p-a)>.02?"h":"m"}
function hcol(v,mn,mx){if(mx===mn)return"hsl(60,65%,50%)";const r=Math.max(0,Math.min(1,(v-mn)/(mx-mn)));return`hsl(${(1-r)*130},68%,42%)`}

// ══════════════════════════════════════
// LOGOS — served from our server (real logos cached on backend)
// ══════════════════════════════════════
function logoUrl(brand){
  return `/api/logo/${encodeURIComponent(brand)}`;
}

function logoImg(brand, size, cls){
  cls = cls || "st-logo";
  const s = size || 40;
  // Image from our server endpoint — real logo or SVG fallback, both work
  return `<img class="${cls}" src="${logoUrl(brand)}" alt="${brand}"
          width="${s}" height="${s}"
          style="width:${s}px;height:${s}px;border-radius:${Math.round(s/5)}px;object-fit:contain;background:var(--bg2)"/>`;
}

function saveFav(){localStorage.setItem("fav",JSON.stringify(S.favs));$("#fav-count").textContent=S.favs.length}
function isFav(id){return S.favs.includes(id)}
function toggleFav(id){if(isFav(id))S.favs=S.favs.filter(x=>x!==id);else S.favs.push(id);saveFav()}

function saveCmp(){localStorage.setItem("cmp",JSON.stringify(S.cmp));$("#cmp-count").textContent=S.cmp.length}
function inCmp(id){return S.cmp.includes(id)}
function toggleCmp(id){
  if(inCmp(id)){S.cmp=S.cmp.filter(x=>x!==id);toast("Retiré du comparateur")}
  else{if(S.cmp.length>=5){toast("Max 5 stations");return}S.cmp.push(id);toast("Ajouté au comparateur")}
  saveCmp();
}

function setTheme(){
  document.documentElement.setAttribute("data-theme",S.theme);
  $("#btn-theme").textContent=S.theme==="dark"?"☀️":"🌙";
  localStorage.setItem("th",S.theme);
  if(S.map){S.map.eachLayer(l=>{if(l._url)S.map.removeLayer(l)});addTile()}
  if(S.chart){S.chart.destroy();initChart();loadEvo()}
}
function addTile(){
  L.tileLayer(`https://{s}.basemaps.cartocdn.com/${S.theme==="dark"?"dark_all":"light_all"}/{z}/{x}/{y}{r}.png`,
    {attribution:'© CARTO',maxZoom:18}).addTo(S.map);
}

// ── Map ──
async function initMap(){
  S.map=L.map("map",{zoomControl:true,scrollWheelZoom:true}).setView([46.5,2.5],6);
  addTile();
  const r=await fetch(GEO);const geo=await r.json();
  geo.features.forEach(f=>S.dn[f.properties.code]=f.properties.nom);
  S.geo=L.geoJSON(geo,{style:gS,onEachFeature:(f,l)=>l.on({mouseover:hov,mouseout:mout,click:dClk})}).addTo(S.map);
  S.mk=L.markerClusterGroup({maxClusterRadius:40,showCoverageOnHover:false});
  S.map.addLayer(S.mk);
  const leg=L.control({position:"bottomright"});
  leg.onAdd=()=>{const d=L.DomUtil.create("div","map-legend");
    d.innerHTML=`<h4>Prix moyen</h4><div><i style="background:hsl(130,68%,42%)"></i>Moins cher</div>
    <div><i style="background:hsl(65,68%,42%)"></i>Moyen</div><div><i style="background:hsl(0,68%,42%)"></i>Plus cher</div>`;return d};
  leg.addTo(S.map);
}
function gS(f){
  const c=f.properties.code,d=S.dd[c];let fill="#222";
  if(d){const vs=Object.values(S.dd).map(x=>x.avg);fill=hcol(d.avg,Math.min(...vs),Math.max(...vs))}
  return{fillColor:fill,weight:1,color:S.theme==="dark"?"rgba(255,255,255,.08)":"#fff",fillOpacity:.78}
}
function rGeo(){if(S.geo)S.geo.setStyle(gS)}
function hov(e){e.target.setStyle({weight:3,fillOpacity:.95});e.target.bringToFront();
  const c=e.target.feature.properties.code,d=S.dd[c],n=S.dn[c]||c;
  const tt=$("#mtt");if(!d){tt.classList.remove("vis");return}
  tt.innerHTML=`<div class="tt-t">${n} (${c})</div>
    <div class="tt-r"><span>${FL[S.fuel]}</span><span class="tt-p ${pc(d.avg,S.nat?.avg)}">${fmt(d.avg)}</span></div>
    <div class="tt-r"><span>Min — Max</span><span>${fmts(d.min)} — ${fmts(d.max)}</span></div>
    <div class="tt-r"><span>Stations</span><span>${d.count}</span></div>`;
  tt.classList.add("vis")}
function mout(e){S.geo.resetStyle(e.target);$("#mtt").classList.remove("vis")}
function dClk(e){
  const c=e.target.feature.properties.code;
  if(S.dept===c){clrDept();return}
  S.dept=c;S.page=0;$("#f-dept").value=c;
  showDP(c);loadSt();loadEvo();loadMk(c);
  S.geo.eachLayer(l=>{if(l.feature?.properties?.code===c)S.map.fitBounds(l.getBounds(),{padding:[30,30]})});
}
function clrDept(){S.dept=null;S.page=0;$("#f-dept").value="";
  $("#dpanel").classList.add("hidden");S.mk.clearLayers();
  loadSt();loadEvo();S.map.setView([46.5,2.5],6)}
function showDP(c){
  const d=S.dd[c];if(!d){$("#dpanel").classList.add("hidden");return}
  const n=S.dn[c]||c,diff=d.avg-S.nat.avg;
  $("#dp-bd").innerHTML=`<h3 style="font-size:.95rem;font-weight:800;margin-bottom:12px;padding-right:30px">${n} (${c})</h3>
    <div style="font-family:var(--mn);font-size:1.6rem;font-weight:800">${fmt(d.avg)}</div>
    <div style="color:var(--tx2);font-size:.75rem;margin:4px 0 12px">${FL[S.fuel]} · Moyenne</div>
    <div class="rk-row"><span>Min</span><span class="rk-price c">${fmt(d.min)}</span></div>
    <div class="rk-row"><span>Max</span><span class="rk-price e">${fmt(d.max)}</span></div>
    <div class="rk-row"><span>Stations</span><span style="font-weight:700">${d.count}</span></div>
    <div class="rk-row"><span>vs. national</span><span style="color:${diff>0?"var(--rd)":"var(--gn)"};font-weight:700">${diff>0?"+":""}${(diff*100).toFixed(1)} c</span></div>`;
  $("#dpanel").classList.remove("hidden")
}

async function loadMk(dept){
  S.mk.clearLayers();
  const j=await api(`/api/stations?fuel=${S.fuel}&dept=${dept}&limit=200`);
  const avg=S.nat?.avg;
  j.stations.forEach(s=>{
    if(!s.lat||!s.lon||!s.prix[S.fuel])return;
    const p=s.prix[S.fuel],cl=pc(p.valeur,avg);
    const col=cl==="c"?"#22c55e":cl==="h"?"#ef4444":"#f59e0b";
    const ico=L.divIcon({className:"",
      html:`<div style="background:${col};color:#fff;padding:2px 6px;border-radius:16px;
        font-size:10px;font-weight:800;font-family:var(--mn);white-space:nowrap;
        box-shadow:0 2px 6px rgba(0,0,0,.4);border:2px solid rgba(255,255,255,.2)">${p.valeur.toFixed(3)}</div>`,
      iconSize:[52,20],iconAnchor:[26,10]});
    const fuels=Object.entries(s.prix).map(([k,v])=>`<b>${FL[k]||k}</b>: ${v.valeur.toFixed(3)} €`).join("<br/>");
    S.mk.addLayer(L.marker([s.lat,s.lon],{icon:ico}).bindPopup(
      `<div style="display:flex;align-items:center;gap:6px;margin-bottom:4px">
        <img src="${logoUrl(s.brand)}" style="width:22px;height:22px;border-radius:5px;object-fit:contain;background:var(--bg2)"/>
        <b>${s.ville||"Station"}</b></div>
       ${s.adresse}<br/><small>${s.cp} · ${s.brand}</small>
       <hr style="margin:4px 0;border-color:var(--bd)"/>${fuels}`))
  });
}

// ── KPIs ──
function updKPI(upd){
  const n=S.nat;if(!n||!n.avg)return;
  $("#k-avg").textContent=fmt(n.avg);
  $("#k-cnt").textContent=(n.count||0).toLocaleString("fr-FR");
  if(upd){const t=relT(upd);$("#k-upd").textContent="MAJ "+t;$("#ft-ts").textContent="MAJ "+t}
  const e=Object.entries(S.dd);if(e.length<2)return;
  e.sort((a,b)=>a[1].avg-b[1].avg);
  const[cc,cd]=e[0],[ec,ed]=e[e.length-1];
  $("#k-min").textContent=fmt(cd.avg);$("#k-min-n").textContent=S.dn[cc]||cc;
  $("#k-max").textContent=fmt(ed.avg);$("#k-max-n").textContent=S.dn[ec]||ec;
}

// ── Rankings ──
async function loadRank(){
  const[cheap,exp,brands]=await Promise.all([
    api(`/api/top?fuel=${S.fuel}&kind=cheapest&limit=10`),
    api(`/api/top?fuel=${S.fuel}&kind=expensive&limit=10`),
    api(`/api/brands?fuel=${S.fuel}`)]);

  const rr=(arr,cls)=>arr.map((s,i)=>{
    const p=s.prix[S.fuel];
    return`<div class="rk-row">
      <span class="rk-pos">${i+1}</span>
      ${logoImg(s.brand,24,"rk-logo")}
      <div class="rk-info"><div class="rk-name">${s.ville||"—"}</div><div class="rk-sub">${s.cp} · ${s.brand}</div></div>
      <span class="rk-price ${cls}">${fmts(p.valeur)} €</span>
    </div>`}).join("");
  $("#r-cheap").innerHTML=rr(cheap.stations,"c");
  $("#r-exp").innerHTML=rr(exp.stations,"e");

  const bArr=Object.entries(brands.brands).sort((a,b)=>a[1].avg-b[1].avg);
  $("#r-brands").innerHTML=bArr.map(([name,d])=>{
    const typeIcon = d.type==="supermarche"?"🛒":"⛽";
    return`<div class="br-card">
      ${logoImg(name,36,"br-logo")}
      <div class="br-info"><div class="br-name">${name}</div>
        <div class="br-meta">${d.count} stations · ${typeIcon}</div></div>
      <span class="br-price">${fmts(d.avg)} €</span>
    </div>`}).join("");
}

// ── Chart ──
function initChart(){
  const ctx=$("#chart").getContext("2d");
  const tc=S.theme==="dark"?"#71717a":"#52525b";
  const gc=S.theme==="dark"?"rgba(255,255,255,.03)":"rgba(0,0,0,.03)";
  const fc=FC[S.fuel]||"#6366f1";
  S.chart=new Chart(ctx,{type:"line",data:{labels:[],datasets:[
    {label:"Moyen",data:[],borderColor:fc,backgroundColor:fc+"15",fill:true,tension:.4,pointRadius:2,pointHoverRadius:5,borderWidth:2.5},
    {label:"Min",data:[],borderColor:"#22c55e",borderDash:[4,4],tension:.4,pointRadius:0,borderWidth:1.5,fill:false},
    {label:"Max",data:[],borderColor:"#ef4444",borderDash:[4,4],tension:.4,pointRadius:0,borderWidth:1.5,fill:false}
  ]},options:{responsive:true,maintainAspectRatio:false,
    interaction:{mode:"index",intersect:false},
    plugins:{legend:{labels:{color:tc,font:{family:"Inter",weight:"600",size:10}}},
      tooltip:{backgroundColor:S.theme==="dark"?"#18181b":"#fafafa",
        titleColor:S.theme==="dark"?"#fafafa":"#09090b",
        bodyColor:S.theme==="dark"?"#a1a1aa":"#52525b",
        borderColor:S.theme==="dark"?"#27272a":"#e4e4e7",borderWidth:1,
        titleFont:{family:"Inter",weight:"700"},bodyFont:{family:"Inter"},
        cornerRadius:8,padding:8,
        callbacks:{label:c=>`${c.dataset.label}: ${c.parsed.y.toFixed(3)} €/L`}}},
    scales:{x:{grid:{color:gc},ticks:{color:tc,font:{size:9},maxTicksLimit:12}},
      y:{grid:{color:gc},ticks:{color:tc,font:{size:9},callback:v=>v.toFixed(2)+" €"}}}}});
}
async function loadEvo(){
  const p=new URLSearchParams({fuel:S.fuel,days:S.days});if(S.dept)p.set("dept",S.dept);
  const j=await api("/api/evolution?"+p);
  $("#evo-t").textContent=S.dept?`📈 ${S.dn[S.dept]||S.dept} — ${FL[S.fuel]}`:`📈 Évolution nationale — ${FL[S.fuel]}`;
  const d=j.data||[];
  S.chart.data.labels=d.map(x=>{const[y,m,dd]=x.date.split("-");return`${dd}/${m}`});
  S.chart.data.datasets[0].data=d.map(x=>x.avg);
  S.chart.data.datasets[1].data=d.map(x=>x.min);
  S.chart.data.datasets[2].data=d.map(x=>x.max);
  S.chart.update()
}

// ── Stations List ──
async function loadSt(){
  const p=new URLSearchParams({fuel:S.fuel,sort:S.sort,limit:S.lim,offset:S.page*S.lim});
  if(S.dept)p.set("dept",S.dept);if(S.q)p.set("search",S.q);
  if(S.brand)p.set("brand",S.brand);if(S.noHw)p.set("highway","false");
  const j=await api("/api/stations?"+p);renderSt(j);
}
function renderSt({stations:sts,total}){
  const avg=S.nat?.avg;
  $("#st-total").textContent=total.toLocaleString("fr-FR");
  const g=$("#st-grid");
  if(!sts.length){g.innerHTML='<div class="no-res">Aucune station trouvée.</div>';$("#paging").innerHTML="";return}
  g.innerHTML=sts.map(s=>{
    const p=s.prix[S.fuel],cl=pc(p?.valeur,avg),fav=isFav(s.id),cmp=inCmp(s.id);
    const others=Object.entries(s.prix).filter(([k])=>k!==S.fuel)
      .map(([k,v])=>`<span class="st-fuel">${FL[k]||k} <b>${v.valeur.toFixed(3)}</b></span>`).join("");
    const distH=s.distance_km!=null?`<div class="st-dist">📍 ${s.distance_km} km</div>`:"";
    const fr=freshness(p?.maj);
    return`<div class="st-card" data-id="${s.id}">
      <div class="st-actions">
        <button class="st-act-btn ${cmp?"liked":""}" title="Comparer" onclick="event.stopPropagation();toggleCmp('${s.id}');this.classList.toggle('liked');this.textContent=inCmp('${s.id}')?'⚖️':'➕'">
          ${cmp?"⚖️":"➕"}</button>
        <button class="st-act-btn ${fav?"liked":""}" title="Favori" onclick="event.stopPropagation();toggleFav('${s.id}');this.classList.toggle('liked');this.textContent=isFav('${s.id}')?'❤️':'🤍';saveFav()">
          ${fav?"❤️":"🤍"}</button>
      </div>
      <div class="st-logo-wrap">
        ${logoImg(s.brand, 40)}
        <span class="st-brand-lb">${s.brand}</span>
      </div>
      <div class="st-body">
        <div class="st-city">${s.ville||"Station"}</div>
        <div class="st-addr">${s.adresse||""}</div>
        <div class="st-tags">
          ${s.highway?'<span class="st-tag st-tag-hw">🛣️ Autoroute</span>':""}
          <span class="st-tag-dept">${s.cp} · ${S.dn[s.dept]||s.dept||""}</span>
        </div>
        ${others?`<div class="st-fuels">${others}</div>`:""}
      </div>
      <div class="st-right">
        <div class="st-price ${cl}">${p?fmts(p.valeur):"—"}</div>
        <div class="st-unit">€ / L</div>
        ${distH}
        ${fr?`<div class="st-fresh">🕐 ${fr}</div>`:""}
      </div>
    </div>`}).join("");
  g.querySelectorAll(".st-card").forEach(el=>el.addEventListener("click",()=>showDetail(el.dataset.id)));
  renderPg(Math.ceil(total/S.lim));
}
function renderPg(tp){
  const el=$("#paging");if(tp<=1){el.innerHTML="";return}
  let h=`<button ${S.page===0?"disabled":""} data-p="${S.page-1}">‹</button>`;
  const s=Math.max(0,S.page-3),e=Math.min(tp,s+7);
  for(let i=s;i<e;i++)h+=`<button class="${i===S.page?"active":""}" data-p="${i}">${i+1}</button>`;
  h+=`<button ${S.page>=tp-1?"disabled":""} data-p="${S.page+1}">›</button>`;
  el.innerHTML=h;
  el.querySelectorAll("button").forEach(b=>b.addEventListener("click",()=>{
    const p=parseInt(b.dataset.p);if(!isNaN(p)&&p>=0&&p<tp){S.page=p;loadSt();
    $("#list-sec").scrollIntoView({behavior:"smooth"})}}));
}

// ── Detail Modal ──
async function showDetail(id){
  try{
    const s=await api(`/api/station/${id}`);
    const prices=Object.entries(s.prix).map(([k,v])=>`
      <div class="det-p"><div class="det-p-name">${FL[k]||k}</div>
        <div class="det-p-val">${v.valeur.toFixed(3)} €</div>
        <div class="det-p-date">🕐 ${freshness(v.maj)||relT(v.maj)}</div></div>`).join("");
    const svcs=s.services?.length?s.services.map(sv=>`<span class="det-svc-tag">${sv}</span>`).join("")
      :"<span style='color:var(--tx3);font-size:.8rem'>Aucun service renseigné</span>";
    const shareUrl=`${location.origin}/?station=${s.id}`;
    const typeIcon=s.brand_type==="supermarche"?"🛒":"⛽";
    openModal(`
      <div class="det-top">
        ${logoImg(s.brand, 52, "det-logo")}
        <div><div class="det-city">${s.ville||"Station"}</div>
          <div class="det-addr">${s.adresse} — ${s.cp} · ${S.dn[s.dept]||""}</div>
          <span class="det-brand-tag">${typeIcon} ${s.brand}${s.highway?" · 🛣️ Autoroute":""}</span></div>
      </div>
      <h3 style="font-size:.85rem;font-weight:700;margin:12px 0 6px">💰 Prix des carburants</h3>
      <div class="det-prices">${prices}</div>
      <h3 style="font-size:.85rem;font-weight:700;margin:10px 0 6px">🛠️ Services</h3>
      <div class="det-svc">${svcs}</div>
      <h3 style="font-size:.85rem;font-weight:700;margin:12px 0 6px">📤 Partager</h3>
      <div class="det-share">
        <input value="${shareUrl}" readonly id="share-url"/>
        <button onclick="navigator.clipboard.writeText('${shareUrl}');this.textContent='✓ Copié'">Copier</button>
      </div>
    `);
  }catch(e){toast("Erreur")}
}

// ── Compare Modal ──
async function showCompare(){
  if(!S.cmp.length){openModal("<h2>⚖️ Comparateur</h2><div class='no-res'>Aucune station.<br/>Cliquez ➕ pour ajouter.</div>");return}
  const j=await api(`/api/compare?ids=${S.cmp.join(",")}`);
  const cols=Math.min(j.stations.length,3);
  let html="<h2>⚖️ Comparateur</h2>";
  html+=`<div class="cmp-grid" style="grid-template-columns:repeat(${cols},1fr)">`;
  for(const s of j.stations){
    const fuels=Object.entries(s.prix).map(([k,v])=>
      `<div class="cmp-row"><span>${FL[k]||k}</span><span style="font-family:var(--mn);font-weight:700">${v.valeur.toFixed(3)} €</span></div>`).join("");
    html+=`<div class="cmp-col">
      ${logoImg(s.brand,40,"cmp-logo")}
      <div class="cmp-city">${s.ville}</div>
      <div class="cmp-brand">${s.brand} · ${s.cp}</div>
      <div class="cmp-price ${pc(s.prix[S.fuel]?.valeur,S.nat?.avg)}">${s.prix[S.fuel]?fmts(s.prix[S.fuel].valeur)+" €":"—"}</div>
      ${fuels}
      <button style="margin-top:8px;padding:4px 10px;border:1px solid var(--rd);border-radius:var(--rx);
        background:transparent;color:var(--rd);font-size:.72rem;font-weight:700;cursor:pointer"
        onclick="S.cmp=S.cmp.filter(x=>x!=='${s.id}');saveCmp();showCompare()">Retirer</button>
    </div>`;
  }
  html+="</div>";openModal(html);
}

// ── Trip Calculator ──
function showTrip(){
  openModal(`<h2>🧮 Calculateur de trajet</h2>
    <div class="trip-grid">
      <div class="trip-fd"><label>Distance (km)</label><input type="number" id="tr-km" value="500" min="1"/></div>
      <div class="trip-fd"><label>Consommation (L/100km)</label><input type="number" id="tr-co" value="6.5" min="0.1" step="0.1"/></div>
      <div class="trip-fd"><label>Prix au litre (€)</label><input type="number" id="tr-pr" value="${(S.nat?.avg||1.8).toFixed(3)}" step="0.001"/></div>
    </div><div class="trip-res" id="tr-r"></div>`);
  calcTrip();["tr-km","tr-co","tr-pr"].forEach(id=>$("#"+id)?.addEventListener("input",calcTrip));
}
function calcTrip(){
  const km=parseFloat($("#tr-km")?.value)||0,co=parseFloat($("#tr-co")?.value)||0,pr=parseFloat($("#tr-pr")?.value)||0;
  if(!km||!co||!pr)return;
  const L=km*co/100,cost=L*pr,nat=L*(S.nat?.avg||pr),diff=cost-nat;
  if($("#tr-r"))$("#tr-r").innerHTML=`<div class="trip-total">${cost.toFixed(2)} €</div>
    <div class="trip-info">Litres : <b>${L.toFixed(1)} L</b> · Au national : <b>${nat.toFixed(2)} €</b> ·
    Diff : <b style="color:${diff>0?"var(--rd)":"var(--gn)"}">${diff>0?"+":""}${diff.toFixed(2)} €</b></div>`;
}

// ── Favorites ──
async function showFavs(){
  if(!S.favs.length){openModal("<h2>❤️ Favoris</h2><div class='no-res'>Aucun favori.<br/>Cliquez 🤍 sur une station.</div>");return}
  let html="<h2>❤️ Favoris</h2>";
  for(const fid of S.favs){
    try{const s=await api(`/api/station/${fid}`);const p=s.prix[S.fuel];
      html+=`<div style="display:flex;gap:10px;align-items:center;padding:8px;border-radius:var(--rs);border:1px solid var(--bd);margin-bottom:6px">
        ${logoImg(s.brand,32)}
        <div style="flex:1;min-width:0"><div style="font-weight:700;font-size:.85rem">${s.ville}</div>
          <div style="font-size:.72rem;color:var(--tx2)">${s.adresse} · ${s.brand}</div></div>
        <div style="font-family:var(--mn);font-weight:700;font-size:.95rem">${p?fmts(p.valeur):"—"} €</div>
      </div>`;
    }catch(e){}}
  openModal(html);
}

// ── Modal ──
function openModal(h){$("#m-body").innerHTML=h;$("#modal-bg").classList.remove("hidden")}
function closeModal(){$("#modal-bg").classList.add("hidden")}

// ── Geolocation ──
function geolocate(){
  if(!navigator.geolocation){toast("Non supporté");return}
  toast("Localisation…");
  navigator.geolocation.getCurrentPosition(async pos=>{
    const{latitude:lat,longitude:lon}=pos.coords;
    S.map.flyTo([lat,lon],13,{duration:1.2});
    L.marker([lat,lon],{icon:L.divIcon({className:"",
      html:`<div style="width:12px;height:12px;background:var(--pr);border-radius:50%;
        border:3px solid #fff;box-shadow:0 0 0 3px rgba(99,102,241,.3),0 2px 6px rgba(0,0,0,.3)"></div>`,
      iconSize:[12,12],iconAnchor:[6,6]})}).addTo(S.map).bindPopup("📍 Vous êtes ici");
    const j=await api(`/api/nearby?lat=${lat}&lon=${lon}&fuel=${S.fuel}&radius=25&limit=40`);
    toast(`${j.count||0} stations dans 25 km`);
    S.mk.clearLayers();const avg=S.nat?.avg;
    j.stations?.forEach(s=>{
      if(!s.lat||!s.lon||!s.prix[S.fuel])return;
      const p=s.prix[S.fuel],cl=pc(p.valeur,avg);
      const col=cl==="c"?"#22c55e":cl==="h"?"#ef4444":"#f59e0b";
      const ico=L.divIcon({className:"",
        html:`<div style="background:${col};color:#fff;padding:2px 6px;border-radius:16px;
          font-size:10px;font-weight:800;font-family:var(--mn);
          box-shadow:0 2px 6px rgba(0,0,0,.4);border:2px solid rgba(255,255,255,.2)">${p.valeur.toFixed(3)}</div>`,
        iconSize:[52,20],iconAnchor:[26,10]});
      const fuels=Object.entries(s.prix).map(([k,v])=>`<b>${FL[k]||k}</b>: ${v.valeur.toFixed(3)} €`).join("<br/>");
      S.mk.addLayer(L.marker([s.lat,s.lon],{icon:ico}).bindPopup(
        `<div style="display:flex;align-items:center;gap:6px;margin-bottom:4px">
          <img src="${logoUrl(s.brand)}" style="width:20px;height:20px;border-radius:4px;object-fit:contain;background:var(--bg2)"/>
          <b>${s.ville}</b></div>
         ${s.adresse}<br/><small>${s.cp} · ${s.brand} · ${s.distance_km} km</small>
         <hr style="margin:4px 0;border-color:var(--bd)"/>${fuels}`))
    });
  },()=>toast("Position impossible."),{enableHighAccuracy:true,timeout:10000});
}

// ── Selects ──
async function popSel(){
  const names=await api("/api/dept-names");Object.assign(S.dn,names);
  const ds=$("#f-dept");
  Object.entries(names).sort((a,b)=>a[1].localeCompare(b[1])).forEach(([c,n])=>{
    const o=document.createElement("option");o.value=c;o.textContent=`${n} (${c})`;ds.appendChild(o)});
  const br=await api(`/api/brands?fuel=${S.fuel}`);const bs=$("#f-brand");
  bs.innerHTML='<option value="">Enseigne</option>';
  Object.keys(br.brands).sort().forEach(b=>{
    const o=document.createElement("option");o.value=b;o.textContent=b;bs.appendChild(o)});
}

async function loadDepts(){
  const j=await api(`/api/departments?fuel=${S.fuel}`);
  S.dd=j.departments||{};S.nat=j.national||{};
  rGeo();updKPI(j.updated);if(S.dept)showDP(S.dept);
}

// ── Events ──
function setupEv(){
  $$(".fp").forEach(b=>b.addEventListener("click",()=>{
    $$(".fp").forEach(x=>x.classList.remove("active"));b.classList.add("active");
    S.fuel=b.dataset.fuel;S.page=0;refresh()}));
  let st;
  $("#f-q").addEventListener("input",e=>{clearTimeout(st);st=setTimeout(()=>{S.q=e.target.value.trim();S.page=0;loadSt()},350)});
  $("#f-dept").addEventListener("change",e=>{
    if(e.target.value){S.dept=e.target.value;S.page=0;showDP(e.target.value);loadSt();loadEvo();loadMk(e.target.value);
      S.geo.eachLayer(l=>{if(l.feature?.properties?.code===e.target.value)S.map.fitBounds(l.getBounds(),{padding:[30,30]})})}
    else clrDept()});
  $("#f-brand").addEventListener("change",e=>{S.brand=e.target.value;S.page=0;loadSt()});
  $("#f-sort").addEventListener("change",e=>{S.sort=e.target.value;S.page=0;loadSt()});
  $("#f-hw").addEventListener("change",e=>{S.noHw=e.target.checked;S.page=0;loadSt()});
  $$(".et").forEach(b=>b.addEventListener("click",()=>{$$(".et").forEach(x=>x.classList.remove("active"));b.classList.add("active");S.days=parseInt(b.dataset.d);loadEvo()}));
  $("#btn-theme").addEventListener("click",()=>{S.theme=S.theme==="dark"?"light":"dark";setTheme()});
  $("#btn-geo").addEventListener("click",geolocate);
  $("#btn-csv").addEventListener("click",()=>{let u=`/api/export?fuel=${S.fuel}`;if(S.dept)u+=`&dept=${S.dept}`;window.open(u);toast("Export CSV…")});
  $("#btn-fav").addEventListener("click",showFavs);
  $("#btn-cmp").addEventListener("click",showCompare);
  $("#btn-trip").addEventListener("click",showTrip);
  $("#btn-fs").addEventListener("click",()=>{$("#map-box").classList.toggle("fullscreen");S.map.invalidateSize()});
  $("#m-x").addEventListener("click",closeModal);
  $("#modal-bg").addEventListener("click",e=>{if(e.target===e.currentTarget)closeModal()});
  $("#dp-x").addEventListener("click",clrDept);
  document.addEventListener("keydown",e=>{if(e.key==="Escape"){closeModal();
    const mb=$("#map-box");if(mb&&mb.classList.contains("fullscreen")){mb.classList.remove("fullscreen");S.map.invalidateSize()}}});
  $$(".sb-l").forEach(a=>a.addEventListener("click",e=>{
    e.preventDefault();$$(".sb-l").forEach(x=>x.classList.remove("active"));a.classList.add("active");
    document.getElementById(a.dataset.s)?.scrollIntoView({behavior:"smooth"})}));
}

async function refresh(){await loadDepts();await Promise.all([loadSt(),loadEvo(),loadRank()]);if(S.dept)loadMk(S.dept)}

async function init(){
  setTheme();setupEv();saveFav();saveCmp();
  let ready=false;
  while(!ready){
    try{const s=await api("/api/status");ready=s.ready;
      if(ready)$("#ld-msg").textContent=`${s.stations.toLocaleString("fr-FR")} stations`}
    catch(e){}
    if(!ready){$("#ld-msg").textContent="Téléchargement…";await new Promise(r=>setTimeout(r,2000))}
  }
  await popSel();await initMap();initChart();await refresh();
  $("#loader").classList.add("done");
  toast(`✅ ${S.nat?.count?.toLocaleString("fr-FR")||""} stations chargées`);
}

document.addEventListener("DOMContentLoaded",init);