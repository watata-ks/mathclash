import { defineConfig, loadEnv } from 'vite'
import tailwind from '@tailwindcss/vite'
export default defineConfig(({mode})=>{
  const env=loadEnv(mode,import.meta.dirname,'')
  const target=env.MATHCLASH_SERVER || 'http://127.0.0.1:3001'
  return {plugins:[tailwind()],server:{proxy:{'/api':target,'/socket.io':{target,ws:true}}}}
})
