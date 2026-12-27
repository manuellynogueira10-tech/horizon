for (const [i,code] of sources.entries()){
 const info=await device.createShaderModule({code}).getCompilationInfo();
 for(const m of info.messages) if(m.type==='error')throw Error(i+' line '+m.lineNum+': '+m.message);
}
device.pushErrorScope('validation');
const d=device, size=[8,8], format='rgba8unorm';
function tex(pixel){
 const t=d.createTexture({size,format,usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST});
 const data=new Uint8Array(256);
 for(let i=0;i<64;i++)data.set(pixel(i),i*4);
 d.queue.writeTexture({texture:t},data,{bytesPerRow:32},size);
 return t.createView();
}
const scene=tex(i=>[i*53%256,i*27%256,i*13%256,255]);
const past=tex(i=>[130,110,90,255]), depth=tex(i=>[120,0,0,255]),blank=tex(i=>[0,0,0,0]);
const sampler=d.createSampler({magFilter:'linear',minFilter:'linear'});
const cache=new Map();
async function draw(code,vs,fs,resources){
 const key=code+fs;
 if(!cache.has(key)){
   const module=d.createShaderModule({code});
   cache.set(key,await d.createRenderPipelineAsync({layout:'auto',vertex:{module,entryPoint:vs},fragment:{module,entryPoint:fs,targets:[{format}]}}));
 }
 const pipeline=cache.get(key);
 const entries=resources.map((r,binding)=>{
   if(r instanceof Float32Array){
     const buffer=d.createBuffer({size:r.byteLength,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.UNIFORM});
     d.queue.writeBuffer(buffer,0,r);
     r={buffer};
   }
   return {binding,resource:r};
 });
 const group=d.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries});
 const target=d.createTexture({size,format,usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.COPY_SRC});
 const out=d.createBuffer({size:2048,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
 const cmd=d.createCommandEncoder();
 const pass=cmd.beginRenderPass({colorAttachments:[{view:target.createView(),loadOp:'clear',storeOp:'store',clearValue:[0,0,0,0]}]});
 pass.setPipeline(pipeline);pass.setBindGroup(0,group);pass.draw(3);pass.end();
 cmd.copyTextureToBuffer({texture:target},{buffer:out,bytesPerRow:256},size);
 d.queue.submit([cmd.finish()]);
 await out.mapAsync(GPUMapMode.READ);
 const bytes=new Uint8Array(out.getMappedRange()).filter((_,i)=>i%256<32);
 out.unmap();out.destroy();target.destroy();
 return bytes;
}
let checks=0;
function same(x,y,label){
 if(x.some((v,i)=>v!==y[i]))throw Error(label+' differs at '+x.findIndex((v,i)=>v!==y[i]));
 checks++;
}
for(const radius of [0,0.5,1,1.5,2,3,4.5,8,12])for(const x of [0,1]){
 const blur=code=>draw(code,'vs_main','fs_main',[scene,sampler,new Float32Array([8,8,x,1-x,radius,0,0,0])]);
 same(await blur(sources[2]),await blur(old[2]),'blur '+radius);
}
const u=new Float32Array(72);
u[0]=u[5]=u[10]=u[15]=1;
const taa=code=>draw(code,'vs_post','fs_taa',[scene,sampler,past,depth,u]);
for(const reset of [0,1])for(const offset of [0,.2,2]){
 u[18]=reset;u[12]=offset;
 same(await taa(sources[0]),await taa(old[0]),'taa '+reset+'/'+offset);
}
const current=await taa(old[0]);
u[18]=u[12]=0; u[15]=-1;
if((await taa(old[0])).every((v,i)=>v===current[i]))throw Error('fixture failed to expose ghosting');
same(await taa(sources[0]),current,'behind');
u[15]=0;
same(await taa(sources[0]),current,'zero');
u[15]=1;u[56]=1;
same(await taa(sources[0]),current,'warp at infinity');
u[56]=0;
const field=code=>draw(code,'vs_field','fs_field',[u,blank,depth]);
same(await field(sources[3]),await field(old[3]),'motion');
u[12]=200000;
same(await field(sources[3]),new Uint8Array(256).map((_,i)=>i%4===3?255:0),'half float overflow');
async function prepare(code,w,objects){
 const module=d.createShaderModule({code});
 const pipeline=await d.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'prepare_pass'}});
 const a=new Float32Array(88);
 a[0]=a[5]=a[10]=1;a[15]=w;a[12]=.125;
 new Int32Array(a.buffer).fill(8,20,24);
 const uniform=d.createBuffer({size:a.byteLength,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});
 d.queue.writeBuffer(uniform,0,a);
 const storage=format=>d.createTexture({size,format,usage:GPUTextureUsage.STORAGE_BINDING|GPUTextureUsage.COPY_SRC});
 const vectors=storage('rg32float');
 const resources={0:{buffer:uniform},2:scene,5:storage('r32float').createView(),6:vectors.createView(),
  9:{buffer:d.createBuffer({size:256,usage:GPUBufferUsage.STORAGE})},34:objects};
 const group=d.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:Object.entries(resources).map(([binding,resource])=>({binding:Number(binding),resource}))});
 const out=d.createBuffer({size:2048,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
 const cmd=d.createCommandEncoder(),pass=cmd.beginComputePass();
 pass.setPipeline(pipeline);pass.setBindGroup(0,group);pass.dispatchWorkgroups(1);pass.end();
 cmd.copyTextureToBuffer({texture:vectors},{buffer:out,bytesPerRow:256},size);
 d.queue.submit([cmd.finish()]);await out.mapAsync(GPUMapMode.READ);
 const values=new Float32Array(out.getMappedRange()).filter((_,i)=>i%64<16);
 out.unmap();out.destroy();
 return values;
}
for(const objects of [scene,blank])same(await prepare(sources[1],1,objects),await prepare(old[1],1,objects),'frame generation');
for(const w of [-1,0])same(await prepare(sources[1],w,blank),new Float32Array(128),'invalid projection');

const err=await d.popErrorScope();if(err)throw Error(err.message);
