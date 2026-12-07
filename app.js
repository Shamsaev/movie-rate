import {connect,entries,user,writeEntry} from './cloud.js';
import {showCommunity} from './community.js';
const $ = id => document.getElementById(id);
const key = 'kadroteka.collection.v1';
const movieAPI = 'https://v3-cinemeta.strem.io';
const animeAPI = 'https://shikimori.one';
let library = [], tab = 'all', generation = 0, current;
function read(){
  const records = JSON.parse(localStorage.getItem(key) || '[]');
  if (!Array.isArray(records)) throw Error('format');
  return records;
}
function el(tag, text, cls){
  const node=document.createElement(tag);
  if(text!=null) node.textContent=text;
  if(cls) node.className=cls;
  return node;
}
function pic(item){
  const img=el('img');img.alt='';img.loading='lazy';
  if(item.poster) img.src=item.poster;
  img.onerror=()=>img.hidden=true;
  return img;
}
function normalize(value){return String(value||'').toLocaleLowerCase('ru').replaceAll('ё','е').trim()}
function releaseYear(item){return String(item.year||'').match(/\d{4}/)?.[0]||''}
function matchesTab(item,t){return t==='all'||(t==='plan'?item.planned:item.favorite)}
function render(){
  document.querySelectorAll('[data-tab]').forEach(b=>{
    const t=b.dataset.tab;
    b.querySelector('b').textContent=library.filter(f=>matchesTab(f,t)).length;
    if(t===tab)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');
  });
  $('heading').textContent=({all:'Все записи',plan:'Запланировано',fav:'Избранное'})[tab];
  const selected=$('year').value;
  const years=[...new Set(library.map(releaseYear).filter(Boolean))].sort((a,b)=>b-a);
  $('year').replaceChildren(new Option('Любой',''),...years.map(y=>new Option(y,y)));
  if(years.includes(selected)) $('year').value=selected;
  const y=$('year').value,t=$('type').value, q=normalize($('local').value);
  const low=$('min').value,high=$('max').value;
  $('toggle').classList.toggle('active',Boolean(y||t||low||high));
  const items=library.filter(f=>matchesTab(f,tab) && (!y||releaseYear(f)===y) && (!t||(f.type||'movie')===t)
    && normalize([f.title,f.original,f.alias,f.director].filter(Boolean).join(' ')).includes(q)
    && (!low||(f.score!=null&&f.score>=Number(low))) && (!high||(f.score!=null&&f.score<=Number(high)))).reverse();
  if($('sort').value==='score') items.sort((a,b)=>(b.score||0)-(a.score||0));
  if($('sort').value==='year') items.sort((a,b)=>Number(releaseYear(b))-Number(releaseYear(a)));
  if($('sort').value==='name') items.sort((a,b)=>a.title.localeCompare(b.title,'ru'));
  const grid=$('grid'); grid.replaceChildren();
  for(const item of items){
    const card=el('button',null,'card'),poster=el('span',null,'poster');
    poster.append(pic(item));if(item.score!=null)poster.append(el('b',item.score,'score'));
    card.append(poster,el('strong',item.title),el('span',[releaseYear(item),item.type==='anime'?'Аниме':'Фильм',item.favorite?'♥':''].filter(Boolean).join(' · '),'meta'));
    card.onclick=()=>edit(item);grid.append(card);
  }
  if(!items.length){
    const empty=el('div',null,'empty');
    const label=q||t||y||low||high?'Ничего не найдено':({all:'Библиотека пуста',plan:'Пока нет планов',fav:'Пока нет избранного'})[tab];
    empty.append(el('strong',q?'В этом списке совпадений нет':label));
    if(!library.length&&!q){
      const start=el('button','Найти первую запись');
      start.onclick=()=>{location.hash='search'};empty.append(start);
    }
    grid.append(empty);
  }
}
async function json(url,timeout=14000){
  const response=await fetch(url,{signal:AbortSignal.timeout(timeout)});
  if(!response.ok) throw Error(response.status);
  return response.json();
}
let searchTimer, searchId=0, catalogItems=[];
async function films(term,kind='movie',animation=false){
  const filter=animation?'genre=Animation&':'';
  const data=await json(movieAPI+'/catalog/'+kind+'/top/'+filter+'search='+encodeURIComponent(term)+'.json');
  return data.metas.filter(f=>/^tt\d+$/.test(f.id)).slice(0,20).map(f=>({
    type:animation?'anime':'movie',kind,id:f.id,title:f.name,year:f.releaseInfo,poster:f.poster,alias:term
  }));
}
async function anime(term){
  try{
    const rows=await json(animeAPI+'/api/animes?limit=16&search='+encodeURIComponent(term),4500);
    return rows.map(a=>({type:'anime',id:'shiki-'+a.id,title:a.russian||a.name,original:a.name,
      year:a.aired_on?.slice(0,4),poster:a.image?.original?new URL(a.image.original,animeAPI).href:''}));
  }catch{return films(term,'series',true)}
}
function drawResults(){
  const term=normalize($('remote').value);
  const known=new Set(),titles=new Set();
  for(const item of library){
    known.add(item.id);
    for(const name of [item.title,item.original].filter(Boolean))titles.add(normalize(name)+'|'+releaseYear(item));
  }
  const exact=f=>[f.title,f.original].some(n=>normalize(n)===term);
  const ranked=[...catalogItems].sort((a,b)=>Number(exact(b))-Number(exact(a)));
  const result=$('results');result.replaceChildren();
  for(const f of ranked){
    const names=[f.title,f.original].filter(Boolean).map(n=>normalize(n)+'|'+releaseYear(f));
    if(known.has(f.id)||names.some(n=>titles.has(n)))continue;
    known.add(f.id);names.forEach(n=>titles.add(n));
    const row=el('button',null,'result'),info=el('span');
    info.append(el('strong',f.title),el('span',[releaseYear(f),f.type==='anime'?'Аниме':'Фильм'].filter(Boolean).join(' · '),'meta'));
    row.append(pic(f),info);row.onclick=()=>edit(f);result.append(row);
  }
}
async function search(term,id){
  let pending=2,errors=0;
  $('status').textContent='Ищем в каталоге…';
  await Promise.all([films(term),anime(term)].map(async task=>{
    try{
      const data=await task;
      if(id!==searchId)return;
      catalogItems.push(...data);drawResults();
    }catch{errors++}
    finally{
      pending--;
      if(id===searchId&&!pending){
        $('status').textContent=errors===2?'Каталог недоступен. Нажмите Enter, чтобы повторить.':
          errors?'Часть каталога временно недоступна.':$('results').childElementCount?'':'Других совпадений нет';
      }
    }
  }));
}
function query(immediate=false){
  const term=$('remote').value.trim(),id=++searchId;
  $('notice').textContent='';clearTimeout(searchTimer);catalogItems=[];$('results').replaceChildren();$('status').textContent='';
  const ready=term.length>=2||(immediate&&term.length>0);
  $('catalog').hidden=!ready;
  if(ready)searchTimer=setTimeout(()=>search(term,id),immediate?0:450);
}
async function edit(source){
  const version=++generation,existing=library.find(f=>f.id===source.id);
  current={...source,...existing};
  const item=current;
  $('error').textContent='';$('modalTitle').textContent=item.title;
  function showPlot(){
    $('plot').textContent=item.description||'';
    $('synopsis').hidden=!item.description;
    $('modal').classList.toggle('hasPlot',Boolean(item.description));
  }
  showPlot();
  if(!$('modal').open)$('modal').showModal();
  $('rating').value=item.score??'';$('planned').checked=Boolean(item.planned);$('favorite').checked=Boolean(item.favorite);
  $('remove').hidden=!existing;
  $('save').textContent=existing?'Сохранить':'Добавить в библиотеку';
  const meta=el('span',null,'meta');
  function metadata(){meta.textContent=[releaseYear(item),item.director].filter(Boolean).join(' · ')}
  metadata();$('summary').replaceChildren(pic(item),meta);$('save').disabled=false;
  if(item.director!=null && item.description!==undefined)return;
  $('save').disabled=true;
  try{
    if(item.id.startsWith('shiki-')){
      const endpoint=animeAPI+'/api/animes/'+item.id.slice(6);
      const [details,credits]=await Promise.allSettled([json(endpoint),json(endpoint+'/roles')]);
      if(details.status==='fulfilled'){
        const raw=details.value.description_html||'';
        const plain=raw?new DOMParser().parseFromString(raw,'text/html').body.textContent:details.value.description;
        item.description=plain?.trim()||'';
      }
      const roles=credits.status==='fulfilled'?credits.value:[];
      item.director=roles.filter(r=>r.roles?.includes('Director')).map(r=>r.person?.russian||r.person?.name).filter(Boolean).join(', ');
    }else{
      const {meta:m}=await json(movieAPI+'/meta/'+(item.kind||'movie')+'/'+item.id+'.json');
      item.description=String(m.description||'').trim();item.director=[m.director||[]].flat().join(', ');item.year=m.year||item.year;
    }
    if(version===generation){metadata();showPlot()}
  }catch{if(version===generation)$('error').textContent='Не удалось загрузить режиссёра. Запись можно сохранить.'}
  finally{if(version===generation)$('save').disabled=false}
}
async function persist(item,remove=false){
  const update=list=>remove?list.filter(f=>f.id!==item.id):list.some(f=>f.id===item.id)?list.map(f=>f.id===item.id?item:f):[...list,item];
  $('save').disabled=true;$('remove').disabled=true;
  try{
    if(user){
      await writeEntry(item,remove);library=update(library);
    }else{
      const next=update(read());localStorage.setItem(key,JSON.stringify(next));library=next;
    }
    $('modal').close();render();drawResults();
    if(location.hash!=='#library')$('notice').textContent=user?'Добавлено в библиотеку':'Сохранено в этом браузере';
  }catch{$('error').textContent='Не удалось сохранить изменение. Попробуйте ещё раз.'}
  finally{$('save').disabled=false;$('remove').disabled=false}
}
$('editor').onsubmit=e=>{
  e.preventDefault();if($('save').disabled)return;
  const raw=$('rating').value.trim().replace(',','.'),value=raw?Number(raw):null;
  if(raw&&(!/^\d{1,2}(\.\d)?$/.test(raw)||value<1||value>10)){
    $('error').textContent='Введите оценку от 1 до 10 с точностью до десятых.';$('rating').focus();return;
  }
  const item={...current,score:value,planned:$('planned').checked,favorite:$('favorite').checked};
  persist(item);
};
$('remove').onclick=()=>persist(current,true);
$('lookup').onsubmit=e=>{e.preventDefault();query(true)};
$('remote').oninput=()=>query();
$('local').oninput=render;
$('librarySearch').onsubmit=e=>{e.preventDefault();render()};
function showScreen(){
  const page=location.hash.slice(1).split('/')[0]||'search';
  const social=['profile','activity','people'].includes(page),personal=page==='library';
  clearTimeout(searchTimer);searchId++;
  $('community').hidden=!social;$('lookup').hidden=personal||social;$('librarySearch').hidden=!personal;
  $('collection').hidden=!personal;$('catalog').hidden=true;
  $('pageTitle').textContent=({profile:'Профиль',people:'Люди',activity:'Активность',library:'Моя библиотека'})[page]||'Найти фильм';
  for(const [id,active] of [['libraryLink',personal],['searchLink',!personal&&!social],['activityLink',page==='activity'],['peopleLink',page==='people'],['profileLink',page==='profile']]){
    if(active)$(id).setAttribute('aria-current','page');else $(id).removeAttribute('aria-current');
  }
  $('notice').textContent='';
  if(social)showCommunity();else if(personal)render();else query();
}
window.addEventListener('hashchange',showScreen);

$('close').onclick=()=>$('modal').close();$('modal').onclose=()=>generation++;
for(const b of document.querySelectorAll('[data-tab]'))b.onclick=()=>{tab=b.dataset.tab;render()};
for(const id of ['min','max','type','year','sort'])$(id).oninput=render;
$('toggle').onclick=()=>{const f=$('filters');f.hidden=!f.hidden;$('toggle').setAttribute('aria-expanded',String(!f.hidden))};
$('reset').onclick=()=>{for(const id of ['type','year','min','max'])$(id).value='';render()};
async function init(){
  try{
    await connect();
    library=user?await entries():read();
    showScreen();
    if(!user)window.addEventListener('storage',e=>{if(e.key===key||e.key===null){library=read();render()}});
  }catch{
    $('notice').textContent='Не удалось загрузить библиотеку. Обновите страницу для повторной попытки.';
  }
}
init();
