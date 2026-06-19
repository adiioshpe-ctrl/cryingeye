/**
 * Phygital Mobile Sensor Dashboard Controller
 * Handles mobile microphone and accelerometer capture, WebGL-like Canvas rendering,
 * and real-time REST API communication with the Arduino Uno R4 WiFi.
 */

// ==========================================
// APPLICATION STATE
// ==========================================
const state = {
  arduinoIp: '192.168.4.1',
  isConnected: false,
  isConnecting: false,
  isSendingRequest: false,
  
  // Real-time sensor targets (0 - 100)
  volIntensity: 0,
  motionIntensity: 0,
  
  // Smoothed values for rendering
  currentSpeed: 0,    // digital pinwheel speed
  currentGlow: 0,     // glow circle intensity
  pinwheelAngle: 0,   // rotation angle
  pingLatency: null,
  
  // Sensors Active Status
  micActive: false,
  motionActive: false,
  cameraActive: false,
  puckerValue: 0,
  
  // Configs & Sensitivities
  micSensitivity: 2.0,
  motionSensitivity: 2.5,
  theme: 0,
  
  // Accelerometer tracking
  lastAccel: { x: null, y: null, z: null },
  motionDecay: 0.96, // How quickly movement slows down
  
  // Manual Overrides
  overrideEnable: false,
  overrideMotor: 0,
  overrideLed: 0,
  
  // Telemetry Graph
  telemetryHistory: {
    volume: Array(100).fill(0),
    motion: Array(100).fill(0)
  },
  
  // Communication config
  apiCallInterval: 100, // Send updates every 100ms
  lastApiCallTime: 0,
  
  // Web Audio Context nodes
  audioContext: null,
  micStream: null,
  micSource: null,
  micAnalyser: null
};

// ==========================================
// DOM ELEMENTS
// ==========================================
const dom = {
  connDot: document.getElementById('conn-dot'),
  connText: document.getElementById('conn-text'),
  arduinoIpInput: document.getElementById('arduino-ip'),
  btnConnect: document.getElementById('btn-connect'),
  presets: document.querySelectorAll('.btn-preset'),
  
  // Sensor control elements
  btnStartSensors: document.getElementById('btn-start-sensors'),
  statusMic: document.getElementById('status-mic'),
  statusMotion: document.getElementById('status-motion'),
  iosWarning: document.getElementById('ios-https-warning'),
  
  // Camera control elements
  btnToggleCamera: document.getElementById('btn-toggle-camera'),
  statusCamera: document.getElementById('status-camera'),
  cameraContainer: document.getElementById('camera-container'),
  webcam: document.getElementById('webcam'),
  webcamCanvas: document.getElementById('webcam-canvas'),
  gestureFeedback: document.getElementById('gesture-feedback'),
  
  // Telemetry sliders & values
  valMic: document.getElementById('val-mic'),
  valMotion: document.getElementById('val-motion'),
  barMic: document.getElementById('bar-mic'),
  barMotion: document.getElementById('bar-motion'),
  sensMic: document.getElementById('sens-mic'),
  sensMotion: document.getElementById('sens-motion'),
  
  // Override elements
  overrideEnable: document.getElementById('override-enable'),
  overrideMotor: document.getElementById('override-motor'),
  overrideLed: document.getElementById('override-led'),
  
  // Visual telemetry display
  statControlType: document.getElementById('stat-control-type'),
  statMotorSpeed: document.getElementById('stat-motor-speed'),
  statLedBrightness: document.getElementById('stat-led-brightness'),
  statPing: document.getElementById('stat-ping'),
  pinwheelCanvas: document.getElementById('pinwheel-canvas'),
  telemetryChart: document.getElementById('telemetry-chart'),
  speedFeedback: document.getElementById('speed-feedback')
};

// Canvas context configuration
const pinwheelCtx = dom.pinwheelCanvas.getContext('2d');
const telemetryCtx = dom.telemetryChart.getContext('2d');

// ==========================================
// INITIALIZATION
// ==========================================
function init() {
  setupEventListeners();
  resizeCanvases();
  
  // Load IP from local storage if saved
  const savedIp = localStorage.getItem('arduino_ip_mobile');
  if (savedIp) {
    state.arduinoIp = savedIp;
    dom.arduinoIpInput.value = savedIp;
  }
  
  // Check iOS environment
  checkIosEnvironment();
  
  // Initialize virtual 8x8 LED matrix
  initVirtualMatrix();
  
  // Connect check
  setTimeout(testArduinoConnection, 500);
  
  // Start 60fps digital rendering loops
  requestAnimationFrame(renderLoop);
  
  // Start background API network communication
  setInterval(communicateWithArduino, state.apiCallInterval);
}

function checkIosEnvironment() {
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
  const isSecure = window.location.protocol === 'https:' || window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
  
  if (isIOS && !isSecure) {
    // Show iOS Safari Warning regarding HTTPS requirements
    dom.iosWarning.classList.remove('hidden');
  }
}

function resizeCanvases() {
  const pwRect = dom.pinwheelCanvas.parentElement.getBoundingClientRect();
  const size = Math.min(pwRect.width || 320, 320);
  dom.pinwheelCanvas.width = size * window.devicePixelRatio;
  dom.pinwheelCanvas.height = size * window.devicePixelRatio;
  
  const tcRect = dom.telemetryChart.parentElement.getBoundingClientRect();
  dom.telemetryChart.width = (tcRect.width || 400) * window.devicePixelRatio;
  dom.telemetryChart.height = (tcRect.height || 140) * window.devicePixelRatio;
}
window.addEventListener('resize', resizeCanvases);

// ==========================================
// UI EVENT BINDINGS
// ==========================================
function setupEventListeners() {
  // Connection Card
  dom.btnConnect.addEventListener('click', () => {
    state.arduinoIp = dom.arduinoIpInput.value.trim();
    localStorage.setItem('arduino_ip_mobile', state.arduinoIp);
    testArduinoConnection();
  });
  
  dom.presets.forEach(btn => {
    btn.addEventListener('click', (e) => {
      dom.arduinoIpInput.value = e.target.dataset.ip;
      state.arduinoIp = e.target.dataset.ip;
      localStorage.setItem('arduino_ip_mobile', state.arduinoIp);
      testArduinoConnection();
    });
  });
  
  // Sensor Configuration
  dom.sensMic.addEventListener('input', (e) => {
    state.micSensitivity = parseFloat(e.target.value);
  });
  dom.sensMotion.addEventListener('input', (e) => {
    state.motionSensitivity = parseFloat(e.target.value);
  });
  
  // Activator Trigger
  dom.btnStartSensors.addEventListener('click', () => {
    startMobileSensors();
  });
  
  // Overrides Toggles
  // Overrides Toggles
  if (dom.overrideEnable) {
    dom.overrideEnable.addEventListener('change', (e) => {
      state.overrideEnable = e.target.checked;
      if (dom.overrideMotor) dom.overrideMotor.disabled = !state.overrideEnable;
      if (dom.overrideLed) dom.overrideLed.disabled = !state.overrideEnable;
      if (dom.statControlType) dom.statControlType.innerText = state.overrideEnable ? 'ידני' : 'חיישנים';
      if (!state.overrideEnable) {
        // Revert values back to sensor targets
        if (dom.overrideMotor) dom.overrideMotor.value = state.motionIntensity;
        if (dom.overrideLed) dom.overrideLed.value = state.volIntensity;
      }
    });
  }
  
  if (dom.overrideMotor) {
    dom.overrideMotor.addEventListener('input', (e) => {
      state.overrideMotor = parseInt(e.target.value);
    });
  }
  
  if (dom.overrideLed) {
    dom.overrideLed.addEventListener('input', (e) => {
      state.overrideLed = parseInt(e.target.value);
    });
  }

  // Theme selection toggles
  const btnTheme0 = document.getElementById('btn-theme-0');
  const btnTheme1 = document.getElementById('btn-theme-1');
  if (btnTheme0 && btnTheme1) {
    btnTheme0.addEventListener('click', () => {
      state.theme = 0;
      btnTheme0.classList.add('active');
      btnTheme0.style.background = 'linear-gradient(135deg, var(--accent-pink), var(--accent-purple))';
      btnTheme0.style.color = 'white';
      btnTheme0.style.border = 'none';
      
      btnTheme1.classList.remove('active');
      btnTheme1.style.background = 'rgba(255,255,255,0.04)';
      btnTheme1.style.color = 'var(--text-secondary)';
      btnTheme1.style.border = '1px solid var(--border-color)';
    });
    
    btnTheme1.addEventListener('click', () => {
      state.theme = 1;
      btnTheme1.classList.add('active');
      btnTheme1.style.background = 'linear-gradient(135deg, var(--accent-pink), var(--accent-purple))';
      btnTheme1.style.color = 'white';
      btnTheme1.style.border = 'none';
      
      btnTheme0.classList.remove('active');
      btnTheme0.style.background = 'rgba(255,255,255,0.04)';
      btnTheme0.style.color = 'var(--text-secondary)';
      btnTheme0.style.border = '1px solid var(--border-color)';
    });
  }

  // Camera Toggle
  dom.btnToggleCamera.addEventListener('click', () => {
    toggleCamera();
  });
}

// ==========================================
// PHONE SENSORS ACQUISITION (MIC & MOTION)
// ==========================================
async function startMobileSensors() {
  dom.btnStartSensors.innerText = "מאתחל חיישנים...";
  
  // 1. Microphone Request
  try {
    if (state.audioContext) {
      await state.audioContext.resume();
      state.micActive = true;
      updateStatusUI(dom.statusMic, true, "מיקרופון: פעיל");
    } else {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      state.micStream = stream;
      
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      state.audioContext = new AudioContextClass();
      
      state.micSource = state.audioContext.createMediaStreamSource(stream);
      state.micAnalyser = state.audioContext.createAnalyser();
      state.micAnalyser.fftSize = 256;
      state.micSource.connect(state.micAnalyser);
      
      // Connect to a silent gain node to force the browser to pull audio data
      const silentGain = state.audioContext.createGain();
      silentGain.gain.value = 0;
      state.micAnalyser.connect(silentGain);
      silentGain.connect(state.audioContext.destination);
      
      await state.audioContext.resume();
      
      state.micActive = true;
      updateStatusUI(dom.statusMic, true, "מיקרופון: פעיל");
    }
  } catch (err) {
    console.error("Microphone access failed: ", err);
    updateStatusUI(dom.statusMic, false, "מיקרופון: שגיאה/נחסם");
  }
  
  // 2. Motion Sensors Request (Accelerometer)
  try {
    if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
      // iOS 13+ require permission prompt
      const permissionState = await DeviceMotionEvent.requestPermission();
      if (permissionState === 'granted') {
        activateAccelerometer();
      } else {
        updateStatusUI(dom.statusMotion, false, "חיישן תנועה: נדחה");
      }
    } else {
      // Android or other browsers (no prompt needed)
      activateAccelerometer();
    }
  } catch (err) {
    console.error("Accelerometer permission failed: ", err);
    updateStatusUI(dom.statusMotion, false, "חיישן תנועה: אין תמיכה");
  }
  
  // Request Screen Wake Lock to prevent screen dimming/locking on iOS
  requestWakeLock();

  dom.btnStartSensors.innerText = "חיישנים מופעלים ✔️";
  dom.btnStartSensors.style.background = "linear-gradient(135deg, #00f0ff, #9d4edd)";
  dom.btnStartSensors.style.boxShadow = "0 6px 25px rgba(0, 240, 255, 0.35)";
}

let wakeLock = null;
async function requestWakeLock() {
  try {
    if ('wakeLock' in navigator) {
      wakeLock = await navigator.wakeLock.request('screen');
      console.log("Wake Lock active: screen will remain on.");
      wakeLock.addEventListener('release', () => {
        console.log("Wake Lock released.");
      });
    }
  } catch (err) {
    console.warn("Screen Wake Lock failed: ", err.message);
  }
}

function activateAccelerometer() {
  window.addEventListener('devicemotion', handleDeviceMotion, true);
  state.motionActive = true;
  updateStatusUI(dom.statusMotion, true, "חיישן תנועה: פעיל");
}

function updateStatusUI(element, active, text) {
  element.innerText = text;
  if (active) {
    element.className = "status-badge status-on";
  } else {
    element.className = "status-badge status-off";
  }
}

// ----------------------------------------------------
// PROCESS MOTION DATA
// ----------------------------------------------------
function handleDeviceMotion(event) {
  // Use acceleration including gravity since it is more widely supported on all mobile devices
  const accel = event.accelerationIncludingGravity || event.acceleration;
  if (!accel) return;
  
  const x = accel.x || 0;
  const y = accel.y || 0;
  const z = accel.z || 0;
  
  if (state.lastAccel.x !== null) {
    // Compute change delta in acceleration to measure speed of physical shaking/motion
    const dx = x - state.lastAccel.x;
    const dy = y - state.lastAccel.y;
    const dz = z - state.lastAccel.z;
    
    // Absolute magnitude of speed change
    const deltaMag = Math.sqrt(dx * dx + dy * dy + dz * dz);
    
    // Convert to percentage with sensitivity mapping
    // Baseline noise filter: ignore minor movements
    let calculatedIntensity = 0;
    if (deltaMag > 0.4) {
      calculatedIntensity = (deltaMag - 0.4) * 15 * state.motionSensitivity;
    }
    
    // Update target intensity, blending with previous intensity for smooth acceleration behavior
    state.motionIntensity = state.motionIntensity * 0.7 + calculatedIntensity * 0.3;
    state.motionIntensity = Math.min(Math.max(state.motionIntensity, 0), 100);
  }
  
  state.lastAccel = { x, y, z };
}

// ----------------------------------------------------
// PROCESS MIC MICROPHONE DATA (SOUND INTENSITY)
// ----------------------------------------------------
function processMicrophone() {
  if (!state.micAnalyser || !state.micActive) return;
  
  const bufferLength = state.micAnalyser.frequencyBinCount;
  const dataArray = new Float32Array(bufferLength);
  state.micAnalyser.getFloatTimeDomainData(dataArray);
  
  // Compute Root-Mean-Square (RMS) for signal amplitude
  let sum = 0;
  for (let i = 0; i < bufferLength; i++) {
    sum += dataArray[i] * dataArray[i];
  }
  const rms = Math.sqrt(sum / bufferLength);
  
  // Scale sound amplitude to percentage (RMS typically runs from 0.0 to 0.4)
  let rawVolume = rms * 280 * state.micSensitivity;
  
  // Filter ambient room hum
  if (rawVolume < 3) rawVolume = 0;
  
  // Fast rise, slow decay to make LED updates look smoother
  const decayRate = rawVolume > state.volIntensity ? 0.35 : 0.15;
  state.volIntensity = state.volIntensity + (rawVolume - state.volIntensity) * decayRate;
  state.volIntensity = Math.min(Math.max(state.volIntensity, 0), 100);
}

// ==========================================
// ARDUINO WIFI NETWORKING (REST API)
// ==========================================
async function testArduinoConnection() {
  state.isConnecting = true;
  updateConnectionUI('connecting', 'בודק חיבור...');
  
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 2000); // 2-second quick check
  
  try {
    const startTime = performance.now();
    const isHTTPS = window.location.protocol === 'https:';
    const testUrl = isHTTPS 
      ? `/update?ip=${state.arduinoIp}&vol=0&acc=0` 
      : `http://${state.arduinoIp}/update?vol=0&acc=0`;
      
    const response = await fetch(testUrl, {
      method: 'GET',
      mode: 'cors',
      signal: controller.signal
    });
    
    clearTimeout(timeoutId);
    
    if (response.ok) {
      state.isConnected = true;
      state.pingLatency = Math.round(performance.now() - startTime);
      updateConnectionUI('connected', 'מחובר');
    } else {
      throw new Error("HTTP Response Error");
    }
  } catch (err) {
    clearTimeout(timeoutId);
    state.isConnected = false;
    updateConnectionUI('disconnected', 'לא מחובר (בדוק Wi-Fi)');
  } finally {
    state.isConnecting = false;
  }
}

async function communicateWithArduino() {
  const now = performance.now();
  
  // Handle local mock mode
  if (state.arduinoIp.toLowerCase().includes('localhost')) {
    state.isConnected = true;
    state.pingLatency = Math.round(5 + Math.random() * 8);
    dom.statPing.innerText = `${state.pingLatency} ms`;
    updateConnectionUI('connected', 'מחובר (Local)');
    return;
  }
  
  if (!state.isConnected) {
    if (state.isConnecting || !state.arduinoIp) return;
    // Attempt reconnect every 5 seconds
    if (now - state.lastApiCallTime < 5000) return;
    state.lastApiCallTime = now;
    testArduinoConnection();
    return;
  }
  
  if (state.isConnecting || state.isSendingRequest) return;
  if (now - state.lastApiCallTime < state.apiCallInterval) return;
  state.lastApiCallTime = now;
  
  // Decide target values (Sensor vs manual override)
  const targetVol = state.overrideEnable ? state.overrideLed : Math.round(state.volIntensity);
  const targetAcc = state.overrideEnable ? state.overrideMotor : Math.round(state.motionIntensity);
  
  state.isSendingRequest = true;
  try {
    const startTime = performance.now();
    const isHTTPS = window.location.protocol === 'https:';
    const requestUrl = isHTTPS 
      ? `/update?ip=${state.arduinoIp}&vol=${targetVol}&acc=${targetAcc}&theme=${state.theme}` 
      : `http://${state.arduinoIp}/update?vol=${targetVol}&acc=${targetAcc}&theme=${state.theme}`;

    const response = await fetch(requestUrl, {
      method: 'GET',
      mode: 'cors'
    });
    
    if (response.ok) {
      state.pingLatency = Math.round(performance.now() - startTime);
      dom.statPing.innerText = `${state.pingLatency} ms`;
    } else {
      throw new Error("HTTP response failure");
    }
  } catch (err) {
    console.warn("Lost connection to Arduino: ", err.message);
    state.isConnected = false;
    updateConnectionUI('disconnected', 'מנותק');
  } finally {
    state.isSendingRequest = false;
  }
}

function updateConnectionUI(statusClass, text) {
  dom.connDot.className = `status-dot ${statusClass}`;
  dom.connText.innerText = text;
  if (statusClass !== 'connected') {
    dom.statPing.innerText = '-- ms';
  }
}

// ==========================================
// CORE 60FPS GRAPHICS RENDERING LOOP
// ==========================================
function renderLoop() {
  // 1. Process sensors (RMS evaluation)
  processMicrophone();
  
  // Decay accelerometer drift if no motion event is firing (phone is stationary)
  if (state.motionActive && state.motionIntensity > 0) {
    state.motionIntensity *= state.motionDecay;
    if (state.motionIntensity < 0.2) state.motionIntensity = 0;
  }
  
  // Blend camera pucker with mic and accelerometer, or stop completely if mouth is wide open
  const isWideOpen = state.cameraActive && dom.gestureFeedback.innerText.includes("עצירה");
  if (isWideOpen) {
    state.volIntensity = 0;
    state.motionIntensity = 0;
  } else if (state.cameraActive) {
    state.volIntensity = Math.max(state.volIntensity, state.puckerValue);
    state.motionIntensity = Math.max(state.motionIntensity, state.puckerValue);
  }
  
  // 2. Update UI values based on active type
  const activeVol = state.overrideEnable ? state.overrideLed : state.volIntensity;
  const activeMotion = state.overrideEnable ? state.overrideMotor : state.motionIntensity;
  
  dom.valMic.innerText = `${Math.round(state.volIntensity)}%`;
  dom.barMic.style.width = `${state.volIntensity}%`;
  
  dom.valMotion.innerText = `${Math.round(state.motionIntensity)}%`;
  dom.barMotion.style.width = `${state.motionIntensity}%`;
  
  dom.statMotorSpeed.innerText = `${Math.round(activeMotion)}%`;
  dom.statLedBrightness.innerText = `${Math.round(activeVol)}%`;
  
  // 3. Draw visualizers
  drawDigitalPinwheel(activeMotion, activeVol);
  drawTelemetryChart(activeVol, activeMotion);
  updateVirtualMatrix(activeVol);
  
  requestAnimationFrame(renderLoop);
}

// ----------------------------------------------------
// CANVAS: DIGITAL PINWHEEL & PULSING GLOW
// ----------------------------------------------------
function drawDigitalPinwheel(speedTarget, glowTarget) {
  const canvas = dom.pinwheelCanvas;
  const ctx = pinwheelCtx;
  const width = canvas.width;
  const height = canvas.height;
  
  ctx.clearRect(0, 0, width, height);
  
  // Lerp values for smooth rendering speed changes
  state.currentSpeed += (speedTarget - state.currentSpeed) * 0.08;
  state.currentGlow += (glowTarget - state.currentGlow) * 0.12;
  
  // Spin calculations
  const angleIncrement = (state.currentSpeed / 100) * 0.3;
  state.pinwheelAngle += angleIncrement;
  
  const centerX = width / 2;
  const centerY = height / 2;
  
  ctx.save();
  ctx.translate(centerX, centerY);
  
  // A. Draw Blades (Rotating Element)
  const numBlades = 4;
  const radius = Math.min(width, height) * 0.4;
  
  ctx.rotate(state.pinwheelAngle);
  
  for (let i = 0; i < numBlades; i++) {
    ctx.save();
    ctx.rotate((i * 2 * Math.PI) / numBlades);
    
    // Blade gradient
    const grad = ctx.createRadialGradient(0, 0, 5, radius * 0.5, -radius * 0.2, radius);
    if (i % 2 === 0) {
      grad.addColorStop(0, '#00f0ff');
      grad.addColorStop(0.5, '#9d4edd');
      grad.addColorStop(1, 'rgba(157, 78, 221, 0)');
    } else {
      grad.addColorStop(0, '#ff007f');
      grad.addColorStop(0.5, '#9d4edd');
      grad.addColorStop(1, 'rgba(0, 240, 255, 0)');
    }
    
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(radius * 0.3, -radius * 0.1, radius * 0.8, -radius * 0.3, radius, -radius * 0.15);
    ctx.bezierCurveTo(radius * 0.75, radius * 0.25, radius * 0.2, radius * 0.2, 0, 0);
    ctx.fillStyle = grad;
    ctx.fill();
    
    ctx.restore();
  }
  
  // B. Draw Center pin
  const pinGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, 12);
  pinGrad.addColorStop(0, '#ffffff');
  pinGrad.addColorStop(0.4, '#00f0ff');
  pinGrad.addColorStop(1, '#151728');
  
  ctx.beginPath();
  ctx.arc(0, 0, 12, 0, 2 * Math.PI);
  ctx.fillStyle = pinGrad;
  ctx.shadowBlur = 10;
  ctx.shadowColor = 'rgba(0, 240, 255, 0.6)';
  ctx.fill();
  
  ctx.restore();
  
  // C. Update pulsing HTML glow feedback element
  // Glow scale increases slightly with volume. Glow color transitions from Cyan (quiet) to Hot Pink (loud)
  const scale = 1.0 + (state.currentSpeed / 100) * 0.2;
  const alpha = 0.05 + (state.currentGlow / 100) * 0.45;
  
  // Interpolated color calculations: Cyan [0, 240, 255] to Hot Pink [255, 0, 127]
  const r = Math.round((state.currentGlow / 100) * 255);
  const g = Math.round(240 - (state.currentGlow / 100) * 240);
  const b = Math.round(255 - (state.currentGlow / 100) * 128);
  
  dom.speedFeedback.style.transform = `scale(${scale})`;
  dom.speedFeedback.style.borderColor = `rgba(${r}, ${g}, ${b}, ${alpha})`;
  dom.speedFeedback.style.boxShadow = `0 0 ${15 + (state.currentGlow / 100) * 35}px rgba(${r}, ${g}, ${b}, ${alpha * 0.7})`;
}

// ----------------------------------------------------
// CANVAS: TELEMETRY PLOT SPLINES
// ----------------------------------------------------
function drawTelemetryChart(activeVol, activeMotion) {
  const canvas = dom.telemetryChart;
  const ctx = telemetryCtx;
  const width = canvas.width;
  const height = canvas.height;
  
  // Update histories
  state.telemetryHistory.volume.shift();
  state.telemetryHistory.volume.push(activeVol);
  state.telemetryHistory.motion.shift();
  state.telemetryHistory.motion.push(activeMotion);
  
  ctx.clearRect(0, 0, width, height);
  
  // Background grid
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.02)';
  ctx.lineWidth = 1;
  const lines = 4;
  for (let i = 1; i < lines; i++) {
    const y = (height / lines) * i;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }
  
  const step = width / (state.telemetryHistory.volume.length - 1);
  
  // Helper to draw single line
  function drawSpline(data, color, fillGrad) {
    // Fill area under line
    ctx.beginPath();
    for (let i = 0; i < data.length; i++) {
      const x = i * step;
      const y = height - (data[i] / 100) * (height - 10) - 5;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.lineTo(width, height);
    ctx.lineTo(0, height);
    ctx.closePath();
    ctx.fillStyle = fillGrad;
    ctx.fill();
    
    // Draw stroke
    ctx.beginPath();
    for (let i = 0; i < data.length; i++) {
      const x = i * step;
      const y = height - (data[i] / 100) * (height - 10) - 5;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }
  
  // Motion Fill & Stroke (Cyan)
  const motionGrad = ctx.createLinearGradient(0, 0, 0, height);
  motionGrad.addColorStop(0, 'rgba(0, 240, 255, 0.12)');
  motionGrad.addColorStop(1, 'rgba(0, 240, 255, 0.0)');
  drawSpline(state.telemetryHistory.motion, '#00f0ff', motionGrad);
  
  // Volume Fill & Stroke (Hot Pink)
  const volumeGrad = ctx.createLinearGradient(0, 0, 0, height);
  volumeGrad.addColorStop(0, 'rgba(255, 0, 127, 0.12)');
  volumeGrad.addColorStop(1, 'rgba(255, 0, 127, 0.0)');
  drawSpline(state.telemetryHistory.volume, '#ff007f', volumeGrad);
}

// ==========================================
// CAMERA & MEDIAPIPE FACE TRACKING LOGIC
// ==========================================
async function toggleCamera() {
  if (state.cameraActive) {
    stopCamera();
  } else {
    await startCamera();
  }
}

async function startCamera() {
  dom.btnToggleCamera.innerText = "מאתחל מצלמה...";
  
  if (!faceMesh) {
    initFaceMesh();
  }
  
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: 640, height: 480, facingMode: "user" },
      audio: false
    });
    
    dom.webcam.srcObject = stream;
    dom.cameraContainer.classList.remove('hidden');
    state.cameraActive = true;
    updateStatusUI(dom.statusCamera, true, "מצלמה: פעילה");
    dom.btnToggleCamera.innerText = "כבה מצלמה";
    dom.btnToggleCamera.style.background = "linear-gradient(135deg, #ff007f, #9d4edd)";
    dom.btnToggleCamera.style.boxShadow = "0 6px 25px rgba(255, 0, 127, 0.35)";
    
    // Start MediaPipe Camera Utility loop
    camera = new Camera(dom.webcam, {
      onFrame: async () => {
        if (state.cameraActive) {
          await faceMesh.send({ image: dom.webcam });
        }
      },
      width: 640,
      height: 480
    });
    camera.start();
  } catch (err) {
    console.error("Camera access failed: ", err);
    updateStatusUI(dom.statusCamera, false, "מצלמה: שגיאה/נחסם");
    dom.btnToggleCamera.innerText = "הפעל מצלמה ומעקב";
    dom.btnToggleCamera.style.background = "";
    dom.btnToggleCamera.style.boxShadow = "";
  }
}

function stopCamera() {
  state.cameraActive = false;
  if (camera) {
    camera.stop();
  }
  if (dom.webcam.srcObject) {
    dom.webcam.srcObject.getTracks().forEach(track => track.stop());
    dom.webcam.srcObject = null;
  }
  
  dom.cameraContainer.classList.add('hidden');
  updateStatusUI(dom.statusCamera, false, "מצלמה: כבויה");
  dom.btnToggleCamera.innerText = "הפעל מצלמה ומעקב";
  dom.btnToggleCamera.style.background = "";
  dom.btnToggleCamera.style.boxShadow = "";
  state.puckerValue = 0;
  dom.gestureFeedback.innerText = "רגוע";
}

let faceMesh = null;
let camera = null;

function initFaceMesh() {
  faceMesh = new FaceMesh({
    locateFile: (file) => file
  });
  
  faceMesh.setOptions({
    maxNumFaces: 1,
    refineLandmarks: true,
    minDetectionConfidence: 0.5,
    minTrackingConfidence: 0.5
  });
  
  faceMesh.onResults(onFaceMeshResults);
}

function getDistance(p1, p2) {
  return Math.sqrt(Math.pow(p1.x - p2.x, 2) + Math.pow(p1.y - p2.y, 2) + Math.pow(p1.z - p2.z, 2));
}

function onFaceMeshResults(results) {
  if (!state.cameraActive) return;
  
  const canvas = dom.webcamCanvas;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  
  if (!results.multiFaceLandmarks || results.multiFaceLandmarks.length === 0) {
    state.puckerValue = state.puckerValue * 0.95;
    if (state.puckerValue < 1) state.puckerValue = 0;
    dom.gestureFeedback.innerText = "לא זוהו פנים";
    return;
  }
  
  const landmarks = results.multiFaceLandmarks[0];
  
  // Outer eye corners distance to normalize scale
  const scaleDist = getDistance(landmarks[33], landmarks[263]);
  if (scaleDist === 0) return;
  
  // Mouth width (left corner 78 to right corner 308)
  const mouthWidth = getDistance(landmarks[78], landmarks[308]) / scaleDist;
  
  // Mouth inner height (upper lip inner 13 to lower lip inner 14)
  const mouthHeight = getDistance(landmarks[13], landmarks[14]) / scaleDist;
  
  let currentGesture = "רגוע";
  
  // Detect Puckering (narrow width, slightly open height)
  // Width threshold ~0.38, height threshold ~0.05
  const isPuckered = (mouthWidth < 0.38) && (mouthHeight > 0.05);
  
  // Detect Wide Open (large height)
  const isWideOpen = (mouthHeight > 0.22);
  
  if (isWideOpen) {
    currentGesture = "פה פתוח (עצירה)";
    // Fast drop to 0
    state.puckerValue = state.puckerValue * 0.7;
    if (state.puckerValue < 1) state.puckerValue = 0;
  } else if (isPuckered) {
    currentGesture = "כיווץ שפתיים (נשיפה)";
    // Fast rise to 100
    state.puckerValue = state.puckerValue + (100 - state.puckerValue) * 0.25;
  } else {
    // Relaxed mouth - slow decay
    state.puckerValue = state.puckerValue * 0.94;
    if (state.puckerValue < 1) state.puckerValue = 0;
  }
  
  dom.gestureFeedback.innerText = `${currentGesture} (${Math.round(state.puckerValue)}%)`;
  
  // Draw landmarks overlay for lips feedback
  drawLipsOverlay(ctx, landmarks, isPuckered ? 'magenta' : (isWideOpen ? 'red' : 'cyan'));
}

function drawLipsOverlay(ctx, landmarks, colorStyle) {
  const canvasWidth = ctx.canvas.width;
  const canvasHeight = ctx.canvas.height;
  
  if (ctx.canvas.width !== ctx.canvas.clientWidth || ctx.canvas.height !== ctx.canvas.clientHeight) {
    ctx.canvas.width = ctx.canvas.clientWidth;
    ctx.canvas.height = ctx.canvas.clientHeight;
  }
  
  const outerLipIndices = [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146, 61];
  const innerLipIndices = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 95, 88, 78];
  
  ctx.lineWidth = 3;
  ctx.strokeStyle = colorStyle === 'magenta' ? '#ff007f' : (colorStyle === 'red' ? '#ff3b30' : '#00f0ff');
  ctx.shadowBlur = 10;
  ctx.shadowColor = ctx.strokeStyle;
  
  // Draw Outer Lips
  ctx.beginPath();
  outerLipIndices.forEach((idx, i) => {
    const pt = landmarks[idx];
    if (i === 0) ctx.moveTo(pt.x * canvasWidth, pt.y * canvasHeight);
    else ctx.lineTo(pt.x * canvasWidth, pt.y * canvasHeight);
  });
  ctx.stroke();
  
  // Draw Inner Lips
  ctx.beginPath();
  innerLipIndices.forEach((idx, i) => {
    const pt = landmarks[idx];
    if (i === 0) ctx.moveTo(pt.x * canvasWidth, pt.y * canvasHeight);
    else ctx.lineTo(pt.x * canvasWidth, pt.y * canvasHeight);
  });
  ctx.stroke();
  
  ctx.shadowBlur = 0;
}

// ==========================================
// VIRTUAL 8x8 LED MATRIX PREVIEW (INSIDE-OUT)
// ==========================================
const matrixThemes = {
  0: [ // Peony Pink/Orange Theme
    [255, 0, 0],     // Center (Red)
    [255, 0, 127],   // Ring 1 (Pink)
    [255, 100, 0],   // Ring 2 (Orange)
    [255, 255, 255]  // Outer (White)
  ],
  1: [ // Sunset Blue/Purple Theme
    [10, 40, 200],   // Center
    [140, 0, 200],   // Ring 1
    [255, 80, 40],   // Ring 2
    [255, 180, 130]  // Outer
  ]
};

function initVirtualMatrix() {
  const container = document.getElementById('virtual-matrix');
  if (!container) return;
  
  container.innerHTML = '';
  for (let i = 0; i < 64; i++) {
    const dot = document.createElement('div');
    dot.className = 'led-dot';
    dot.id = `led-${i}`;
    container.appendChild(dot);
  }
}

function updateVirtualMatrix(volume) {
  // Compute ring expansion threshold brightness (0 to 255)
  const lb = [0, 0, 0, 0];
  
  if (volume > 5) {
    lb[0] = Math.min(255, Math.max(0, (volume - 5) / 35 * 205 + 50));
  }
  if (volume > 25) {
    lb[1] = Math.min(255, Math.max(0, (volume - 25) / 40 * 255));
  }
  if (volume > 50) {
    lb[2] = Math.min(255, Math.max(0, (volume - 50) / 35 * 255));
  }
  if (volume > 75) {
    lb[3] = Math.min(255, Math.max(0, (volume - 75) / 25 * 255));
  }
  
  for (let row = 0; row < 8; row++) {
    const distRow = (row < 4) ? (3 - row) : (row - 4);
    for (let col = 0; col < 8; col++) {
      const distCol = (col < 4) ? (3 - col) : (col - 4);
      const layer = Math.max(distRow, distCol);
      
      const ledIdx = row * 8 + col;
      const dot = document.getElementById(`led-${ledIdx}`);
      if (dot) {
        const opacity = lb[layer] / 255;
        if (opacity > 0) {
          dot.classList.add('active');
          const rgb = matrixThemes[state.theme][layer];
          
          // Replicate glowing gradient
          dot.style.background = `radial-gradient(circle at 35% 35%, rgb(${rgb.join(',')}) 0%, rgba(${rgb.join(',')}, 0.8) 70%)`;
          dot.style.boxShadow = `0 0 ${4 + opacity * 10}px rgb(${rgb.join(',')})`;
          dot.style.borderColor = `rgba(255, 255, 255, ${0.1 + opacity * 0.3})`;
          dot.style.opacity = opacity;
        } else {
          dot.classList.remove('active');
          dot.style.background = 'rgba(255, 255, 255, 0.03)';
          dot.style.boxShadow = 'none';
          dot.style.borderColor = 'rgba(255, 255, 255, 0.03)';
          dot.style.opacity = 0.1; // Dim look
        }
      }
    }
  }
}

// Start application
window.onload = init;
