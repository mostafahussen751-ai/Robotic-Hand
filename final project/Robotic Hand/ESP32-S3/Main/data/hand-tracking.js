// MediaPipe setup and frame processing live here. app.js owns the page and UI;
// hand-classifier.js owns the independent finger geometry and thresholds.
import { FilesetResolver, HandLandmarker } from "./lib/vision_bundle.mjs";
import { FingerStateTracker, computeScores, toMetric } from "./hand-classifier.js";

const DEFAULT_WASM_ROOT = "./lib/wasm";
const DEFAULT_MODEL_PATH = "./models/hand_landmarker.task";

function supportsWasmSimd() {
  if (!window.WebAssembly || typeof WebAssembly.validate !== "function") return false;
  // Tiny module returning v128.const. The bundled MediaPipe runtime uses SIMD.
  const moduleBytes = new Uint8Array([
    0,97,115,109,1,0,0,0,
    1,5,1,96,0,1,123,
    3,2,1,0,
    10,22,1,20,0,253,12,
    0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,
    11
  ]);
  return WebAssembly.validate(moduleBytes);
}

export class HandTrackingEngine {
  constructor({ wasmRoot=DEFAULT_WASM_ROOT, modelPath=DEFAULT_MODEL_PATH }={}) {
    this.wasmRoot=wasmRoot;
    this.modelPath=modelPath;
    this.landmarker=null;
    this.tracker=new FingerStateTracker();
  }

  get isReady() {
    return this.landmarker!==null;
  }

  reset() {
    this.tracker.reset();
  }

  async initialize(onStage=()=>{}) {
    if (!window.WebAssembly) throw new Error("WASM unsupported: this browser has no WebAssembly support.");
    if (!supportsWasmSimd()) throw new Error("WASM SIMD unsupported: update iOS/Chrome or open the page in Safari/Chrome instead of the captive Wi-Fi sheet.");

    onStage("wasm", "Loading local MediaPipe WASM files…");
    let vision;
    try {
      vision=await FilesetResolver.forVisionTasks(this.wasmRoot);
    } catch (error) {
      throw new Error(`WASM files failed to load from ${this.wasmRoot}: ${error?.message || error}`);
    }

    onStage("model", "Loading the local hand model…");
    try {
      this.landmarker=await HandLandmarker.createFromOptions(vision,{
        baseOptions:{modelAssetPath:this.modelPath,delegate:"CPU"},
        runningMode:"VIDEO",
        numHands:1,
        minHandDetectionConfidence:0.55,
        minHandPresenceConfidence:0.55,
        minTrackingConfidence:0.55
      });
    } catch (error) {
      throw new Error(`Model failed to load from ${this.modelPath}: ${error?.message || error}`);
    }
    this.reset();
    onStage("ready", "Hand model ready on this device.");
  }

  processFrame(source, timestampMs, width, height) {
    if (!this.landmarker) throw new Error("Hand tracking engine is not initialized.");
    const started=performance.now();
    const result=this.landmarker.detectForVideo(source,timestampMs);
    const inferenceMs=performance.now()-started;
    if (!result.landmarks?.length) {
      this.reset();
      return { handPresent:false, inferenceMs };
    }

    const landmarks=result.landmarks[0];
    const measurementLandmarks=result.worldLandmarks?.[0] || toMetric(landmarks,width,height);
    const { states, scores }=this.tracker.update(computeScores(measurementLandmarks),timestampMs);
    return { handPresent:true, landmarks, states, scores, inferenceMs };
  }
}
