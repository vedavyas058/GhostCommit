const service=require('../cloud/service.cjs')
const {routed}=require('../cloud/models.cjs')
module.exports=service(routed(async(input,signal)=>{
 const {generate}=await import('../cloud/runtime.mjs')
 return generate(input,signal)
}))
