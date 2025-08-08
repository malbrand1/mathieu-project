
"use client";
import React, {useEffect, useRef, useState} from "react";

const vert = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main(){ v_uv=(a_pos+1.0)*0.5; gl_Position=vec4(a_pos,0.0,1.0); }
`;

const frag = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 outColor;

uniform sampler2D u_curr;
uniform sampler2D u_prev;
uniform vec2 u_resolution;
uniform float u_time;
uniform float u_threshold;
uniform float u_softness;
uniform float u_waveAmp;
uniform float u_waveFreq;
uniform float u_waveSpeed;
uniform float u_glowRadius;
uniform float u_glowGain;
uniform vec3  u_glowColor;
uniform float u_showScan;

float luma(vec3 c){ return dot(c, vec3(0.299,0.587,0.114)); }
vec4 texel(sampler2D t, vec2 uv, vec2 px){ return texture(t, uv + px/u_resolution); }

void main(){
  vec2 uv = v_uv;
  bool topHalf = uv.y > 0.5;

  float curr = luma(texture(u_curr, uv).rgb);
  float prev = luma(texture(u_prev, uv).rgb);
  float diff = abs(curr - prev);
  float m = smoothstep(u_threshold, u_threshold + u_softness, diff);

  // cheap mask blur
  float sum = 0.0, k = 0.0;
  float w0=0.147761, w1=0.118318, w2=0.094741, w3=0.075113, w4=0.059109;
  float w[5]; w[0]=w0; w[1]=w1; w[2]=w2; w[3]=w3; w[4]=w4;
  vec2 px1 = vec2(u_glowRadius);
  for(int i=-4;i<=4;i++){
    float wi = w[abs(i)];
    vec2 o = vec2(float(i));
    sum += wi * smoothstep(u_threshold, u_threshold + u_softness,
      abs(luma(texel(u_curr, uv, o*px1).rgb) - luma(texel(u_prev, uv, o*px1).rgb)));
    k += wi;
  }
  float mask = clamp((m + sum/k)*0.5, 0.0, 1.0);

  vec2 uvWarp = uv;
  if(topHalf){
    float phase = u_time * u_waveSpeed;
    float wy = sin((uv.y - 0.5) * 3.14159 * u_waveFreq + phase);
    float wx = sin((uv.x) * 3.14159 * (u_waveFreq*0.75) - phase*0.8);
    vec2 disp = vec2(wx, wy) * (u_waveAmp / u_resolution);
    uvWarp = clamp(uv + disp, 0.0, 1.0);
  }

  vec3 base = texture(u_curr, topHalf ? uvWarp : uv).rgb;
  float core = mask * float(topHalf);

  float glow = 0.0;
  if(topHalf){
    vec2 dirs[8];
    dirs[0]=vec2(1,0); dirs[1]=vec2(-1,0); dirs[2]=vec2(0,1); dirs[3]=vec2(0,-1);
    dirs[4]=normalize(vec2(1,1)); dirs[5]=normalize(vec2(-1,1));
    dirs[6]=normalize(vec2(1,-1)); dirs[7]=normalize(vec2(-1,-1));
    for(int r=1;r<=6;r++){
      float wr = 1.0/float(r);
      for(int i=0;i<8;i++){
        vec2 off = dirs[i]*float(r)*u_glowRadius/u_resolution;
        float s = smoothstep(u_threshold, u_threshold + u_softness,
           abs(luma(texture(u_curr, uvWarp+off).rgb)-luma(texture(u_prev, uvWarp+off).rgb)));
        glow += s*wr;
      }
    }
    glow = clamp(glow * 0.08 * u_glowGain, 0.0, 1.0);
  }

  vec3 neon = u_glowColor * (glow + core);
  vec3 color = base;
  if(topHalf){ color = mix(base*0.2, neon, clamp(glow+core, 0.0, 1.0)); }

  if(u_showScan > 0.5 && topHalf){
    float s = sin((v_uv.y*u_resolution.y) * 3.14159 * 0.5);
    color *= 0.95 + 0.05 * s;
  }
  outColor = vec4(color, 1.0);
}
`;

function makeProgram(gl: WebGL2RenderingContext, vsSrc: string, fsSrc: string){
  const vs = gl.createShader(gl.VERTEX_SHADER)!; gl.shaderSource(vs, vsSrc); gl.compileShader(vs);
  if(!gl.getShaderParameter(vs, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(vs) || "VS compile error");
  const fs = gl.createShader(gl.FRAGMENT_SHADER)!; gl.shaderSource(fs, fsSrc); gl.compileShader(fs);
  if(!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(fs) || "FS compile error");
  const prog = gl.createProgram()!; gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
  if(!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) || "Link error");
  gl.deleteShader(vs); gl.deleteShader(fs);
  return prog;
}

export default function WebcamWavy(){
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const rafRef = useRef<number>(0);
  const [err, setErr] = useState<string>("");
  const [running, setRunning] = useState<boolean>(false);
  const [useFile, setUseFile] = useState<boolean>(false);

  const [threshold, setThreshold] = useState(0.05);
  const [softness, setSoftness] = useState(0.08);
  const [waveAmp, setWaveAmp] = useState(24);
  const [waveFreq, setWaveFreq] = useState(2.0);
  const [waveSpeed, setWaveSpeed] = useState(2.2);
  const [glowRadius, setGlowRadius] = useState(3.0);
  const [glowGain, setGlowGain] = useState(2.0);
  const [glowColor, setGlowColor] = useState("#ff2b2b");
  const [showScan, setShowScan] = useState(true);

  const [dpi, setDpi] = useState<number>(typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1);

  const glRef = useRef<WebGL2RenderingContext | null>(null);
  const progRef = useRef<WebGLProgram | null>(null);
  const locRef = useRef<any>({});
  const texCurrRef = useRef<WebGLTexture | null>(null);
  const texPrevRef = useRef<WebGLTexture | null>(null);

  useEffect(()=>{
    const cb = () => setDpi(window.devicePixelRatio || 1);
    window.addEventListener("resize", cb); return ()=> window.removeEventListener("resize", cb);
  },[]);

  useEffect(()=>{
    const canvas = canvasRef.current;
    if(!canvas) return;
    const gl = canvas.getContext("webgl2", { premultipliedAlpha: false });
    if(!gl){ setErr("WebGL2 not supported. Try Chrome/Edge/Firefox."); return; }
    glRef.current = gl;
    const prog = makeProgram(gl, vert, frag);
    progRef.current = prog;
    gl.useProgram(prog);

    const quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 3,-1, -1,3]), gl.STATIC_DRAW);
    const a_pos = gl.getAttribLocation(prog, "a_pos");
    gl.enableVertexAttribArray(a_pos);
    gl.vertexAttribPointer(a_pos, 2, gl.FLOAT, false, 0, 0);

    const loc = {
      u_curr: gl.getUniformLocation(prog, "u_curr"),
      u_prev: gl.getUniformLocation(prog, "u_prev"),
      u_resolution: gl.getUniformLocation(prog, "u_resolution"),
      u_time: gl.getUniformLocation(prog, "u_time"),
      u_threshold: gl.getUniformLocation(prog, "u_threshold"),
      u_softness: gl.getUniformLocation(prog, "u_softness"),
      u_waveAmp: gl.getUniformLocation(prog, "u_waveAmp"),
      u_waveFreq: gl.getUniformLocation(prog, "u_waveFreq"),
      u_waveSpeed: gl.getUniformLocation(prog, "u_waveSpeed"),
      u_glowRadius: gl.getUniformLocation(prog, "u_glowRadius"),
      u_glowGain: gl.getUniformLocation(prog, "u_glowGain"),
      u_glowColor: gl.getUniformLocation(prog, "u_glowColor"),
      u_showScan: gl.getUniformLocation(prog, "u_showScan"),
    };
    locRef.current = loc;

    texCurrRef.current = gl.createTexture();
    texPrevRef.current = gl.createTexture();
    [texCurrRef.current, texPrevRef.current].forEach((t)=>{
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    });
    gl.bindTexture(gl.TEXTURE_2D, null);

    return ()=> { cancelAnimationFrame(rafRef.current); if(gl && prog) gl.deleteProgram(prog); };
  },[]);


  function sizeCanvas(){
    const canvas = canvasRef.current as HTMLCanvasElement;
    const container = canvas.parentElement as HTMLElement;
    const rect = container.getBoundingClientRect();
    const h = rect.height;
    const w = Math.min(rect.width, h * 9/16);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    canvas.width = Math.floor(w * dpi);
    canvas.height = Math.floor(h * dpi);
  }

  async function start(){
    setErr("");
    const video = videoRef.current!;
    try{
      if(useFile){
        await video.play();
      }else{
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { width: {ideal:1080}, height: {ideal:1920}, aspectRatio: 9/16, facingMode: "user" },
          audio: false
        });
        video.srcObject = stream;
        await video.play();
      }
      setRunning(true);
      initAndRender();
    }catch(e:any){
      const name = e?.name || "";
      if(name === "NotAllowedError" or name === "SecurityError"){
        setErr("Camera blocked by browser/container. On Vercel over HTTPS, allow the camera when prompted. Check site & OS permissions.");
      } else if(name === "NotFoundError" or name === "OverconstrainedError"){
        setErr("No camera matches the constraints. Choose another camera or relax constraints.");
      } else if(name === "NotReadableError"){
        setErr("Camera in use by another app (Zoom/Meet/Teams). Close it and retry.");
      } else {
        setErr(e?.message || "Unknown camera error");
      }
      setRunning(false);
    }
  }

  function stop(){
    const video = videoRef.current as HTMLVideoElement;
    if(video && video.srcObject){
      (video.srcObject as MediaStream).getTracks().forEach(t=>t.stop());
      video.srcObject = null;
    }
    video.pause();
    setRunning(false);
    cancelAnimationFrame(rafRef.current);
  }

  function uploadFrame(gl: WebGL2RenderingContext, tex: WebGLTexture, video: HTMLVideoElement){
    gl.bindTexture(gl.TEXTURE_2D, tex);
    try{ gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video); } catch {}
  }

  function initAndRender(){
    const gl = glRef.current!;
    const prog = progRef.current!;
    const video = videoRef.current!;
    sizeCanvas();

    const w = video.videoWidth || 1080;
    const h = video.videoHeight || 1920;

    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texCurrRef.current);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, texPrevRef.current);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);

    gl.useProgram(prog);
    gl.uniform1i(locRef.current.u_curr, 0);
    gl.uniform1i(locRef.current.u_prev, 1);

    let t0 = performance.now();
    const tick = () => {
      const time = (performance.now()-t0)/1000;

      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, texPrevRef.current);
      gl.copyTexImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 0, 0, canvasRef.current!.width, canvasRef.current!.height, 0);

      gl.activeTexture(gl.TEXTURE0);
      uploadFrame(gl, texCurrRef.current!, video);

      gl.viewport(0,0,canvasRef.current!.width, canvasRef.current!.height);
      gl.uniform2f(locRef.current.u_resolution, canvasRef.current!.width, canvasRef.current!.height);
      gl.uniform1f(locRef.current.u_time, time);
      gl.uniform1f(locRef.current.u_threshold, threshold);
      gl.uniform1f(locRef.current.u_softness, softness);
      gl.uniform1f(locRef.current.u_waveAmp, waveAmp);
      gl.uniform1f(locRef.current.u_waveFreq, waveFreq);
      gl.uniform1f(locRef.current.u_waveSpeed, waveSpeed);
      gl.uniform1f(locRef.current.u_glowRadius, glowRadius);
      gl.uniform1f(locRef.current.u_glowGain, glowGain);
      const r = parseInt(glowColor.slice(1,3),16)/255;
      const g = parseInt(glowColor.slice(3,5),16)/255;
      const b = parseInt(glowColor.slice(5,7),16)/255;
      gl.uniform3f(locRef.current.u_glowColor, r,g,b);
      gl.uniform1f(locRef.current.u_showScan, showScan ? 1.0 : 0.0);

      gl.drawArrays(gl.TRIANGLES, 0, 3);
      rafRef.current = requestAnimationFrame(tick);
    };
    cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(tick);
  }

  function onFile(e: React.ChangeEvent<HTMLInputElement>){
    const f = e.target.files?.[0];
    if(!f) return;
    const url = URL.createObjectURL(f);
    const v = videoRef.current!;
    v.srcObject = null;
    v.src = url;
    v.loop = true;
    setUseFile(true);
  }

  useEffect(()=>{ sizeCanvas(); }, [dpi]);

  return (
    <div className="container">
      <h1 style={{margin:"8px 0 16px"}}>Webcam Wavy Silhouette (9:16)</h1>
      <div style={{display:"grid", gridTemplateColumns:"1fr 320px", gap:"16px"}}>
        <div className="panel" style={{padding:"12px"}}>
          <div className="aspect-9-16" style={{position:"relative"}}>
            <canvas ref={canvasRef} />
            {!running && (
              <div style={{position:"absolute", inset:0, display:"flex", alignItems:"center", justifyContent:"center"}}>
                <button className="button" onClick={start}>Enable & Start</button>
              </div>
            )}
          </div>
          <video ref={videoRef} playsInline muted className="hidden" />
          {err && <div style={{marginTop:8, color:"#fda4af"}}>{err}</div>}
        </div>

        <div className="panel" style={{padding:"12px"}}>
          <div style={{display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:8}}>
            <div>Controls</div>
            {running ? <button className="button" onClick={stop}>Stop</button> : <button className="button" onClick={start}>Start</button>}
          </div>

          <div className="small" style={{marginBottom:8}}>Use a portrait video if your environment blocks the camera:</div>
          <input type="file" accept="video/*" onChange={onFile} />

          <div className="controls" style={{marginTop:12, display:"grid", gap:10}}>
            <div><label>Motion Threshold: {threshold.toFixed(3)}</label><input type="range" min={0} max={0.2} step={0.001} value={threshold} onChange={e=>setThreshold(parseFloat(e.target.value))} /></div>
            <div><label>Threshold Softness: {softness.toFixed(3)}</label><input type="range" min={0.01} max={0.3} step={0.001} value={softness} onChange={e=>setSoftness(parseFloat(e.target.value))} /></div>
            <div><label>Wave Amplitude (px): {waveAmp.toFixed(1)}</label><input type="range" min={0} max={80} step={0.5} value={waveAmp} onChange={e=>setWaveAmp(parseFloat(e.target.value))} /></div>
            <div><label>Wave Frequency: {waveFreq.toFixed(2)}</label><input type="range" min={0.2} max={6} step={0.01} value={waveFreq} onChange={e=>setWaveFreq(parseFloat(e.target.value))} /></div>
            <div><label>Wave Speed: {waveSpeed.toFixed(2)}</label><input type="range" min={-8} max={8} step={0.01} value={waveSpeed} onChange={e=>setWaveSpeed(parseFloat(e.target.value))} /></div>
            <div><label>Glow Radius (px): {glowRadius.toFixed(1)}</label><input type="range" min={0.5} max={8} step={0.1} value={glowRadius} onChange={e=>setGlowRadius(parseFloat(e.target.value))} /></div>
            <div><label>Glow Gain: {glowGain.toFixed(2)}</label><input type="range" min={0.2} max={6} step={0.01} value={glowGain} onChange={e=>setGlowGain(parseFloat(e.target.value))} /></div>
            <div><label>Glow Color</label><input type="color" value={glowColor} onChange={e=>setGlowColor(e.target.value)} /></div>
            <div><label><input type="checkbox" checked={showScan} onChange={e=>setShowScan(e.target.checked)} /> Subtle scanlines (top half)</label></div>
          </div>
          <div className="small" style={{marginTop:12}}>Tip: raise Threshold if your background is noisy; increase Glow Gain for stronger neon; tweak Wave settings for energy.</div>
        </div>
      </div>
    </div>
  );
}
