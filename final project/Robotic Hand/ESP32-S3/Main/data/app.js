import { HandTrackingEngine } from "./hand-tracking.js";

const CAMERA_URL = "http://192.168.4.2/capture";
const ESP32_URL = window.location.origin;
const CAMERA_RETRY_MAX_MS = 1500;
const HAND_LOST_GRACE_MS = 300;
const STATE_HEARTBEAT_MS = 1000;
const PROCESSING_PROFILES = Object.freeze({
  light: { width:192, height:144, intervalMs:180, cameraPollMs:240, hint:"Low · 192 × 144 · about 4 checks/second. Use if the phone gets warm or tracking lags." },
  balanced: { width:256, height:192, intervalMs:120, cameraPollMs:160, hint:"Balanced · 256 × 192 · about 6 checks/second. Recommended for normal use." },
  detail: { width:320, height:240, intervalMs:100, cameraPollMs:120, hint:"Detail · 320 × 240 · up to 8 checks/second. Use when the hand is small or farther away." }
});
const PROFILE_STORAGE_KEY = "robohand-processing-mode";

const camera = document.getElementById("camera");
const stage = document.querySelector(".camera-stage");
const overlay = document.getElementById("landmarkCanvas");
const overlayCtx = overlay.getContext("2d");
const processingCanvas = document.getElementById("processingCanvas");
const cameraPlaceholder = document.getElementById("cameraPlaceholder");
const cameraPlaceholderTitle = cameraPlaceholder.querySelector("strong");
const cameraPlaceholderText = cameraPlaceholder.querySelector("span");
const cameraStatus = document.getElementById("cameraStatus");
const cameraConnectionState = document.getElementById("cameraConnectionState");
const metricCamera = document.getElementById("metricCamera");
const metricCameraCaption = document.getElementById("cameraMetricCaption");
const handStatus = document.getElementById("handStatus");
const systemStatus = document.getElementById("systemStatus");
const startButton = document.getElementById("startButton");
const stopButton = document.getElementById("stopButton");
const reconnectButton = document.getElementById("reconnectButton");
const processingModeSelect = document.getElementById("processingMode");
const processingHint = document.getElementById("processingHint");
const trackingChip = document.getElementById("trackingChip");
const metricHand = document.getElementById("metricHand");
const metricEngine = document.getElementById("metricEngine");
const fpsValue = document.getElementById("trackingFps");

const CONNECTIONS = [
  [0,1],[1,2],[2,3],[3,4], [0,5],[5,6],[6,7],[7,8],
  [5,9],[9,10],[10,11],[11,12], [9,13],[13,14],[14,15],[15,16],
  [13,17],[17,18],[18,19],[19,20],[0,17]
];
const TIP_IDS = [4,8,12,16,20];

let trackingEngine = new HandTrackingEngine();
let tracking = false;
let starting = false;
let processingMode = readProcessingMode();
let cameraOnline = false;
let cameraLoopId = 0;
let cameraRequest = null;
let cameraGeneration = 0;
let currentImageUrl = "";
let cameraFailures = 0;
let rafId = 0;
let lastFrameAt = 0;
let fpsFrames = 0;
let fpsStart = performance.now();
let sendInFlight = false;
let lastSentKey = "";
let lastSentAt = 0;
let lastDetectionAt = 0;
let inferenceMs = 0;
let activeProblemTitle = "";

function errorText(error) {
  return String(error?.message || error || "unknown error");
}

function readProcessingMode() {
  try {
    const saved = localStorage.getItem(PROFILE_STORAGE_KEY);
    return Object.prototype.hasOwnProperty.call(PROCESSING_PROFILES, saved) ? saved : "balanced";
  } catch (_) {
    return "balanced";
  }
}

function updateProcessingMode(mode) {
  if (!Object.prototype.hasOwnProperty.call(PROCESSING_PROFILES, mode)) return;
  processingMode = mode;
  processingModeSelect.value = mode;
  processingHint.textContent = PROCESSING_PROFILES[mode].hint;
  try { localStorage.setItem(PROFILE_STORAGE_KEY, mode); } catch (_) {}
  if (cameraOnline || cameraRequest) reconnectCamera();
  if (tracking) setStatus(`Tracking continues · ${mode} processing mode selected.`);
}

function setStatus(message, isError=false) {
  systemStatus.textContent = message;
  systemStatus.classList.toggle("error", isError);
}

function reportProblem(title, detail) {
  activeProblemTitle=title;
  const message = `${title}: ${detail}`;
  setStatus(message, true);
  window.showDashboardDiagnostic?.(title, detail);
}

function clearProblem(title) {
  if (activeProblemTitle!==title) return;
  activeProblemTitle="";
  window.clearDashboardDiagnostic?.();
  setStatus("Camera reconnected; local dashboard is ready.");
}

function setFingerStates(states, scores) {
  states.forEach((state, i) => {
    const el = document.getElementById(`finger${i}`);
    if (!el) return;
    const pct = scores && state !== null ? ` ${Math.round(scores[i] * 100)}%` : "";
    el.textContent = state === 1 ? `OPEN${pct}` : state === 0 ? `CLOSED${pct}` : "—";
    el.style.color = state === 1 ? "#65e89a" : state === 0 ? "#ff7777" : "";
  });
}

function resizeOverlay() {
  const rect=stage.getBoundingClientRect();
  const dpr=Math.min(window.devicePixelRatio||1,2);
  overlay.width=Math.max(1,Math.round(rect.width*dpr));
  overlay.height=Math.max(1,Math.round(rect.height*dpr));
  overlay.style.width=`${rect.width}px`;
  overlay.style.height=`${rect.height}px`;
}

function drawLandmarks(lm) {
  const w=overlay.width, h=overlay.height;
  overlayCtx.clearRect(0,0,w,h);
  if (!lm || !camera.naturalWidth || !camera.naturalHeight) return;
  const scale=Math.min(w/camera.naturalWidth,h/camera.naturalHeight);
  const drawW=camera.naturalWidth*scale, drawH=camera.naturalHeight*scale;
  const ox=(w-drawW)/2, oy=(h-drawH)/2;
  const xy=p=>[ox+p.x*drawW,oy+p.y*drawH];
  overlayCtx.lineWidth=Math.max(2,w/500);
  overlayCtx.strokeStyle="#31d7e8";
  overlayCtx.beginPath();
  CONNECTIONS.forEach(([a,b])=>{
    const p=xy(lm[a]),q=xy(lm[b]);
    overlayCtx.moveTo(...p); overlayCtx.lineTo(...q);
  });
  overlayCtx.stroke();
  lm.forEach((p,index)=>{
    const [x,y]=xy(p);
    overlayCtx.beginPath();
    overlayCtx.fillStyle=TIP_IDS.includes(index)?"#ffbf5b":"#f4fbff";
    overlayCtx.arc(x,y,Math.max(2.5,w/240),0,Math.PI*2);
    overlayCtx.fill();
  });
}

function setCameraState(online, detail="") {
  cameraOnline=online;
  cameraPlaceholder.classList.toggle("hidden",online);
  if (online) {
    metricCamera.textContent="ONLINE";
    metricCameraCaption.textContent="ESP32-CAM · Fresh capture";
    cameraConnectionState.innerHTML='<i class="live-dot"></i> ONLINE';
    cameraStatus.textContent="Camera connected · polling /capture";
    cameraPlaceholderTitle.textContent="Connecting to camera";
    cameraPlaceholderText.textContent="Waiting for ESP32-CAM…";
    return;
  }

  const retrying=cameraFailures>0 && cameraFailures<3;
  metricCamera.textContent=retrying?"RETRYING":cameraFailures>=3?"OFFLINE":"CONNECTING";
  metricCameraCaption.textContent=detail || "ESP32-CAM · 192.168.4.2";
  cameraConnectionState.innerHTML=retrying
    ? '<i class="status-bullet"></i> RETRYING'
    : '<i class="status-bullet bad"></i> OFFLINE';
  cameraStatus.textContent=detail || "Connecting to ESP32-CAM…";
  cameraPlaceholderTitle.textContent=cameraFailures>=3?"Camera unavailable":"Connecting to camera";
  cameraPlaceholderText.textContent=detail || "Trying http://192.168.4.2/capture…";
}

function setCameraImage(url) {
  return new Promise((resolve,reject)=>{
    const onLoad=()=>{cleanup();resolve();};
    const onError=()=>{cleanup();reject(new Error("JPEG could not be displayed by this browser."));};
    const cleanup=()=>{
      camera.removeEventListener("load",onLoad);
      camera.removeEventListener("error",onError);
    };
    camera.addEventListener("load",onLoad,{once:true});
    camera.addEventListener("error",onError,{once:true});
    camera.src=url;
  });
}

function reconnectCamera() {
  clearTimeout(cameraLoopId);
  if (cameraRequest) cameraRequest.abort();
  cameraGeneration++;
  cameraFailures=0;
  setCameraState(false,"Connecting to http://192.168.4.2/capture…");
  void pollCamera(cameraGeneration);
}

async function pollCamera(generation) {
  if (generation!==cameraGeneration) return;
  if (document.hidden) {
    cameraLoopId=setTimeout(()=>pollCamera(generation),1000);
    return;
  }

  const controller=new AbortController();
  cameraRequest=controller;
  const requestTimeout=setTimeout(()=>controller.abort(),4000);
  try {
    const response=await fetch(`${CAMERA_URL}?ts=${Date.now()}`,{
      method:"GET",
      mode:"cors",
      cache:"no-store",
      signal:controller.signal
    });
    if (!response.ok) throw new Error(`HTTP ${response.status} from /capture`);
    const contentType=response.headers.get("content-type") || "";
    if (!contentType.toLowerCase().includes("image/jpeg")) throw new Error(`Expected image/jpeg, got ${contentType || "no Content-Type"}`);
    const blob=await response.blob();
    if (!blob.size) throw new Error("ESP32-CAM returned an empty JPEG.");

    const nextUrl=URL.createObjectURL(blob);
    await setCameraImage(nextUrl);
    if (generation!==cameraGeneration) {
      URL.revokeObjectURL(nextUrl);
      return;
    }
    if (currentImageUrl) URL.revokeObjectURL(currentImageUrl);
    currentImageUrl=nextUrl;
    cameraFailures=0;
    setCameraState(true);
    clearProblem("Camera fetch failed");
    clearProblem("Camera not ready");
  } catch (error) {
    if (generation!==cameraGeneration) return;
    cameraFailures++;
    const reason=error.name==="AbortError"?"request timed out or was cancelled":errorText(error);
    const detail=`/capture failed (${cameraFailures}): ${reason}. Check http://192.168.4.2/status, close any old :81/stream page, and if this is the iOS captive sheet open http://192.168.4.1 in Safari.`;
    setCameraState(false,detail);
    if (cameraFailures>=3) {
      reportProblem("Camera fetch failed",detail);
      if (tracking) stopTracking("Camera fetch failed; reconnect the camera to continue.");
    }
  } finally {
    clearTimeout(requestTimeout);
    if (cameraRequest===controller) cameraRequest=null;
    if (generation===cameraGeneration) {
      const delay=cameraFailures
        ? Math.min(CAMERA_RETRY_MAX_MS,PROCESSING_PROFILES[processingMode].cameraPollMs*cameraFailures)
        : PROCESSING_PROFILES[processingMode].cameraPollMs;
      cameraLoopId=setTimeout(()=>pollCamera(generation),delay);
    }
  }
}

async function sendStates(states,handPresent) {
  const now=Date.now();
  const key=`${handPresent}:${states.join("")}`;
  if(sendInFlight || (key===lastSentKey && now-lastSentAt<STATE_HEARTBEAT_MS)) return;
  sendInFlight=true;
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),1500);
  try {
    const response=await fetch(`${ESP32_URL}/finger-states`,{
      method:"POST",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({hand:handPresent,fingers:states}),
      signal:controller.signal
    });
    if(!response.ok) throw new Error(`HTTP ${response.status}`);
    lastSentKey=key;
    lastSentAt=Date.now();
  } catch(error) {
    const detail=`POST /finger-states failed: ${error.name==="AbortError"?"timeout":errorText(error)}`;
    reportProblem("ESP32-S3 request failed",detail);
  } finally {
    clearTimeout(timer);
    sendInFlight=false;
  }
}

function clearHand() {
  drawLandmarks(null);
  handStatus.textContent="No hand detected";
  metricHand.textContent="NO";
  setFingerStates([null,null,null,null,null]);
  trackingEngine.reset();
  void sendStates([0,0,0,0,0],false);
}

function processFrame(now) {
  if(!tracking) return;
  const profile=PROCESSING_PROFILES[processingMode];
  if(cameraOnline && camera.complete && camera.naturalWidth>0 && trackingEngine.isReady && now-lastFrameAt>=profile.intervalMs) {
    lastFrameAt=now;
    try {
      const scale=Math.min(1,profile.width/camera.naturalWidth,profile.height/camera.naturalHeight);
      const width=Math.max(1,Math.round(camera.naturalWidth*scale));
      const height=Math.max(1,Math.round(camera.naturalHeight*scale));
      if(processingCanvas.width!==width || processingCanvas.height!==height) {
        processingCanvas.width=width;
        processingCanvas.height=height;
      }
      const context=processingCanvas.getContext("2d");
      context.drawImage(camera,0,0,width,height);
      const result=trackingEngine.processFrame(processingCanvas,now,width,height);
      inferenceMs=inferenceMs?inferenceMs*0.8+result.inferenceMs*0.2:result.inferenceMs;
      if(result.handPresent) {
        lastDetectionAt=Date.now();
        drawLandmarks(result.landmarks);
        const {states,scores}=result;
        const openCount=states.reduce((sum,value)=>sum+value,0);
        handStatus.textContent=`Hand detected · ${openCount}/5 open`;
        metricHand.textContent="YES";
        setFingerStates(states,scores);
        void sendStates(states,true);
      } else if(!lastDetectionAt || Date.now()-lastDetectionAt>HAND_LOST_GRACE_MS) {
        lastDetectionAt=0;
        clearHand();
      }
      fpsFrames++;
      if(now-fpsStart>=1000) {
        const fps=Math.round(fpsFrames*1000/(now-fpsStart));
        fpsFrames=0; fpsStart=now;
        if(fpsValue) fpsValue.textContent=`${fps} FPS · ${Math.round(inferenceMs)} ms`;
      }
    } catch(error) {
      reportProblem("Image processing failed",errorText(error));
    }
  }
  rafId=requestAnimationFrame(processFrame);
}

async function startTracking() {
  if(tracking || starting) return;
  starting=true;
  startButton.disabled=true;
  try {
    if(!cameraOnline || !camera.naturalWidth) throw new Error("Camera is not ready. Wait for ONLINE or press Reconnect.");
    if(!trackingEngine.isReady) {
      await trackingEngine.initialize((stage,message)=>{
        setStatus(message);
        metricEngine.textContent=stage==="wasm"?"LOADING WASM":stage==="model"?"LOADING MODEL":"READY";
      });
    }
    trackingEngine.reset();
    lastDetectionAt=0;
    lastFrameAt=0;
    fpsFrames=0;
    fpsStart=performance.now();
    resizeOverlay();
    tracking=true;
    trackingChip.textContent="LIVE";
    metricEngine.textContent="RUNNING";
    setStatus(`Hand tracking is running on this device · ${processingMode} mode.`);
    cancelAnimationFrame(rafId);
    rafId=requestAnimationFrame(processFrame);
  } catch(error) {
    tracking=false;
    metricEngine.textContent=trackingEngine.isReady?"READY":"ERROR";
    const detail=errorText(error);
    let title="Could not start tracking";
    if(detail.startsWith("WASM unsupported") || detail.startsWith("WASM SIMD unsupported")) title="WASM unsupported";
    else if(detail.startsWith("WASM files failed")) title="WASM files failed to load";
    else if(detail.startsWith("Model failed")) title="Hand model failed to load";
    else if(detail.startsWith("Camera is not ready")) title="Camera not ready";
    reportProblem(title,detail);
    console.error(error);
  } finally {
    starting=false;
    startButton.disabled=tracking;
    stopButton.disabled=!tracking;
  }
}

function stopTracking(message="Tracking stopped.") {
  tracking=false;
  starting=false;
  startButton.disabled=false;
  stopButton.disabled=true;
  cancelAnimationFrame(rafId);
  trackingChip.textContent="IDLE";
  metricEngine.textContent=trackingEngine.isReady?"READY":"STANDBY";
  handStatus.textContent=message==="Tracking stopped."?"Tracking stopped":"Camera unavailable";
  metricHand.textContent="—";
  lastDetectionAt=0;
  drawLandmarks(null);
  setFingerStates([null,null,null,null,null]);
  void sendStates([0,0,0,0,0],false);
  setStatus(message,message!=="Tracking stopped.");
}

function showBrowserNotice() {
  const ua=navigator.userAgent || "";
  const isIOS=/iPhone|iPad|iPod/.test(ua) || (navigator.platform==="MacIntel" && navigator.maxTouchPoints>1);
  const isKnownFullBrowser=/Safari\//.test(ua) || /CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
  const likelyCaptiveSheet=isIOS && !navigator.standalone && (!isKnownFullBrowser || /CaptiveNetworkSupport/i.test(ua));
  document.getElementById("iosNotice").hidden=!likelyCaptiveSheet;
}

processingModeSelect.value=processingMode;
processingHint.textContent=PROCESSING_PROFILES[processingMode].hint;
processingModeSelect.addEventListener("change",()=>updateProcessingMode(processingModeSelect.value));
startButton.addEventListener("click",startTracking);
stopButton.addEventListener("click",()=>stopTracking());
reconnectButton.addEventListener("click",reconnectCamera);
window.addEventListener("resize",resizeOverlay);
window.addEventListener("orientationchange",()=>setTimeout(resizeOverlay,250));
document.addEventListener("visibilitychange",()=>{
  if(!document.hidden) reconnectCamera();
});

showBrowserNotice();
resizeOverlay();
window.markDashboardReady?.();
reconnectCamera();
