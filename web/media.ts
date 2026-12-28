import {createWorker} from 'tesseract.js'
export const token=document.querySelector<HTMLMetaElement>('meta[name=session]')!.content
export async function api(path:string,data?:any,method?:string){
  const headers:Record<string,string>={'x-ghost':token}
  const form=data instanceof FormData
  if(data&&!form)headers['Content-Type']='application/json'
  const res=await fetch('/api/'+path,{method:method||(data?'POST':'GET'),headers,body:form?data:data?JSON.stringify(data):undefined})
  if(!res.ok){
    const text=await res.text()
    let error:any
    try{error=JSON.parse(text).detail}catch{error=text}
    throw Error(typeof error==='string'?error:'Check your input and try again.')
  }
  return res.json()
}

export async function beginVoice(){
  if(!navigator.mediaDevices)throw Error('Open the local URL in Chrome or Edge for microphone access.')
  const stream=await navigator.mediaDevices.getUserMedia({audio:true})
  const context=new AudioContext()
  try{
    await context.resume()
    const pcm:number[]=[]
    const source=context.createMediaStreamSource(stream)
    const processor=context.createScriptProcessor(4096,1,1)
    processor.onaudioprocess=e=>{if(pcm.length<context.sampleRate*46)pcm.push(...e.inputBuffer.getChannelData(0))}
    source.connect(processor);processor.connect(context.destination)
    return async(save=true)=>{
      processor.disconnect();source.disconnect();stream.getTracks().forEach(track=>track.stop())
      const ratio=context.sampleRate/16000
      await context.close()
      if(!save)return ''
      const samples=new Int16Array(Math.floor(pcm.length/ratio))
      for(let i=0;i<samples.length;i++){
        let a=Math.round(i*ratio),b=Math.round((i+1)*ratio),avg=0
        for(let j=a;j<b;j++)avg+=pcm[j]/(b-a)
        samples[i]=Math.round(Math.max(-1,Math.min(1,avg))*32767)
      }
      const body=new FormData()
      body.append('file',new Blob([samples.buffer]),'voice.pcm')
      const out=await api('voice',body)
      if(!out.text)throw Error('No words detected. Speak closer to the microphone or type your report.')
      return out.text as string
    }
  }catch(err){stream.getTracks().forEach(t=>t.stop());await context.close();throw err}
}
export type Frame={time:string,url:string,text:string}
export async function readClip(file:File,progress:(msg:string)=>void):Promise<Frame[]>{
  if(file.size>250*1024*1024)throw Error('Choose a clip under 250 MB.')
  const video=document.createElement('video')
  const url=URL.createObjectURL(file)
  let worker:Awaited<ReturnType<typeof createWorker>>|undefined
  try{
    video.muted=true;video.preload='auto'
    await new Promise<void>((done,fail)=>{
      video.onloadeddata=()=>done()
      video.onerror=()=>fail(Error('Could not decode the recording. Try MP4 or WebM.'))
      video.src=url
    })
    if(!Number.isFinite(video.duration)||video.duration<=0)throw Error('Choose a recording with a readable duration.')
    const c=document.createElement('canvas')
    const factor=Math.min(1280/video.videoWidth,850/video.videoHeight,2)
    c.width=Math.round(video.videoWidth*factor); c.height=Math.round(video.videoHeight*factor)
    const ctx=c.getContext('2d')!
    const root=location.origin+'/assets'
    worker=await createWorker('eng',1,{workerPath:root+'/worker.min.js',langPath:root,corePath:root,workerBlobURL:false,cacheMethod:'none',gzip:true})
    const frames:Frame[]=[]
    for(let i=0;i<4;i++){
      progress('Reading frame '+(i+1)+' of 4')
      const t=video.duration*[.06,.36,.68,.94][i]
      await new Promise<void>((done,fail)=>{
        const timer=setTimeout(()=>fail(Error('Seeking through video failed. Try a shorter clip.')),12000)
        video.onseeked=()=>{clearTimeout(timer);done()}
        video.currentTime=t
      })
      ctx.drawImage(video,0,0,c.width,c.height)
      const {data}=await worker.recognize(c)
      frames.push({time:t.toFixed(1)+'s',url:c.toDataURL('image/jpeg',.55),text:data.text.replace(/\s+/g,' ').trim().slice(0,750)})
    }
    return frames
  }finally{
    if(worker)await worker.terminate()
    video.removeAttribute('src');video.load();URL.revokeObjectURL(url)
  }
}
