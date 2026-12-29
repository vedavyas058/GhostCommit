const service=require('../cloud/service.cjs')
module.exports=service(async(input,signal)=>{
 const {generate}=await import('../cloud/runtime.mjs')
 return generate(input,signal)
})
