import {readFileSync,writeFileSync} from 'node:fs'
const target=name=>new URL(name,import.meta.url)
const read=name=>readFileSync(target(name),'utf8')
const js=['planner.mjs','store.mjs','app.mjs'].map(name=>read(name).replace(/^import .*$/gm,'').replace(/^export /gm,'')).join('\n')
const doc=read('index.html').replace('<link rel="stylesheet" href="./style.css">',()=>'<style>'+read('style.css')+'</style>').replace('<script type="module" src="./app.mjs"></script>',()=>'<script>\n(()=>{\n'+js+'\n})()\n</script>').replace('<script type="module" src="./agent.mjs"></script>','').replace('<section id="assistant"></section>','').replace(/<nav aria-label="Open Agentic Web">.*?<\/nav>/,'')
if(/<script[^>]+src=|stylesheet" href=/.test(doc))throw Error('External dependency remains')
new Function(js)
writeFileSync(target('LendKit.html'),doc)
