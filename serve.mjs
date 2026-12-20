import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {extname,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
const mime={'.html':'text/html','.mjs':'text/javascript','.js':'text/javascript','.json':'application/json','.css':'text/css','.svg':'image/svg+xml','.wasm':'application/wasm'}
export function serve(){return createServer(async (req,res)=>{
 const path=req.url.split('?')[0].slice(1)||'index.html'
 if(!/^(?:runtime\/[\w/.-]+|index\.html|style\.css|app\.mjs|local\.mjs|agent\.mjs|chat\.mjs|providers\.mjs|verify-plans\.mjs|planner\.mjs|store\.mjs|site-actions\.js|agent-manifest\.json|links\.json|lendkit\.network\.json)$/.test(path)||path.includes('..')){res.writeHead(404);res.end();return}
 try{
  const buf=await readFile(new URL(path,import.meta.url))
  res.writeHead(200,{'Content-Type':mime[extname(path)]||'application/octet-stream','Access-Control-Allow-Origin':'*','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'})
  res.end(buf)
 }catch{res.writeHead(404);res.end()}
})}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const s=serve().listen(4816,'127.0.0.1',()=>console.log('http://127.0.0.1:4816/'))
 if(process.argv.includes('--temporary'))setTimeout(()=>s.close(),420000)
}
