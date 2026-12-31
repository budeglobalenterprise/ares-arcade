// Hand tracking for the arcade: the laptop webcam + MediaPipe Hand Landmarker + the tested rules in
// /hand_gestures.js (classifier, stabiliser, smoother). Gives the stabilised gesture and the palm's
// steer; game/controls.js turns those into game actions. Same camera handling as the sim page.
import * as HG from "../hand_gestures.js";

const CDN = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21";
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";
const DETECT_MS = 50; // ~20 Hz
export const HOLD_S = 0.25; // a driving shape must be held this long
export const DROP_S = 0.3; // a lost hand counts as gone after this

export function createGestureCam(video, canvas) {
  const ctx = canvas ? canvas.getContext("2d") : null;
  const stab = new HG.Stabilizer(HOLD_S, DROP_S);
  const classifier = new HG.HandClassifier();
  const smoother = new HG.Smoother(0.12);
  const state = { enabled: false, gesture: "none", raw: "none", steer: 0, hands: 0, seenT: 0, note: "", pending: "none", progress: 0 };
  let landmarker = null,
    stream = null,
    running = false,
    raf = 0,
    last = 0;

  function draw(hands, gesture) {
    if (!ctx) return;
    const w = canvas.width,
      h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    const colour = gesture === "open" ? "#facc15" : gesture === "fist" ? "#f87171" : HG.MOTION.has(gesture) ? "#22c55e" : "#94a3b8";
    ctx.strokeStyle = colour;
    ctx.lineWidth = Math.max(2, w / 120);
    for (const hand of hands) {
      for (const [a, b] of HG.CONNECTIONS) {
        ctx.beginPath();
        ctx.moveTo(hand[a].x * w, hand[a].y * h);
        ctx.lineTo(hand[b].x * w, hand[b].y * h);
        ctx.stroke();
      }
    }
  }

  function detect(now) {
    let res;
    try {
      res = landmarker.detectForVideo(video, now);
    } catch (e) {
      return; // a dropped frame: seenT goes stale, which the game treats as no hand
    }
    const hands = (res && res.landmarks) || [];
    const nowS = now / 1000;
    let raw = "none",
      steer = 0;
    state.note = "";
    if (hands.length === 1) {
      raw = classifier.classify(HG.toPixels(hands[0], video.videoWidth, video.videoHeight));
      const [px, py] = HG.palmCenter(hands[0]);
      if (HG.nearEdge(px, py)) {
        raw = "unknown";
        state.note = "hand at the edge";
      }
      steer = HG.steerFromX(smoother.update(1 - px, nowS)); // mirrored selfie view: palm right = right
    } else {
      classifier.reset();
      smoother.reset();
      if (hands.length > 1) {
        raw = "fist"; // two hands = a deliberate stop in the game
        state.note = "two hands = stop";
      }
    }
    state.raw = raw;
    state.gesture = stab.update(raw, nowS);
    state.pending = stab.pending;
    state.progress = stab.progress;
    state.steer = steer;
    state.hands = hands.length;
    state.seenT = now;
    draw(hands, state.gesture);
  }

  function loop(now) {
    if (!running) return;
    raf = requestAnimationFrame(loop);
    if (now - last < DETECT_MS || video.readyState < 2 || !video.videoWidth) return;
    last = now;
    detect(now);
  }

  async function start() {
    if (running) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error(window.isSecureContext ? "no camera API in this browser" : "the camera needs http://localhost (use an SSH tunnel to the Jetson)");
    }
    stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: "user" } });
    video.srcObject = stream;
    await video.play();
    if (!landmarker) {
      const { FilesetResolver, HandLandmarker } = await import(`${CDN}/vision_bundle.mjs`);
      const fileset = await FilesetResolver.forVisionTasks(`${CDN}/wasm`);
      const options = {
        baseOptions: { modelAssetPath: MODEL_URL, delegate: "GPU" },
        runningMode: "VIDEO",
        numHands: 2,
        minHandDetectionConfidence: 0.6,
        minHandPresenceConfidence: 0.6,
        minTrackingConfidence: 0.6,
      };
      try {
        landmarker = await HandLandmarker.createFromOptions(fileset, options);
      } catch (e) {
        options.baseOptions.delegate = "CPU";
        landmarker = await HandLandmarker.createFromOptions(fileset, options);
      }
    }
    if (canvas) {
      canvas.width = video.videoWidth || 640;
      canvas.height = video.videoHeight || 480;
    }
    stab.reset();
    classifier.reset();
    smoother.reset();
    state.enabled = true;
    state.seenT = performance.now();
    running = true;
    raf = requestAnimationFrame(loop);
  }

  function stop() {
    running = false;
    cancelAnimationFrame(raf);
    if (stream) for (const t of stream.getTracks()) t.stop();
    stream = null;
    video.srcObject = null;
    Object.assign(state, { enabled: false, gesture: "none", raw: "none", steer: 0, hands: 0, seenT: 0, pending: "none", progress: 0 });
    if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
  }

  // the gesture as the game should use it: a stalled camera loop counts as no hand
  function current(now) {
    if (!state.enabled || now - state.seenT > 500) return { gesture: "none", steer: 0, live: false };
    return { gesture: state.gesture, steer: state.steer, live: true };
  }

  return { start, stop, state, current };
}
