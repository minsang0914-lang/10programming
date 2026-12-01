import { GIFEncoder, applyPalette, quantize } from "../vendor/gifenc.esm.js";

const $ = (s) => document.querySelector(s);
const input = $("#file-input"), drop = $("#drop"), welcome = $("#welcome"), workspace = $("#workspace");
const grid = $("#frame-grid"), toolsEl = $("#tool-grid"), settingsEl = $("#tool-settings"), toastEl = $("#toast");
const tools = [
  ["resize","↔","크기 조절"],["crop","▣","자르기"],["downsize","⇩","용량 줄이기"],
  ["format","⇄","형식 변환"],["rotate","⤾","회전"],["optimize","✦","최적화"],
  ["reverse","⇋","역재생"],["speed","◷","속도"],["cut","✂","구간 자르기"],
];
let file = null, frames = [], width = 0, height = 0, outputBlob = null, outputExt = "gif", resizeTouched = false, locked = true, framePage = 0;
let toastTimer;

function toast(msg){toastEl.textContent=msg;toastEl.classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>toastEl.classList.remove("show"),4000)}
function bytes(n){return n<1024?`${n} B`:n<1048576?`${(n/1024).toFixed(1)} KB`:`${(n/1048576).toFixed(2)} MB`}
function copyFrame(data,w=width,h=height,delay=100){return {data:new Uint8ClampedArray(data),width:w,height:h,delay}}
function safeName(s){return String(s||"animation.gif").replace(/[<>:"/\\|?*\u0000-\u001f]/g,"_").trim()||"animation.gif"}
function baseName(s){return s.replace(/\.[^.]+$/,"")}

async function decodeGif(f){
  if(!("ImageDecoder" in window)) throw new Error("이 브라우저에서 GIF 프레임 읽기를 지원하지 않습니다. 최신 Chrome 또는 Edge에서 다시 열어 주세요.");
  const decoder=new ImageDecoder({data:await f.arrayBuffer(),type:"image/gif"});
  await decoder.tracks.ready;
  const track=decoder.tracks.selectedTrack, count=track?.frameCount||0;
  if(!count) throw new Error("GIF 프레임을 읽지 못했습니다.");
  if(count>900) throw new Error("프레임이 900개를 넘습니다. 더 짧은 GIF를 선택해 주세요.");
  const result=[];
  for(let i=0;i<count;i++){
    const {image}=await decoder.decode({frameIndex:i});
    const c=document.createElement("canvas");c.width=image.displayWidth;c.height=image.displayHeight;
    const ctx=c.getContext("2d",{willReadFrequently:true});ctx.drawImage(image,0,0);
    const id=ctx.getImageData(0,0,c.width,c.height);result.push(copyFrame(id.data,c.width,c.height,Math.max(20,Math.round((image.duration||100000)/1000))));
    image.close();
  }
  const first=await decoder.decode({frameIndex:0});width=first.image.displayWidth;height=first.image.displayHeight;first.image.close();decoder.close();
  return result;
}

async function loadFile(f){
  if(!f||(!f.type.includes("gif")&&!/\.gif$/i.test(f.name))){toast("GIF 파일을 선택해 주세요.");return}
  drop.classList.add("busy");
  try{file=f;frames=await decodeGif(f);framePage=0;resizeTouched=false;locked=true;outputBlob=null;outputExt="gif";welcome.hidden=true;workspace.hidden=false;$("#save-name").value=safeName(f.name);$("#file-info").innerHTML=`<strong>${escapeHtml(f.name)}</strong><span>${width} × ${height} px · ${frames.length} 프레임 · ${bytes(f.size)}</span>`;drawFrames();showTools();toast("GIF를 불러왔습니다.")}
  catch(e){console.error(e);toast(e.message||"GIF를 불러오지 못했습니다.")}
  finally{drop.classList.remove("busy")}
}
function escapeHtml(s){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c]))}
input.addEventListener("change",()=>{if(input.files?.[0])loadFile(input.files[0]);input.value=""});
$("#replace-btn").addEventListener("click",()=>input.click());
drop.addEventListener("click",e=>{if(!e.target.closest("label"))input.click()});
for(const ev of ["dragenter","dragover"])drop.addEventListener(ev,e=>{e.preventDefault();drop.classList.add("dragging")});
for(const ev of ["dragleave","drop"])drop.addEventListener(ev,e=>{e.preventDefault();drop.classList.remove("dragging")});
drop.addEventListener("drop",e=>loadFile(e.dataTransfer.files[0]));
window.addEventListener("dragover",e=>e.preventDefault());window.addEventListener("drop",e=>{if(!drop.contains(e.target))e.preventDefault()});

function drawFrames(){
  document.querySelector(".frame-pager")?.remove();grid.replaceChildren();const pageSize=Math.max(5,Math.min(25,(getComputedStyle(grid).gridTemplateColumns.match(/\S+/g)||[]).length*5)),start=framePage*pageSize,show=Math.min(pageSize,frames.length-start);grid.style.setProperty("--cols",Math.min(5,pageSize/5));
  for(let i=start;i<start+show;i++){const f=frames[i],card=document.createElement("div");card.className="frame-card";const c=document.createElement("canvas");c.width=f.width;c.height=f.height;c.getContext("2d").putImageData(new ImageData(f.data,f.width,f.height),0,0);card.append(c);const label=document.createElement("span");label.textContent=`프레임 ${i+1}`;card.append(label);grid.append(card)}
  if(frames.length>pageSize){const pager=document.createElement("div");pager.className="frame-pager";pager.innerHTML=`<button ${framePage===0?"disabled":""} data-page="-1">이전</button><span>${framePage+1} / ${Math.ceil(frames.length/pageSize)} 페이지</span><button ${start+pageSize>=frames.length?"disabled":""} data-page="1">다음</button>`;pager.querySelectorAll("button").forEach(b=>b.onclick=()=>{framePage+=Number(b.dataset.page);drawFrames()});grid.after(pager)}else{document.querySelector(".frame-pager")?.remove()}
}
function showTools(){settingsEl.hidden=true;settingsEl.replaceChildren();toolsEl.hidden=false;toolsEl.innerHTML=tools.map(([id,icon,label])=>`<button class="tool-button" data-tool="${id}"><span class="tool-icon">${icon}</span>${label}</button>`).join("");toolsEl.querySelectorAll("button").forEach(b=>b.onclick=()=>openTool(b.dataset.tool))}
function field(label,html){return `<div class="setting"><div class="setting-title">${label}</div>${html}</div>`}
function slider(label,id,min,max,val,step=1){return field(`${label}<output id="${id}-out">${val}</output>`,`<input id="${id}" type="range" min="${min}" max="${max}" step="${step}" value="${val}"><div class="range-meta"><span>${min}</span><span>${max}</span></div>`)}
function select(id,items){return `<select id="${id}">${items.map(([v,l])=>`<option value="${v}">${l}</option>`).join("")}</select>`}
function toolForm(id){
 const pct=Math.round(100), minX=Math.max(1,Math.round(width*.05)),maxX=Math.max(2,Math.round(width*3)),minY=Math.max(1,Math.round(height*.05)),maxY=Math.max(2,Math.round(height*3));
 if(id==="resize")return `<div class="setting-row"><div class="setting"><label for="rx">X축 <output id="rx-out">${width}</output> px</label><input id="rx" type="range" min="${minX}" max="${maxX}" value="${width}"></div><div class="setting"><label for="ry">Y축 <output id="ry-out">${height}</output> px</label><input id="ry" type="range" min="${minY}" max="${maxY}" value="${height}"></div></div><div class="lock-row"><button class="lock-button" id="lock" title="비율 고정">🔒</button></div><div class="setting"><label for="resize-width">가로 직접 입력</label><input id="resize-width" type="number" min="${minX}" max="${maxX}" value="${width}"></div><div class="setting"><label for="resize-height">세로 직접 입력</label><input id="resize-height" type="number" min="${minY}" max="${maxY}" value="${height}"></div><p class="range-meta">원본 ${width} × ${height} → <b id="resize-preview">${width} × ${height} px</b></p>`;
 if(id==="crop")return `<div class="crop-preview"><canvas id="crop-sample"></canvas></div>${field("비율",select("crop-ratio",[["free","자유 비율"],["1:1","1:1 정사각형"],["4:3","4:3"],["16:9","16:9"],["original","원본 비율"]]))}<div class="setting-row"><div class="setting"><label for="crop-x">왼쪽 X</label><input id="crop-x" type="number" min="0" max="${width-1}" value="0"></div><div class="setting"><label for="crop-y">위쪽 Y</label><input id="crop-y" type="number" min="0" max="${height-1}" value="0"></div></div><div class="setting-row"><div class="setting"><label for="crop-w">자르기 너비</label><input id="crop-w" type="number" min="1" max="${width}" value="${width}"></div><div class="setting"><label for="crop-h">자르기 높이</label><input id="crop-h" type="number" min="1" max="${height}" value="${height}"></div></div>${field("화면 채우기 방식",select("crop-fill",[["contain","빈 공간을 단색으로 채우기"],["cover","이미지를 확대해 빈 공간 없애기"]]))}${field("배경색",'<input id="crop-bg" type="color" value="#ffffff">')}`;
 if(id==="downsize")return `${field("적용할 용량 줄이기 방법",'<label class="checkline"><input type="checkbox" id="ds-size" checked> 크기 축소 (75%)</label><label class="checkline"><input type="checkbox" id="ds-frames"> 프레임 수 줄이기 (절반)</label><label class="checkline"><input type="checkbox" id="ds-colors"> 색상 수 줄이기 (64색)</label>')}<p class="range-meta">예상 용량 <b id="size-estimate">계산 중</b> (현재 ${bytes(estimateSize())})</p>`;
 if(id==="format")return field("저장 형식",select("format-type",[["jpg","JPG 이미지 (첫 프레임)"],["mp4","MP4 동영상"]]))+'<p class="range-meta">JPG는 첫 프레임을 저장합니다. MP4는 브라우저가 MP4 녹화를 지원할 때 사용할 수 있습니다.</p>';
 if(id==="rotate")return `${field("회전",'<div class="setting-row"><button class="back-button" data-rotate="90">90°</button><button class="back-button" data-rotate="180">180°</button><button class="back-button" data-rotate="270">270°</button></div>')}<div class="setting-row"><button class="back-button" data-flip="h">↔ 좌우 뒤집기</button><button class="back-button" data-flip="v">↕ 상하 뒤집기</button></div><p class="range-meta">선택한 회전/뒤집기는 파란색으로 표시됩니다.</p>`;
 if(id==="optimize")return `${field("색상 수",select("opt-colors",[["256","256색 · 최고 품질"],["192","192색"],["128","128색"],["64","64색 · 작은 용량"]]))}<p class="range-meta">프레임을 다시 인코딩해 GIF 용량을 최적화합니다.</p>`;
 if(id==="reverse")return '<p class="range-meta">애니메이션 프레임 순서를 반대로 재생합니다.</p>';
 if(id==="speed")return `${slider("재생 배속","speed-range",.1,10,1,.1)}<div class="setting"><label for="speed-number">배속 직접 입력 (최대 10배)</label><input id="speed-number" type="number" min="0.1" max="10" step="0.1" value="1"></div>`;
 if(id==="cut")return `<p class="range-meta">프레임 번호 범위를 입력해 해당 구간만 남깁니다. 총 ${frames.length} 프레임입니다.</p><div class="setting-row"><div class="setting"><label for="cut-start">시작 프레임</label><input id="cut-start" type="number" min="1" max="${frames.length}" value="1"></div><div class="setting"><label for="cut-end">끝 프레임</label><input id="cut-end" type="number" min="1" max="${frames.length}" value="${frames.length}"></div></div>`;
 return "";
}
function estimateSize(){return Math.round(frames.reduce((n,f)=>n+f.data.length,0)*.22)}

function connectToolControls(id){
 if(id==="resize"){
  const rx=$("#rx"),ry=$("#ry"),iw=$("#resize-width"),ih=$("#resize-height");
  function update(axis,source){let x=Number(rx.value),y=Number(ry.value);if(locked){if(axis==="x")y=Math.round(x*height/width);else x=Math.round(y*width/height);x=Math.max(Number(rx.min),Math.min(Number(rx.max),x));y=Math.max(Number(ry.min),Math.min(Number(ry.max),y));rx.value=x;ry.value=y}iw.value=x;ih.value=y;$("#rx-out").value=x;$("#ry-out").value=y;$("#resize-preview").textContent=`${x} × ${y} px`;resizeTouched=true}
  rx.oninput=()=>update("x");ry.oninput=()=>update("y");iw.oninput=()=>{rx.value=clamp(Number(iw.value),Number(rx.min),Number(rx.max));update("x")};ih.oninput=()=>{ry.value=clamp(Number(ih.value),Number(ry.min),Number(ry.max));update("y")};
  $("#lock").onclick=e=>{locked=!locked;e.currentTarget.textContent=locked?"🔒":"🔓";e.currentTarget.style.background=locked?"#eaf4ff":"#fff"};
 }
 if(id==="crop"){
  const canvas=$("#crop-sample"),f=frames[0];canvas.width=f.width;canvas.height=f.height;canvas.getContext("2d").putImageData(new ImageData(f.data,f.width,f.height),0,0);
  const ratio=$("#crop-ratio"),cropX=$("#crop-x"),cropY=$("#crop-y"),cropW=$("#crop-w"),cropH=$("#crop-h");
  function preview(){let x=clamp(+cropX.value,0,width-1),y=clamp(+cropY.value,0,height-1),w=clamp(+cropW.value,1,width-x),h=clamp(+cropH.value,1,height-y),r=ratio.value;if(r!=="free"){let a=r==="original"?width/height:r.split(":").reduce((m,v,i)=>i===0?Number(v):m/Number(v),0);if(w/h>a)w=Math.floor(h*a);else h=Math.floor(w/a);cropW.value=w;cropH.value=h}const cctx=canvas.getContext("2d");cctx.putImageData(new ImageData(f.data,f.width,f.height),0,0);cctx.save();cctx.fillStyle="rgba(30,112,190,.22)";cctx.fillRect(0,0,width,height);cctx.clearRect(x,y,w,h);cctx.restore();cctx.strokeStyle="#2374c7";cctx.lineWidth=Math.max(2,width/250);cctx.strokeRect(x,y,w,h)}
  [ratio,cropX,cropY,cropW,cropH].forEach(el=>el.addEventListener("input",preview));preview();
 }
 if(id==="downsize"){$("#ds-size").onchange=updateEstimate;$("#ds-frames").onchange=updateEstimate;$("#ds-colors").onchange=updateEstimate;updateEstimate()}
 if(id==="speed"){$("#speed-range").oninput=()=>{$("#speed-range-out").value=`${$("#speed-range").value}×`;$ ("#speed-number").value=$("#speed-range").value};$("#speed-number").oninput=()=>{$("#speed-number").value=clamp(+$ ("#speed-number").value,.1,10);$("#speed-range").value=$("#speed-number").value}}
 if(id==="rotate")settingsEl.querySelectorAll("[data-rotate],[data-flip]").forEach(b=>b.onclick=()=>{b.classList.toggle("selected");b.style.background=b.classList.contains("selected")?"#2374c7":"";b.style.color=b.classList.contains("selected")?"white":""});
}
function updateEstimate(){let factor=1;if($("#ds-size").checked)factor*=.65;if($("#ds-frames").checked)factor*=.5;if($("#ds-colors").checked)factor*=.7;$("#size-estimate").textContent=bytes(Math.round(estimateSize()*factor))}
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
// Wire settings after the form is present.
function openTool(id){toolsEl.hidden=true;settingsEl.hidden=false;settingsEl.innerHTML=`<h3>${tools.find(t=>t[0]===id)?.[2]}</h3>${toolForm(id)}<div class="tool-actions"><button class="back-button" id="back">뒤로</button><button class="go-button" id="go">실행</button></div>`;$("#back").onclick=showTools;$("#go").onclick=()=>runTool(id);connectToolControls(id)}

function canvasFrame(frame,w,h,draw){const c=document.createElement("canvas");c.width=w;c.height=h;const ctx=c.getContext("2d",{willReadFrequently:true});draw(ctx,c);return copyFrame(ctx.getImageData(0,0,w,h).data,w,h,frame.delay)}
async function runTool(id){const btn=$("#go");btn.disabled=true;btn.textContent="처리 중…";try{
 if(id==="resize"){const w=clamp(+$("#resize-width").value,1,Math.max(2,width*3)|0),h=clamp(+$("#resize-height").value,1,Math.max(2,height*3)|0);frames=frames.map(f=>canvasFrame(f,w,h,(ctx)=>{ctx.drawImage(frameCanvas(f),0,0,w,h)}));width=w;height=h;resizeTouched=true}
 if(id==="crop"){const x=clamp(+$ ("#crop-x").value,0,width-1),y=clamp(+$ ("#crop-y").value,0,height-1),w=clamp(+$ ("#crop-w").value,1,width-x),h=clamp(+$ ("#crop-h").value,1,height-y),ratio=$("#crop-ratio").value,fill=$("#crop-fill").value,bg=$("#crop-bg").value;let ow=w,oh=h;if(ratio!=="free"){const a=ratio==="original"?width/height:ratio.split(":").reduce((m,v,i)=>i?m/Number(v):Number(v),0);if(ow/oh>a)ow=Math.round(oh*a);else oh=Math.round(ow/a)}frames=frames.map(f=>canvasFrame(f,ow,oh,ctx=>{ctx.fillStyle=bg;ctx.fillRect(0,0,ow,oh);const src=frameCanvas(f),s=fill==="contain"?Math.min(ow/w,oh/h):Math.max(ow/w,oh/h),dw=w*s,dh=h*s;ctx.drawImage(src,x,y,w,h,(ow-dw)/2,(oh-dh)/2,dw,dh)}));width=ow;height=oh}
 if(id==="downsize"){if($("#ds-size").checked){width=Math.max(2,Math.round(width*.75));height=Math.max(2,Math.round(height*.75));frames=frames.map(f=>canvasFrame(f,width,height,ctx=>ctx.drawImage(frameCanvas(f),0,0,width,height)))}if($("#ds-frames").checked)frames=frames.filter((_,i)=>i%2===0);if($("#ds-colors").checked)frames=await recolorFrames(frames,64)}
 if(id==="format"){const type=$("#format-type").value;if(type==="jpg"){const f=frames[0],c=frameCanvas(f);outputBlob=await new Promise(resolve=>c.toBlob(resolve,"image/jpeg",.92));outputExt="jpg";$("#save-name").value=safeName(baseName(file.name)+".jpg");toast("첫 프레임을 JPG로 변환했습니다.","ok");showTools();return}outputBlob=await encodeMp4();outputExt="mp4";$("#save-name").value=safeName(baseName(file.name)+".mp4");toast("MP4로 변환했습니다.","ok");showTools();return}
 if(id==="rotate"){const selected=[...settingsEl.querySelectorAll("[data-rotate].selected")].map(b=>+b.dataset.rotate);let rotation=selected.at(-1)||0;const flipH=!!settingsEl.querySelector('[data-flip="h"].selected'),flipV=!!settingsEl.querySelector('[data-flip="v"].selected');if(rotation%180){[width,height]=[height,width]}frames=frames.map(f=>canvasFrame(f,width,height,ctx=>{ctx.translate(width/2,height/2);ctx.rotate(rotation*Math.PI/180);ctx.scale(flipH?-1:1,flipV?-1:1);ctx.drawImage(frameCanvas(f),-f.width/2,-f.height/2)}))}
 if(id==="optimize")frames=await recolorFrames(frames,+$("#opt-colors").value);
 if(id==="reverse")frames.reverse();
 if(id==="speed"){const speed=clamp(+$ ("#speed-number").value,.1,10),stride=Math.max(1,Math.ceil(speed/5));frames=frames.filter((_,i)=>i%stride===0).map(f=>({...f,delay:Math.max(20,Math.round(f.delay*stride/speed/10)*10)}))}
 if(id==="cut"){let a=clamp(+$ ("#cut-start").value,1,frames.length),b=clamp(+$ ("#cut-end").value,a,frames.length);frames=frames.slice(a-1,b)}
 outputBlob=null;outputExt="gif";framePage=0;$("#save-name").value=safeName((resizeTouched?"Resized_":"")+baseName(file.name)+".gif");drawFrames();$("#file-info").innerHTML=`<strong>${escapeHtml(file.name)}</strong><span>${width} × ${height} px · ${frames.length} 프레임 · ${bytes(estimateSize())} 예상</span>`;showTools();toast("편집 내용을 적용했습니다.","ok");
 }catch(e){console.error(e);toast(e.message||"작업 중 오류가 발생했습니다.")}finally{btn.disabled=false;btn.textContent="실행"}}
function frameCanvas(f){const c=document.createElement("canvas");c.width=f.width;c.height=f.height;c.getContext("2d").putImageData(new ImageData(f.data,f.width,f.height),0,0);return c}
async function recolorFrames(list,count){const out=[];for(const f of list){const palette=quantize(f.data,count,{format:"rgb565"}),index=applyPalette(f.data,palette,"rgb565");
 const rgb=new Uint8ClampedArray(f.data.length);for(let p=0;p<index.length;p++){const c=palette[index[p]]||[0,0,0];rgb[p*4]=c[0];rgb[p*4+1]=c[1];rgb[p*4+2]=c[2];rgb[p*4+3]=f.data[p*4+3]}out.push(copyFrame(rgb,f.width,f.height,f.delay));void enc}return out}
async function encodeGif(){const enc=GIFEncoder({initialCapacity:Math.min(width*height*frames.length,8*1024*1024)});for(const f of frames){const palette=quantize(f.data,256,{format:"rgba4444",oneBitAlpha:127}),index=applyPalette(f.data,palette,"rgba4444"),transparentIndex=Math.max(0,palette.findIndex(color=>(color[3]??255)<128));enc.writeFrame(index,f.width,f.height,{palette,delay:f.delay,repeat:0,dispose:2,transparent:transparentIndex>=0,transparentIndex})}enc.finish();return new Blob([enc.bytes()],{type:"image/gif"})}
async function encodeMp4(){if(!window.MediaRecorder||!MediaRecorder.isTypeSupported("video/mp4"))throw new Error("현재 브라우저는 MP4 저장을 지원하지 않습니다. JPG 변환 또는 GIF 저장을 선택해 주세요.");const c=document.createElement("canvas");c.width=width;c.height=height;const ctx=c.getContext("2d"),stream=c.captureStream(30),rec=new MediaRecorder(stream,{mimeType:"video/mp4"}),parts=[];rec.ondataavailable=e=>e.data.size&&parts.push(e.data);const done=new Promise((resolve,reject)=>{rec.onstop=()=>resolve(new Blob(parts,{type:"video/mp4"}));rec.onerror=()=>reject(new Error("MP4 녹화에 실패했습니다."))});rec.start();for(const f of frames){ctx.putImageData(new ImageData(f.data,f.width,f.height),0,0);await new Promise(r=>setTimeout(r,f.delay))}rec.stop();return done}

$("#save-btn").addEventListener("click",async()=>{try{const blob=outputBlob||await encodeGif(),name=safeName($("#save-name").value||file.name);if(typeof showSaveFilePicker==="function"){try{const ext=name.split(".").pop().toLowerCase(),mime=blob.type||"image/gif",handle=await showSaveFilePicker({suggestedName:name,types:[{description:`${ext.toUpperCase()} 파일`,accept:{[mime]:[`.${ext}`]}}]});const writer=await handle.createWritable();await writer.write(blob);await writer.close();toast("선택한 위치에 파일을 저장했습니다.");return}catch(e){if(e.name==="AbortError")return}}const a=document.createElement("a"),url=URL.createObjectURL(blob);a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1500);toast("다운로드를 시작했습니다.")}catch(e){toast(e.message||"파일을 저장하지 못했습니다.")}});
showTools();
