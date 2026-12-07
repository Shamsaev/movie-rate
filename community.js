import {db,user,login,avatarData} from './cloud.js';

const root=document.getElementById('community');
const node=(tag,text,cls)=>{
  const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;
};
function button(label,fn){
  const b=node('button',label,'pill');b.type='button';b.onclick=fn;return b;
}
function memberLink(p){
  const a=node('a',null,'memberLink');a.href='#profile/'+encodeURIComponent(p.id);
  if(p.avatar){const img=node('img');img.src=p.avatar;img.alt='';a.append(img)}
  else a.append(node('span',p.name[0]||'•','initial'));
  a.append(node('strong',p.name));return a;
}
async function result(query){
  const {data,error}=await query;if(error)throw error;return data;
}
function profileEditor(p,box){
  const form=node('form',null,'profileForm'),name=node('input'),file=node('input');
  name.required=true;name.maxLength=60;name.value=p.name;file.type='file';file.accept='image/png,image/jpeg,image/webp';
  for(const [labelText,field] of [['Имя',name],['Новая аватарка',file]]){
    const label=node('label',labelText);label.append(field);form.append(label);
  }
  const save=node('button','Сохранить','pill'),msg=node('span');msg.role='status';
  form.append(save,button('Выйти',async()=>{try{const {error}=await db.auth.signOut();if(error)throw error}catch{msg.textContent='Не удалось выйти.'}}),msg);
  form.onsubmit=async e=>{
    e.preventDefault();save.disabled=true;
    try{
      const changes={name:name.value.trim()};if(!changes.name)throw Error('Введите имя.');
      if(file.files[0])changes.avatar=await avatarData(file.files[0]);
      await result(db.from('profiles').update(changes).eq('id',p.id).select('id').single());
      await showCommunity();
    }catch(err){msg.textContent=err.message||'Не удалось сохранить профиль.'}
    finally{save.disabled=false}
  };
  box.append(form);
}
function paged(box,fetchPage,renderRow,empty){
  const rows=node('div'),more=button('Показать ещё',load),note=node('p');
  let offset=0;box.append(rows,more,note);
  async function load(){
    more.disabled=true;note.textContent='';
    try{
      const items=await result(fetchPage(offset).range(offset,offset+20));
      for(const row of items.slice(0,20))rows.append(renderRow(row));
      offset+=Math.min(20,items.length);more.hidden=items.length<=20;
      if(!offset)note.textContent=empty;
    }catch{note.textContent='Не удалось загрузить данные.';more.textContent='Повторить';more.hidden=false}
    finally{more.disabled=false}
  }
  return load();
}
export async function showCommunity(){
  const route=location.hash.slice(1);
  const box=node('div');root.replaceChildren(box);
  if(!db){box.append(node('p','Для профилей и активности подключите Supabase по инструкции в README.'));return}
  try{
    if(route==='people'){
      await paged(box,()=>db.from('members').select('*').order('rated_count',{ascending:false}).order('id'),p=>{
        const row=node('div',null,'socialRow');row.append(memberLink(p),node('span','Оценено: '+p.rated_count));return row;
      },'Профилей пока нет.');return;
    }
    if(route==='activity'){
      await paged(box,()=>db.from('activity').select('id,title,event,score,happened_at,profiles(id,name,avatar)').order('id',{ascending:false}),r=>{
        const row=node('article',null,'socialRow');
        const action=r.event==='rated'?'Оценка '+r.score+' / 10':r.event==='added'?'Добавлено в библиотеку':'Оценка снята';
        const date=node('time',new Date(r.happened_at).toLocaleString('ru',{dateStyle:'short',timeStyle:'short'}));
        row.append(memberLink(r.profiles),node('span',r.title+' · '+action),date);return row;
      },'Пока никто не добавил фильмы.');return;
    }
    const id=route.startsWith('profile/')?route.slice(8):user?.id;
    if(!id){
      const err=node('p');box.append(button('Войти через Google',async()=>{try{await login()}catch{err.textContent='Не удалось начать вход через Google.'}}),err);return;
    }
    if(!/^[a-f0-9-]{36}$/i.test(id))throw Error();
    const p=await result(db.from('members').select('*').eq('id',id).single());
    const head=node('div',null,'socialRow');head.append(memberLink(p),node('span','Оценено: '+p.rated_count));box.append(head);
    if(user?.id===id)profileEditor(p,box);
    box.append(node('h2','Оценки'));
    await paged(box,()=>db.from('ratings').select('title,year,score,movie_id').eq('owner',id)
      .order('score',{ascending:false}).order('movie_id'),r=>{
      const row=node('div',null,'socialRow');row.append(node('strong',r.title),node('span',r.year||''),node('b',r.score+' / 10'));return row;
    },'Оценок пока нет.');
  }catch{box.append(node('p','Не удалось открыть профиль.'))}
}
