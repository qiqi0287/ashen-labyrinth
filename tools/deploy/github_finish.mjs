import { readFile, writeFile } from 'node:fs/promises';
const token = JSON.parse(await readFile('D:/Temp/gh_token.json','utf8')).access_token;
const owner='qiqi0287', repo='ashen-labyrinth';
const headers={Authorization:'Bearer '+token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','User-Agent':'dsh-agent'};
async function api(method,url,body,allow=[]){ const r=await fetch('https://api.github.com'+url,{method,headers:{...headers,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined}); const t=await r.text(); let d=null; try{d=t?JSON.parse(t):null}catch{d=t}; if(!r.ok&&!allow.includes(r.status)) throw new Error(method+' '+url+' '+r.status+' '+JSON.stringify(d).slice(0,400)); return {status:r.status,data:d}; }
const commit='5bff33da1eb82a1826e4fd1820a18661e2a78b56';
try {
  const upd=await api('PATCH','/repos/'+owner+'/'+repo+'/git/refs/heads/main',{sha:commit,force:true});
  console.log('REF_UPDATED', upd.data.object.sha);
} catch(e) { console.log('REF_UPDATE_ERROR', e.message); }
let pages = await api('GET','/repos/'+owner+'/'+repo+'/pages',null,[404]);
if(pages.status===404){
  pages = await api('POST','/repos/'+owner+'/'+repo+'/pages',{build_type:'legacy',source:{branch:'main',path:'/'}});
  console.log('PAGES_ENABLED', pages.status, pages.data.html_url);
} else {
  console.log('PAGES_ALREADY', pages.data.html_url, pages.data.status);
}
for(let i=0;i<30;i++){
  await new Promise(r=>setTimeout(r,10000));
  const st=await api('GET','/repos/'+owner+'/'+repo+'/pages');
  console.log('PAGES_STATUS', i, st.data.status, st.data.html_url);
  if(st.data.status==='built') { console.log('PAGES_BUILT', st.data.html_url); break; }
}
