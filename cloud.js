import { createClient } from '@supabase/supabase-js';

const url=import.meta.env.VITE_SUPABASE_URL;
const key=import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
export const db=url && key ? createClient(url,key,{auth:{flowType:'pkce'}}) : null;
export let user=null;
export async function connect(){
  if(!db)return;
  const {data,error}=await db.auth.getSession();
  if(error)throw error;
  user=data.session?.user??null;
  db.auth.onAuthStateChange((_event,session)=>{
    if((session?.user.id??null)!==(user?.id??null))location.reload();
  });
}
export async function login(){
  const {error}=await db.auth.signInWithOAuth({provider:'google',options:{redirectTo:location.origin+location.pathname}});
  if(error)throw error;
}
export async function entries(){
  const items=[];
  for(let offset=0;;offset+=200){
    const {data,error}=await db.from('entries').select('movie_id,item,score').eq('owner',user.id)
      .order('created_at').order('movie_id').range(offset,offset+199);
    if(error)throw error;
    for(const row of data)items.push({...row.item,id:row.movie_id,score:row.score});
    if(data.length<200)return items;
  }
}
export async function writeEntry(item,remove){
  const q=remove ? db.from('entries').delete().eq('owner',user.id).eq('movie_id',item.id) :
    db.from('entries').upsert({owner:user.id,movie_id:item.id,item,score:item.score??null},{onConflict:'owner,movie_id'});
  const {error}=await q;if(error)throw error;
}
export async function avatarData(file){
  if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>6*1024*1024)
    throw Error('Выберите PNG, JPEG или WebP до 6 МБ.');
  const bitmap=await createImageBitmap(file);
  const c=document.createElement('canvas');c.width=c.height=160;
  const side=Math.min(bitmap.width,bitmap.height);
  c.getContext('2d').drawImage(bitmap,(bitmap.width-side)/2,(bitmap.height-side)/2,side,side,0,0,160,160);
  bitmap.close();return c.toDataURL('image/webp',0.82);
}
