import { captureVideoFrame } from './utils.js';

export function pickSupportedAudioMimeType() {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/mp4',
    'audio/mp4;codecs=mp4a.40.2',
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus'
  ];
  for (const type of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(type)) return type;
    } catch {
      // Ignore
    }
  }
  return '';
}

export function cleanAudioMimeType(mimeType) {
  const base = String(mimeType || '').split(';')[0].trim().toLowerCase();
  return base || 'audio/mp4';
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to encode audio recording'));
    reader.onload = () => {
      const str = String(reader.result || '');
      const idx = str.indexOf(',');
      resolve(idx >= 0 ? str.slice(idx + 1) : str);
    };
    reader.readAsDataURL(blob);
  });
}

export class MediaCaptureController {
  constructor() {
    this.stream = null;
    this.facingMode = 'environment';
    this.isRecording = false;
    this.mediaRecorder = null;
    this.audioChunks = [];
    this.selectedAudioMime = '';
    this.recognition = null;
    this.finalTranscript = '';
    this.rollingFrames = [];
    this.frameTimer = null;
    this.tickTimer = null;
    this.recordStartMs = 0;
  }

  get hasActiveStream() {
    return Boolean(this.stream && this.stream.getTracks().some((t) => t.readyState === 'live'));
  }

  get hasAudioTrack() {
    return Boolean(this.stream && this.stream.getAudioTracks().some((t) => t.readyState === 'live'));
  }

  async startCamera(videoEl, { facingMode = this.facingMode } = {}) {
    this.stopCamera(videoEl);
    this.facingMode = facingMode;

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Camera and microphone APIs are unavailable in this browser context.');
    }

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: facingMode },
          width: { ideal: 1280 },
          height: { ideal: 720 }
        },
        audio: true
      });
    } catch {
      // Fallback: try video-only if mic permission denied, then generic video
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: facingMode } },
          audio: false
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }
    }

    this.stream = stream;
    if (videoEl) {
      videoEl.playsInline = true;
      videoEl.muted = true;
      videoEl.autoplay = true;
      videoEl.setAttribute('playsinline', '');
      videoEl.setAttribute('webkit-playsinline', '');
      videoEl.setAttribute('muted', '');
      videoEl.srcObject = stream;
      try {
        await videoEl.play();
      } catch {
        // iOS may start playback automatically via autoplay attribute
      }
    }

    return {
      hasVideo: stream.getVideoTracks().length > 0,
      hasAudio: stream.getAudioTracks().length > 0
    };
  }

  stopCamera(videoEl) {
    clearInterval(this.frameTimer);
    clearInterval(this.tickTimer);
    if (this.recognition) {
      try {
        this.recognition.stop();
      } catch {
        // Ignore
      }
      this.recognition = null;
    }
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      try {
        this.mediaRecorder.stop();
      } catch {
        // Ignore
      }
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore
        }
      }
      this.stream = null;
    }
    if (videoEl) {
      videoEl.srcObject = null;
    }
    this.isRecording = false;
  }

  startSpeechRecognition({ initialText = '', onTranscriptUpdate }) {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) return false;

    this.finalTranscript = initialText ? initialText.trim() : '';
    try {
      const rec = new SpeechRec();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = navigator.language || 'en-US';

      rec.onresult = (event) => {
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const text = event.results[i][0]?.transcript || '';
          if (event.results[i].isFinal) {
            this.finalTranscript = `${this.finalTranscript} ${text}`.trim();
          } else {
            interim += text;
          }
        }
        const combined = `${this.finalTranscript} ${interim}`.trim();
        if (onTranscriptUpdate) onTranscriptUpdate(combined);
      };

      rec.onerror = () => {
        // Raw MediaRecorder audio remains available as fallback
      };

      rec.start();
      this.recognition = rec;
      return true;
    } catch {
      return false;
    }
  }

  startRecording({ videoEl, initialTranscript = '', onTranscriptUpdate, onFrameProgress, onTimerTick }) {
    if (this.isRecording) return;
    this.isRecording = true;
    this.rollingFrames = [];
    this.audioChunks = [];
    this.recordStartMs = Date.now();
    this.finalTranscript = initialTranscript ? initialTranscript.trim() : '';

    // Capture start frame immediately
    const firstFrame = captureVideoFrame(videoEl, 1024, 0.8);
    if (firstFrame) this.rollingFrames.push(firstFrame);
    if (onFrameProgress) onFrameProgress(Math.min(3, this.rollingFrames.length));

    // Sample frames during scan so start/mid/end are evenly represented
    this.frameTimer = setInterval(() => {
      if (!this.isRecording) return;
      const frame = captureVideoFrame(videoEl, 1024, 0.8);
      if (frame) {
        if (this.rollingFrames.length >= 24) {
          // Keep first frame, thin middle
          this.rollingFrames.splice(1, 1);
        }
        this.rollingFrames.push(frame);
        if (onFrameProgress) onFrameProgress(Math.min(3, this.rollingFrames.length));
      }
    }, 750);

    this.tickTimer = setInterval(() => {
      if (onTimerTick) {
        const sec = Math.max(0, Math.floor((Date.now() - this.recordStartMs) / 1000));
        onTimerTick(sec);
      }
    }, 250);

    // Start live speech-to-text if supported
    this.startSpeechRecognition({ initialText: initialTranscript, onTranscriptUpdate });

    // Start raw audio MediaRecorder
    if (this.hasAudioTrack && typeof MediaRecorder !== 'undefined') {
      try {
        const audioStream = new MediaStream(this.stream.getAudioTracks());
        const preferredMime = pickSupportedAudioMimeType();
        this.selectedAudioMime = preferredMime;
        const options = preferredMime ? { mimeType: preferredMime } : undefined;
        const recorder = new MediaRecorder(audioStream, options);
        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            this.audioChunks.push(ev.data);
          }
        };
        recorder.start(250);
        this.mediaRecorder = recorder;
      } catch {
        this.mediaRecorder = null;
      }
    }
  }

  async stopRecording(videoEl) {
    if (!this.isRecording) return null;
    this.isRecording = false;
    clearInterval(this.frameTimer);
    clearInterval(this.tickTimer);

    const durationSec = Math.max(1, Math.round((Date.now() - this.recordStartMs) / 1000));

    // Capture end frame
    const endFrame = captureVideoFrame(videoEl, 1024, 0.8);
    if (endFrame) this.rollingFrames.push(endFrame);

    // Stop speech recognition
    if (this.recognition) {
      try {
        this.recognition.stop();
      } catch {
        // Ignore
      }
      this.recognition = null;
    }

    // Stop MediaRecorder and collect audio blob
    let audio = null;
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      const recorder = this.mediaRecorder;
      await new Promise((resolve) => {
        recorder.onstop = () => resolve();
        recorder.onerror = () => resolve();
        try {
          recorder.stop();
        } catch {
          resolve();
        }
      });
      if (this.audioChunks.length > 0) {
        const rawMime = recorder.mimeType || this.selectedAudioMime || 'audio/mp4';
        const cleanMime = cleanAudioMimeType(rawMime);
        const blob = new Blob(this.audioChunks, { type: cleanMime });
        if (blob.size > 0) {
          const base64 = await blobToBase64(blob);
          const blobUrl = URL.createObjectURL(blob);
          audio = {
            base64,
            mimeType: cleanMime,
            durationSec,
            sizeBytes: blob.size,
            blobUrl
          };
        }
      }
    }
    this.mediaRecorder = null;

    // Pick 3 evenly spaced JPEG frames: start, mid-scan, end
    let frames = [];
    const n = this.rollingFrames.length;
    if (n === 1) {
      frames = [this.rollingFrames[0]];
    } else if (n === 2) {
      frames = [this.rollingFrames[0], this.rollingFrames[1]];
    } else if (n >= 3) {
      const midIdx = Math.floor((n - 1) / 2);
      frames = [this.rollingFrames[0], this.rollingFrames[midIdx], this.rollingFrames[n - 1]];
    }

    return {
      frames,
      transcript: this.finalTranscript.trim(),
      audio
    };
  }
}
