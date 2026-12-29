const respondError=(status,message)=>Object.assign(new Error(message),{publicStatus:status})

async function verify(token){
 const {client_id,client_secret}=JSON.parse(process.env.GHOSTCOMMIT_GITHUB||'{}')
 if(!client_id||!client_secret)throw respondError(503,'GitHub sign-in is unavailable.')
 const result=await fetch('https://api.github.com/applications/'+encodeURIComponent(client_id)+'/token',{
  method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),
  headers:{Authorization:'Basic '+Buffer.from(client_id+':'+client_secret).toString('base64'),Accept:'application/vnd.github+json','User-Agent':'GhostCommit','Content-Type':'application/json'},
  body:JSON.stringify({access_token:token})
 })
 if(result.status===404||result.status===422)throw respondError(401,'Your GitHub session expired. Sign in again.')
 if(!result.ok)throw respondError(503,'GitHub could not verify your session. Try again later.')
 const info=await result.json()
 if(info.app?.client_id!==client_id||!Number.isSafeInteger(info.user?.id))throw respondError(401,'Sign in with GitHub again.')
 return info.user.id
}

module.exports={respondError,verify}
