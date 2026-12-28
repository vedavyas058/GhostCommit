// Sign-in on the Render mirror continues on the canonical Vercel origin.
declare const AUTH_SITE:string
export const site=AUTH_SITE
export function beginLogin(){location.assign(site+'/api/github')}
export async function session(data:Record<string,string>){
 if(location.origin!==site)throw Error('Sign in from '+site)
 const res=await fetch('/api/github',{method:'POST',cache:'no-store',credentials:'same-origin',redirect:'error',
   headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
 const out=await res.json()
 if(!res.ok)throw Error(out.error||'Could not reach the sign-in service.')
 return out
}
export function pending(){
 const q=new URLSearchParams(location.search)
 if(!['code','error','auth','installed','installation_id'].some(k=>q.has(k)))return null
 history.replaceState(null,'',location.pathname)
 if(q.get('auth')==='setup')return {error:'GitHub login is waiting for the app owner to complete registration. A token is still available as a fallback.'}
 if(q.has('error'))return {error:'GitHub sign-in was cancelled or declined. You can retry.'}
 if(q.has('installed')||q.has('installation_id'))return {installed:true}
 return {code:q.get('code')||'',state:q.get('state')||''}
}
