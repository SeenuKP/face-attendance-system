async function startCamera(video){
  try{
    const s=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user',width:640,height:480},audio:false});
    video.srcObject=s;await video.play();return s;
  }catch(e){alert('Camera access denied or unavailable. Allow camera permission (use localhost or HTTPS).');throw e;}
}
function snap(video){
  const c=document.createElement('canvas');c.width=video.videoWidth;c.height=video.videoHeight;
  c.getContext('2d').drawImage(video,0,0);return c.toDataURL('image/jpeg',0.9);
}
function show(el,text,ok){el.textContent=text;el.className='msg '+(ok?'ok':'err');}
async function api(url,opt={}){
  const t=sessionStorage.getItem('token');
  const r=await fetch(url,{...opt,headers:{'Content-Type':'application/json',...(t?{Authorization:'Bearer '+t}:{})}});
  const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||'Request failed');return d;
}
