const route=require('../runner/route.cjs')
module.exports=route(async opts=>{
 const {Sandbox}=await import('@vercel/sandbox')
 return Sandbox.create(opts)
})
