import {defineConfig,loadEnv} from 'vite'
export default defineConfig(({mode})=>{
 const env=loadEnv(mode,process.cwd(),'')
 const target=process.env.BACKEND_URL||env.BACKEND_URL||'http://127.0.0.1:8000'
 const proxy=Object.fromEntries(['/api','/openapi.json'].map(path=>[path,{target,changeOrigin:true,proxyTimeout:180000,timeout:180000}]))
 return {server:{proxy,strictPort:true,watch:{ignored:['**/.runtime/**','**/verification/**']}},preview:{proxy}}
})
