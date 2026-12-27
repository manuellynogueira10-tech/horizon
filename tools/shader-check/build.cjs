const fs=require('fs'), cp=require('child_process'), path=require('path');
// Run from the repository root with Node.js and Git.
const root = 'crates/horizon-client-render/src';
const dir = path.resolve(root);
const base = 'f10fd7f746e08e1fa77418bd53da95c54ac777f7';
const reference = f => cp.execFileSync('git', ['show', base + ':' + root + '/' + f], {encoding:'utf8'});
const encode = shaders => Buffer.from(JSON.stringify(shaders)).toString('base64');
const files=['world_post.wgsl','gfx/frame_gen/interpolation.wgsl','menu_blur.wgsl','gfx/motion_field.wgsl','gfx/frame_gen/motion.wgsl'];
const read=f=>fs.readFileSync(path.join(dir,f),'utf8');
const warp=read('gfx/world_warp.rs').split('const CALLS: &str = "')[1].split('";')[0]+
'fn horizon_shape_world_warp(p: vec3<f32>, a: vec4<f32>) -> vec3<f32>{return p;} fn horizon_shape_world_unwarp(p: vec3<f32>, a: vec4<f32>) -> vec3<f32>{return p;}';
const sources=files.map((f,i)=>read(f)+([0,1,4].includes(i)?warp:''));
const baseline=files.map((f,i)=>reference(f)+([0,1,4].includes(i)?warp:''));
const test=fs.readFileSync(path.join(__dirname,'compare.js'),'utf8');
const html=`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Horizon • Validação dos shaders</title>
<style>body{background:#101921;color:#e8f1fc;font:17px/1.6 system-ui;margin:10vh auto;max-width:700px;padding:24px}small{color:#6adac7;letter-spacing:.15em}h1{line-height:1.2}output{display:block;background:#1c3040;border-left:4px solid #6adac7;padding:22px;overflow-wrap:anywhere}button{background:#6adac7;padding:12px 18px;border:0;font-weight:700;border-radius:6px;cursor:pointer}</style>
<small>HORIZON / WEBGPU</small><h1>Validação dos shaders</h1>
<p>Este teste compara duas versões dos shaders incluídas neste arquivo. Usa texturas sintéticas de 8 × 8 pixels e a transformação de mundo padrão. Não mede FPS.</p>
<output id="status">Executando testes locais…</output>
<ul><li>18 comparações de desfoque horizontal e vertical</li><li>9 de suavização temporal, incluindo câmera invertida e histórico inválido</li><li>2 do campo de movimento</li><li>4 da preparação de quadros interpolados</li></ul>
<button onclick="location.reload()">Executar novamente</button>
<script>
const statusBox=document.querySelector("output");
const decode=s=>JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(s),c=>c.charCodeAt(0))));
const sources=decode('${encode(sources)}'),old=decode('${encode(baseline)}');
(async()=>{
const adapter=await navigator.gpu?.requestAdapter();
if(!adapter)throw Error("WebGPU indisponível. Abra em um navegador compatível com aceleração gráfica.");
const device=await adapter.requestDevice();
${test}
statusBox.textContent=checks+" de 33 comparações passaram. Os cinco módulos foram compilados.";
})().catch(e=>{statusBox.textContent="Falha • "+e.message;statusBox.style.borderColor="#f97"});
</script></html>`;
fs.writeFileSync('Teste-WebGPU.html',html);
