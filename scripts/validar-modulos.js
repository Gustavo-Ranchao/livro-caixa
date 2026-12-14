const fs=require('fs');
const index=fs.readFileSync('index.html','utf8');
const renderer=fs.readFileSync('renderer.js','utf8');
const main=fs.readFileSync('main.js','utf8');
const views=[...index.matchAll(/class="top-module-btn"[^>]*data-view="([^"]+)"/g)].map(x=>x[1]);
const permitidos=(main.match(/const MODULOS_PERMITIDOS = new Set\(\[([\s\S]*?)\]\);/)||[])[1]||'';
const viewsRenderer=(renderer.match(/const VIEWS = \[([\s\S]*?)\];/)||[])[1]||'';
const integracao='assets/modulos/integracao-comercial.js';
const scripts=[...index.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m=>m[1]);
const pos=scripts.indexOf('renderer.js');
const faltas=[];
if(pos<0 || scripts.indexOf(integracao)<=pos)faltas.push('a integração comercial deve ser carregada após renderer.js');
const registro=fs.readFileSync(integracao,'utf8').match(/VIEWS\.push\(([^)]*)\)/)?.[1]||'';
const viewsRegistradas=viewsRenderer+','+registro;
for(const view of new Set(views)){
  if(!new RegExp(`['"]${view}['"]`).test(permitidos))faltas.push(`${view}: não permitido em main.js`);
  if(!new RegExp(`['"]${view}['"]`).test(viewsRegistradas))faltas.push(`${view}: ausente do registro de telas`);
}
if(faltas.length){console.error('Módulos sem integração completa:\n- '+faltas.join('\n- '));process.exit(1);}
console.log(`Integração dos módulos verificada: ${new Set(views).size} módulos.`);
