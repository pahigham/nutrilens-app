import { DEFAULT_GEMINI_MODEL, MEAL_TYPES, NUTRIENTS } from '../constants.js';
import {
  CUSTOM_FOOD_ICON_CHOICES,
  FOOD_CATEGORIES,
  getAllAvailableFoods,
  getCategoryDefaultIcon,
  isBuiltInFoodId,
  resolveFoodIcon,
  scaleFoodToMealItem,
  searchFoods
} from '../foods.js';
import { analyzeMealWithGemini, reanalyzeMealWithGemini } from '../gemini.js';
import { MediaCaptureController } from '../media.js';
import { computeMealTotals } from '../nutrition.js';
import {
  captureVideoFrame,
  compressDataUrl,
  createEmptyNutrients,
  escapeHtml,
  fileToCompressedJpeg,
  generateId,
  normalizeNutrients,
  roundTo,
  suggestMealTypeByHour,
  toLocalDateKey,
  toLocalDateTimeInputValue
} from '../utils.js';

export class LogMealView {
  constructor(container, ctx) {
    this.container = container;
    this.ctx = ctx;
    this.media = new MediaCaptureController();
    this.mode = 'camera'; // 'camera' | 'upload' | 'text'
    this.frames = [];
    this.audio = null;
    this.transcript = '';
    this.mealTypeHint = suggestMealTypeByHour();
    this.analyzing = false;
    this.cameraActive = false;
    this.cameraStatusMsg = '';
    this.frameProgress = 0;
    this.recSeconds = 0;
    this.pointerDownTime = 0;
    this.holdStarted = false;
    this.reviewDraft = null;
    this.editingMealId = null;
    this.showAllNutrients = false;
    this.correctiveNote = '';
    this.quickQuery = '';
    this.quickCategory = 'all';
    this.quickTray = [];
    this.quickMealName = '';
    this.reviewScaleByWeight = true;
    this.reviewItemScaleRefs = new Map();
  }

  onDeactivate() {
    if (this.cameraActive || this.media.hasActiveStream) {
      const vid = this.container.querySelector('#vf-video');
      this.media.stopCamera(vid);
      this.cameraActive = false;
    }
  }

  loadMealForEdit(meal) {
    this.onDeactivate();
    this.reviewItemScaleRefs.clear();
    this.editingMealId = meal.id;
    this.frames = [];
    this.audio = null;
    this.transcript = meal.transcript || '';
    this.correctiveNote = '';
    this.reviewDraft = {
      mealName: meal.mealName || 'Meal',
      mealType: meal.mealType || 'snack',
      icon: meal.icon || '',
      timestamp: meal.timestamp || Date.now(),
      portionPercent: meal.portionPercent ?? 100,
      confidence: meal.confidence || 'medium',
      confidenceReason: meal.confidenceReason || '',
      assumptions: [...(meal.assumptions || [])],
      thumbnailDataUrl: meal.thumbnailDataUrl || '',
      items: (meal.items || []).map((it) => ({
        id: it.id || generateId('item'),
        name: it.name || 'Item',
        icon: it.icon || '',
        portionDescription: it.portionDescription || '1 serving',
        estimatedGrams: Number(it.estimatedGrams) || 0,
        nutrients: normalizeNutrients(it.nutrients)
      }))
    };
    this.render();
  }

  startBlankManualMeal() {
    this.reviewItemScaleRefs.clear();
    this.editingMealId = null;
    this.reviewDraft = {
      mealName: 'Custom Meal',
      mealType: this.mealTypeHint || suggestMealTypeByHour(),
      timestamp: Date.now(),
      portionPercent: 100,
      confidence: 'high',
      confidenceReason: 'Manual entry',
      assumptions: [],
      thumbnailDataUrl: this.frames[0]?.dataUrl || '',
      items: [
        {
          id: generateId('item'),
          name: 'Food item',
          portionDescription: '1 serving',
          estimatedGrams: 150,
          nutrients: createEmptyNutrients()
        }
      ]
    };
    this.render();
  }

  resetDraft({ skipRender = false } = {}) {
    this.reviewItemScaleRefs.clear();
    this.editingMealId = null;
    this.reviewDraft = null;
    this.frames = [];
    if (this.audio?.blobUrl) URL.revokeObjectURL(this.audio.blobUrl);
    this.audio = null;
    this.transcript = '';
    this.correctiveNote = '';
    this.frameProgress = 0;
    this.recSeconds = 0;
    this.quickTray = [];
    this.quickMealName = '';
    this.quickQuery = '';
    if (!skipRender) this.render();
  }

  cancelReview() {
    this.onDeactivate();
    if (this.editingMealId) {
      this.resetDraft({ skipRender: true });
      this.ctx.navigate('today');
      return;
    }
    this.resetDraft();
  }

  getActiveModel() {
    const { settings } = this.ctx.getState();
    if (settings.geminiModel === 'custom' && settings.customGeminiModel) {
      return settings.customGeminiModel.trim();
    }
    return settings.geminiModel || DEFAULT_GEMINI_MODEL;
  }

  async runAnalysis() {
    const state = this.ctx.getState();
    const apiKey = state.secrets?.geminiApiKey;
    const model = this.getActiveModel();

    if (!apiKey) {
      this.ctx.toast('Add your Gemini API key in Settings to analyze meals with AI.', 'warning');
      this.ctx.navigate('settings');
      return;
    }

    if (this.frames.length === 0 && !this.audio && !this.transcript.trim()) {
      this.ctx.toast('Capture frames, record audio, upload a photo, or describe your meal first.', 'warning');
      return;
    }

    this.analyzing = true;
    this.render();

    try {
      const result = await analyzeMealWithGemini({
        apiKey,
        model,
        frames: this.frames,
        audio: this.audio,
        transcript: this.transcript.trim(),
        mealTypeHint: this.mealTypeHint,
        dietaryPattern: state.profile.dietaryPattern,
        meals: state.meals,
        aiMemory: state.aiMemory,
        useMemory: state.settings?.aiMemoryEnabled !== false
      });

      const thumb = this.frames[0]?.dataUrl
        ? await compressDataUrl(this.frames[0].dataUrl, 240, 0.65)
        : '';

      if (!this.transcript.trim() && result.transcribedAudio) {
        this.transcript = result.transcribedAudio;
      }

      this.reviewDraft = {
        mealName: result.mealName,
        mealType: result.suggestedMealType || this.mealTypeHint,
        timestamp: Date.now(),
        portionPercent: 100,
        confidence: result.confidence,
        confidenceReason: result.confidenceReason,
        assumptions: result.assumptions,
        thumbnailDataUrl: thumb,
        items: result.items,
        learnedNotes: (result.learnedNotes || []).map((ln) => ({ ...ln, selected: true }))
      };
      this.onDeactivate();
      this.ctx.toast('Meal analyzed! Review portions & details below.', 'success');
    } catch (err) {
      this.ctx.toast(err.message || 'Gemini analysis failed.', 'error');
    } finally {
      this.analyzing = false;
      this.render();
    }
  }

  async runReanalysis() {
    if (!this.reviewDraft) return;
    if (!this.correctiveNote.trim()) {
      this.ctx.toast('Enter a corrective note first (e.g. "half the rice, cooked in butter").', 'warning');
      return;
    }
    const state = this.ctx.getState();
    const apiKey = state.secrets?.geminiApiKey;
    if (!apiKey) {
      this.ctx.toast('Add your Gemini API key in Settings first.', 'warning');
      return;
    }

    this.analyzing = true;
    this.render();
    try {
      const revised = await reanalyzeMealWithGemini({
        apiKey,
        model: this.getActiveModel(),
        frames: this.frames,
        audio: this.audio,
        transcript: this.transcript,
        previousAnalysis: {
          mealName: this.reviewDraft.mealName,
          assumptions: this.reviewDraft.assumptions,
          items: this.reviewDraft.items.map((it) => ({
            name: it.name,
            portionDescription: it.portionDescription,
            estimatedGrams: it.estimatedGrams,
            ...it.nutrients
          }))
        },
        correctiveNote: this.correctiveNote.trim(),
        dietaryPattern: state.profile.dietaryPattern,
        meals: state.meals,
        aiMemory: state.aiMemory,
        useMemory: state.settings?.aiMemoryEnabled !== false
      });

      this.reviewDraft = {
        ...this.reviewDraft,
        mealName: revised.mealName || this.reviewDraft.mealName,
        confidence: revised.confidence,
        confidenceReason: revised.confidenceReason,
        assumptions: revised.assumptions,
        items: revised.items,
        learnedNotes: (revised.learnedNotes && revised.learnedNotes.length > 0)
          ? revised.learnedNotes.map((ln) => ({ ...ln, selected: true }))
          : (this.reviewDraft.learnedNotes || [])
      };
      this.reviewItemScaleRefs.clear();
      this.correctiveNote = '';
      this.ctx.toast('Updated analysis with your correction.', 'success');
    } catch (err) {
      this.ctx.toast(err.message || 'Re-analysis failed.', 'error');
    } finally {
      this.analyzing = false;
      this.render();
    }
  }

  async saveReviewedMeal() {
    if (!this.reviewDraft) return;
    const ts = Number(this.reviewDraft.timestamp) || Date.now();
    const thumb =
      this.reviewDraft.thumbnailDataUrl ||
      (this.frames[0]?.dataUrl ? await compressDataUrl(this.frames[0].dataUrl, 240, 0.65) : '');

    const meal = {
      id: this.editingMealId || generateId('meal'),
      timestamp: ts,
      dateKey: toLocalDateKey(ts),
      mealType: this.reviewDraft.mealType || 'snack',
      mealName: (this.reviewDraft.mealName || 'Logged Meal').trim(),
      icon: this.reviewDraft.icon || '',
      portionPercent: Number(this.reviewDraft.portionPercent ?? 100),
      thumbnailDataUrl: thumb,
      transcript: this.transcript.trim(),
      confidence: this.reviewDraft.confidence || 'medium',
      confidenceReason: this.reviewDraft.confidenceReason || '',
      assumptions: this.reviewDraft.assumptions || [],
      items: (this.reviewDraft.items || []).map((it) => ({
        id: it.id || generateId('item'),
        name: String(it.name || 'Food').trim(),
        icon: it.icon || '',
        portionDescription: String(it.portionDescription || '').trim(),
        estimatedGrams: Number(it.estimatedGrams) || 0,
        nutrients: normalizeNutrients(it.nutrients)
      }))
    };

    await this.ctx.saveMeal(meal);

    const selectedNotes = (this.reviewDraft.learnedNotes || []).filter(
      (ln) => ln && ln.selected && ln.foodName && ln.note
    );
    for (const ln of selectedNotes) {
      await this.ctx.saveAIMemoryNote(
        {
          foodName: ln.foodName,
          referencePortion: ln.referencePortion || '1 serving',
          note: ln.note,
          source: 'label'
        },
        { silent: true }
      );
    }
    if (selectedNotes.length > 0) {
      this.ctx.toast(`Remembered ${selectedNotes.length} label note(s) for future AI scans.`, 'info');
    }

    this.resetDraft();
    this.ctx.navigate('today');
  }

  render() {
    if (this.reviewDraft) {
      this.renderReviewEditor();
      return;
    }

    const { secrets } = this.ctx.getState();
    const hasKey = Boolean(secrets?.geminiApiKey);
    const activeModel = this.getActiveModel();
    const speechAvailable = Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);

    this.container.innerHTML = `
      ${!hasKey ? `
        <div class="card card-muted">
          <div class="banner-content">
            <span class="small"><strong>Gemini API Key Not Set:</strong> Add your key in Settings for AI meal analysis, or use <strong>Quick Foods</strong> / <strong>Manual Entry</strong>.</span>
            <button type="button" id="btn-goto-settings-key" class="btn btn-xs btn-primary">Open Settings</button>
          </div>
        </div>
      ` : ''}

      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Capture Meal</h2>
            <p class="card-subtitle">${this.mode === 'quick' ? 'Instant offline logging — no Gemini API call needed' : `Model: <code>${escapeHtml(activeModel)}</code>`}</p>
          </div>
          <div class="btn-row">
            <button type="button" id="btn-back-today" class="btn btn-xs btn-ghost">← Today</button>
            <button type="button" id="btn-manual-entry" class="btn btn-xs btn-secondary">+ Manual Entry</button>
          </div>
        </div>

        <div class="segmented" role="tablist" aria-label="Capture Mode">
          <button type="button" class="seg-btn ${this.mode === 'quick' ? 'active' : ''}" data-mode="quick">Quick Foods</button>
          <button type="button" class="seg-btn ${this.mode === 'camera' ? 'active' : ''}" data-mode="camera">Camera</button>
          <button type="button" class="seg-btn ${this.mode === 'upload' ? 'active' : ''}" data-mode="upload">Photo</button>
          <button type="button" class="seg-btn ${this.mode === 'text' ? 'active' : ''}" data-mode="text">Text AI</button>
        </div>

        ${this.mode === 'quick' ? this.renderQuickFoodsSection() : ''}

        ${this.mode === 'camera' ? `
          <div style="margin-top: 12px;">
            <div class="viewfinder-box">
              <video id="vf-video" class="viewfinder-video" playsinline autoplay muted></video>
              <div class="viewfinder-overlay ${this.cameraActive ? '' : 'hidden'}">
                <div class="viewfinder-top">
                  <span id="vf-rec-badge" class="vf-pill ${this.media.isRecording ? 'vf-pill-rec' : ''}">
                    ${this.media.isRecording ? `REC • <span id="vf-rec-sec">${this.recSeconds}s</span>` : 'Live Viewfinder'}
                  </span>
                  <span id="vf-frame-badge" class="vf-pill num">Frames: ${this.media.isRecording ? `${this.frameProgress}/3` : `${this.frames.length}/3`}</span>
                </div>
                <div class="btn-row" style="justify-content: flex-end; pointer-events: auto;">
                  <button type="button" id="btn-flip-cam" class="btn btn-xs btn-secondary">Flip Camera</button>
                  <button type="button" id="btn-stop-cam" class="btn btn-xs btn-secondary">Stop</button>
                </div>
              </div>
              <div id="vf-placeholder" class="viewfinder-placeholder ${this.cameraActive ? 'hidden' : ''}">
                <div style="font-size: 1.8rem;">📷🎙️</div>
                <div><strong>Rear Camera + Microphone</strong></div>
                <div class="small" style="max-width: 280px; opacity: 0.9;">Pan slowly over your plate while describing ingredients &amp; cooking oils. We capture 3 evenly spaced frames + voice.</div>
                ${this.cameraStatusMsg ? `<div class="small" style="color: #fca5a5;">${escapeHtml(this.cameraStatusMsg)}</div>` : ''}
                <button type="button" id="btn-start-cam" class="btn btn-primary">Enable Camera &amp; Mic</button>
              </div>
            </div>

            <div class="record-controls">
              <button type="button" id="btn-record-meal" class="btn-record ${this.media.isRecording ? 'recording' : ''}" ${!this.cameraActive ? 'disabled' : ''}>
                <span class="rec-dot"></span>
                <span id="btn-record-label">${this.media.isRecording ? 'Stop Recording (3/3 frames)' : 'Hold or Tap: Record Meal'}</span>
              </button>
              <div class="btn-row">
                <button type="button" id="btn-snap-single" class="btn btn-xs btn-secondary" ${!this.cameraActive || this.media.isRecording ? 'disabled' : ''}>Snap Single Photo</button>
                <span class="small muted">${speechAvailable ? 'Live speech-to-text + raw audio active' : 'Raw audio recording ready (SpeechRecognition N/A)'}</span>
              </div>
            </div>
          </div>
        ` : ''}

        ${this.mode === 'upload' ? `
          <div style="margin-top: 12px;" class="form-grid">
            <div class="field">
              <label class="field-label" for="input-photo-upload">Upload up to 3 meal photos</label>
              <input id="input-photo-upload" type="file" accept="image/*" multiple class="input">
            </div>
          </div>
        ` : ''}

        ${this.mode !== 'quick' ? `
          ${this.frames.length > 0 ? `
            <div style="margin-top: 12px;">
              <div class="section-label">Captured Frames (${this.frames.length}/3)</div>
              <div class="frames-strip">
                ${this.frames.map((f, idx) => `
                  <div class="frame-tile">
                    <img src="${f.dataUrl}" alt="Meal frame ${idx + 1}">
                    <span class="frame-tag">${idx === 0 ? 'Start' : idx === 1 && this.frames.length === 3 ? 'Mid' : 'End'}</span>
                    <button type="button" class="frame-del" data-remove-frame="${idx}" aria-label="Remove frame">×</button>
                  </div>
                `).join('')}
              </div>
            </div>
          ` : ''}

          ${this.audio ? `
            <div class="audio-pill" style="margin-top: 10px;">
              <div class="small">
                <strong>Voice Clip</strong> (${this.audio.durationSec}s • <code>${escapeHtml(this.audio.mimeType)}</code>)
              </div>
              <audio controls src="${this.audio.blobUrl}"></audio>
              <button type="button" id="btn-clear-audio" class="btn btn-xs btn-ghost">Remove</button>
            </div>
          ` : ''}

          <div class="field" style="margin-top: 12px;">
            <div class="date-bar">
              <label class="field-label" for="input-transcript">Spoken / Written Meal Description (Editable)</label>
              ${this.mode === 'text' && speechAvailable ? `<button type="button" id="btn-dictate-text" class="btn btn-xs btn-secondary">🎙️ Dictate</button>` : ''}
            </div>
            <textarea id="input-transcript" class="textarea" placeholder="e.g., Bowl of oatmeal with 1 tbsp peanut butter, half a banana, and oat milk. Cooked eggs in 1 tsp olive oil...">${escapeHtml(this.transcript)}</textarea>
          </div>

          <div class="form-grid form-grid-2" style="margin-top: 12px; align-items: end;">
            <div class="field">
              <label class="field-label" for="select-meal-type">Meal Slot</label>
              <select id="select-meal-type" class="select">
                ${MEAL_TYPES.map((t) => `<option value="${t.id}" ${this.mealTypeHint === t.id ? 'selected' : ''}>${t.label}</option>`).join('')}
              </select>
            </div>
            <button type="button" id="btn-analyze-meal" class="btn btn-primary" ${this.analyzing ? 'disabled' : ''}>
              ${this.analyzing ? '<span class="spinner"></span> Analyzing with Gemini…' : 'Analyze Meal with Gemini'}
            </button>
          </div>
        ` : ''}
      </div>
    `;

    this.bindCaptureEvents();
    if (this.mode === 'quick') {
      this.renderQuickTray();
      this.renderQuickFoodResults();
    }
    if (this.cameraActive && this.media.hasActiveStream) {
      const vid = this.container.querySelector('#vf-video');
      if (vid && vid.srcObject !== this.media.stream) {
        vid.playsInline = true;
        vid.muted = true;
        vid.autoplay = true;
        vid.srcObject = this.media.stream;
        vid.play().catch(() => {});
      }
    }
  }

  bindCaptureEvents() {
    this.container.querySelector('#btn-goto-settings-key')?.addEventListener('click', () => this.ctx.navigate('settings'));
    this.container.querySelector('#btn-back-today')?.addEventListener('click', () => {
      this.onDeactivate();
      this.resetDraft({ skipRender: true });
      this.ctx.navigate('today');
    });
    this.container.querySelector('#btn-manual-entry')?.addEventListener('click', () => this.startBlankManualMeal());

    this.container.querySelectorAll('[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextMode = btn.getAttribute('data-mode');
        if (nextMode === this.mode) return;
        if (this.mode === 'camera') this.onDeactivate();
        this.mode = nextMode;
        this.render();
      });
    });

    this.container.querySelector('#btn-start-cam')?.addEventListener('click', async () => {
      const vid = this.container.querySelector('#vf-video');
      this.cameraStatusMsg = '';
      try {
        const res = await this.media.startCamera(vid, { facingMode: this.media.facingMode });
        this.cameraActive = true;
        if (!res.hasAudio) {
          this.ctx.toast('Camera enabled without microphone. You can still type descriptions.', 'warning');
        }
        this.render();
      } catch (err) {
        this.cameraStatusMsg = err.message || 'Permission denied or unavailable.';
        this.render();
      }
    });

    this.container.querySelector('#btn-flip-cam')?.addEventListener('click', async () => {
      const vid = this.container.querySelector('#vf-video');
      const nextFacing = this.media.facingMode === 'environment' ? 'user' : 'environment';
      try {
        await this.media.startCamera(vid, { facingMode: nextFacing });
        this.cameraActive = true;
        this.render();
      } catch (err) {
        this.ctx.toast(err.message || 'Could not switch camera.', 'error');
      }
    });

    this.container.querySelector('#btn-stop-cam')?.addEventListener('click', () => {
      this.onDeactivate();
      this.render();
    });

    this.container.querySelector('#btn-snap-single')?.addEventListener('click', () => {
      const vid = this.container.querySelector('#vf-video');
      const frame = captureVideoFrame(vid, 1024, 0.82);
      if (frame) {
        this.frames = [...this.frames, frame].slice(-3);
        this.render();
      }
    });

    // Hold-or-Toggle Record Meal button
    const recBtn = this.container.querySelector('#btn-record-meal');
    if (recBtn) {
      const startRec = () => {
        const vid = this.container.querySelector('#vf-video');
        this.recSeconds = 0;
        this.frameProgress = 1;
        this.media.startRecording({
          videoEl: vid,
          initialTranscript: this.transcript,
          onTranscriptUpdate: (text) => {
            this.transcript = text;
            const ta = this.container.querySelector('#input-transcript');
            if (ta && document.activeElement !== ta) ta.value = text;
          },
          onFrameProgress: (count) => {
            this.frameProgress = count;
            const badge = this.container.querySelector('#vf-frame-badge');
            if (badge) badge.textContent = `Frames: ${count}/3`;
          },
          onTimerTick: (sec) => {
            this.recSeconds = sec;
            const secEl = this.container.querySelector('#vf-rec-sec');
            if (secEl) secEl.textContent = `${sec}s`;
          }
        });
        recBtn.classList.add('recording');
        const lbl = this.container.querySelector('#btn-record-label');
        if (lbl) lbl.textContent = 'Recording… Tap or Release to Stop';
        const badge = this.container.querySelector('#vf-rec-badge');
        if (badge) {
          badge.classList.add('vf-pill-rec');
          badge.innerHTML = `REC • <span id="vf-rec-sec">${this.recSeconds}s</span>`;
        }
      };

      const finishRec = async () => {
        const vid = this.container.querySelector('#vf-video');
        const out = await this.media.stopRecording(vid);
        if (out) {
          if (out.frames.length) this.frames = out.frames;
          if (out.transcript) this.transcript = out.transcript;
          if (out.audio) {
            if (this.audio?.blobUrl) URL.revokeObjectURL(this.audio.blobUrl);
            this.audio = out.audio;
          }
        }
        this.render();
      };

      recBtn.addEventListener('pointerdown', (e) => {
        if (recBtn.disabled) return;
        e.preventDefault();
        this.pointerDownTime = Date.now();
        if (!this.media.isRecording) {
          this.holdStarted = true;
          startRec();
        } else {
          this.holdStarted = false;
        }
      });

      recBtn.addEventListener('pointerup', async (e) => {
        if (recBtn.disabled) return;
        e.preventDefault();
        const heldMs = Date.now() - this.pointerDownTime;
        if (this.holdStarted) {
          // If held >= 450ms, treat as press-and-hold and stop on release; otherwise stay recording (toggle mode)
          if (heldMs >= 450 && this.media.isRecording) {
            await finishRec();
          }
        } else if (this.media.isRecording) {
          await finishRec();
        }
      });
    }

    this.container.querySelector('#input-photo-upload')?.addEventListener('change', async (e) => {
      const files = Array.from(e.target.files || []).slice(0, 3);
      if (!files.length) return;
      try {
        const compressed = await Promise.all(files.map((f) => fileToCompressedJpeg(f, 1024, 0.82)));
        this.frames = [...this.frames, ...compressed].slice(0, 3);
        this.render();
      } catch (err) {
        this.ctx.toast(err.message || 'Could not process selected photo.', 'error');
      }
    });

    this.container.querySelectorAll('[data-remove-frame]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-remove-frame'));
        this.frames.splice(idx, 1);
        this.render();
      });
    });

    this.container.querySelector('#btn-clear-audio')?.addEventListener('click', () => {
      if (this.audio?.blobUrl) URL.revokeObjectURL(this.audio.blobUrl);
      this.audio = null;
      this.render();
    });

    this.container.querySelector('#input-transcript')?.addEventListener('input', (e) => {
      this.transcript = e.target.value;
    });

    this.container.querySelector('#btn-dictate-text')?.addEventListener('click', () => {
      if (this.media.recognition) {
        try { this.media.recognition.stop(); } catch {}
        this.media.recognition = null;
        this.ctx.toast('Stopped dictation.');
        return;
      }
      const started = this.media.startSpeechRecognition({
        initialText: this.transcript,
        onTranscriptUpdate: (t) => {
          this.transcript = t;
          const ta = this.container.querySelector('#input-transcript');
          if (ta) ta.value = t;
        }
      });
      if (started) this.ctx.toast('Listening… speak your meal description.');
    });

    this.container.querySelector('#select-meal-type')?.addEventListener('change', (e) => {
      this.mealTypeHint = e.target.value;
    });

    this.container.querySelector('#btn-analyze-meal')?.addEventListener('click', () => this.runAnalysis());
    if (this.mode === 'quick') {
      this.bindQuickFoodEvents();
    }
  }

  renderQuickFoodsSection() {
    const customCount = (this.ctx.getState().customFoods || []).length;
    return `
      <div class="quick-foods-wrap">
        <div class="form-grid form-grid-2" style="align-items: end;">
          <div class="field">
            <label class="field-label" for="quick-meal-type">Meal Slot</label>
            <select id="quick-meal-type" class="select">
              ${MEAL_TYPES.map((t) => `<option value="${t.id}" ${this.mealTypeHint === t.id ? 'selected' : ''}>${t.label}</option>`).join('')}
            </select>
          </div>
          <button type="button" id="btn-new-custom-food" class="btn btn-secondary">+ Custom Food</button>
        </div>

        <div class="field">
          <label class="field-label" for="quick-food-search">Search Everyday Foods</label>
          <div class="quick-search-wrap">
            <input
              id="quick-food-search"
              type="search"
              class="input"
              autocomplete="off"
              placeholder="Type a food (e.g. banana, cheese, toast, crackers)…"
              value="${escapeHtml(this.quickQuery)}"
            >
            ${this.quickQuery ? `<button type="button" id="btn-clear-quick-search" class="btn btn-xs btn-ghost">Clear</button>` : ''}
          </div>
          <div class="small muted">Press <strong>Enter</strong> to add the top match, tap <strong>Log</strong> for 1-tap logging, or <strong>+ Add</strong> to combine items.</div>
        </div>

        <div id="quick-tray-root"></div>

        <div id="quick-cat-chips" class="chip-row">
          ${FOOD_CATEGORIES.map((c) => {
            const label = c.id === 'saved' && customCount > 0 ? `${c.label} (${customCount})` : c.label;
            return `<button type="button" class="chip ${this.quickCategory === c.id ? 'active' : ''}" data-quick-cat="${c.id}">${escapeHtml(label)}</button>`;
          }).join('')}
        </div>

        <div id="quick-food-results" class="quick-food-list"></div>
      </div>
    `;
  }

  getAvailableQuickFoods() {
    const customFoods = this.ctx.getState().customFoods || [];
    return getAllAvailableFoods(customFoods);
  }

  renderQuickTray() {
    const root = this.container.querySelector('#quick-tray-root');
    if (!root) return;
    if (this.quickTray.length === 0) {
      root.innerHTML = '';
      return;
    }

    const items = this.quickTray.map((entry) => scaleFoodToMealItem(entry.food, entry.qty));
    const totals = computeMealTotals({ portionPercent: 100, items });
    const defaultMealName = this.quickTray.map((e) => e.food.name).slice(0, 3).join(' + ') + (this.quickTray.length > 3 ? '…' : '');

    root.innerHTML = `
      <div class="quick-tray">
        <div class="date-bar">
          <strong>Selected Items (${this.quickTray.length})</strong>
          <strong class="num" style="color: var(--primary);">${totals.calories} kcal</strong>
        </div>

        <div class="meal-list">
          ${this.quickTray.map((entry, idx) => {
            const scaled = items[idx];
            return `
              <div class="quick-tray-row">
                <div class="quick-food-info">
                  <div><span class="quick-tray-icon" aria-hidden="true">${escapeHtml(entry.food.icon || getCategoryDefaultIcon(entry.food.category))}</span><strong>${escapeHtml(entry.food.name)}</strong></div>
                  <div class="small muted num">${escapeHtml(scaled.portionDescription)} • ${scaled.nutrients.calories} kcal</div>
                </div>
                <div class="qty-stepper">
                  <button type="button" class="qty-btn" data-tray-dec="${idx}" aria-label="Decrease quantity">−</button>
                  <span class="small num" style="min-width: 34px; text-align: center; font-weight: 700;">${roundTo(entry.qty, 2)}×</span>
                  <button type="button" class="qty-btn" data-tray-inc="${idx}" aria-label="Increase quantity">+</button>
                  <button type="button" class="btn btn-xs btn-ghost" data-tray-del="${idx}" aria-label="Remove item">×</button>
                </div>
              </div>
            `;
          }).join('')}
        </div>

        <div class="macro-pills">
          <span class="macro-pill num">Protein ${totals.protein}g</span>
          <span class="macro-pill num">Carbs ${totals.carbs}g</span>
          <span class="macro-pill num">Fat ${totals.fat}g</span>
          <span class="macro-pill num">Fiber ${totals.fiber}g</span>
        </div>

        <div class="field">
          <label class="field-label" for="quick-tray-meal-name">Meal Name (optional)</label>
          <input id="quick-tray-meal-name" type="text" class="input input-sm" placeholder="${escapeHtml(defaultMealName)}" value="${escapeHtml(this.quickMealName)}">
        </div>

        <div class="btn-row">
          <button type="button" id="btn-quick-log-tray" class="btn btn-sm btn-primary" style="flex: 1;">Log Meal (${totals.calories} kcal)</button>
          <button type="button" id="btn-quick-review-tray" class="btn btn-sm btn-secondary">Review &amp; Edit</button>
          <button type="button" id="btn-quick-clear-tray" class="btn btn-sm btn-ghost">Clear</button>
        </div>
      </div>
    `;

    root.querySelectorAll('[data-tray-dec]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-tray-dec'));
        const entry = this.quickTray[idx];
        if (!entry) return;
        entry.qty = roundTo(entry.qty - 0.5, 2);
        if (entry.qty <= 0) this.quickTray.splice(idx, 1);
        this.renderQuickTray();
      });
    });

    root.querySelectorAll('[data-tray-inc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-tray-inc'));
        const entry = this.quickTray[idx];
        if (!entry) return;
        entry.qty = roundTo(entry.qty + 0.5, 2);
        this.renderQuickTray();
      });
    });

    root.querySelectorAll('[data-tray-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-tray-del'));
        this.quickTray.splice(idx, 1);
        this.renderQuickTray();
      });
    });

    root.querySelector('#quick-tray-meal-name')?.addEventListener('input', (e) => {
      this.quickMealName = e.target.value;
    });

    root.querySelector('#btn-quick-log-tray')?.addEventListener('click', () => this.logQuickTray());
    root.querySelector('#btn-quick-review-tray')?.addEventListener('click', () => this.openQuickTrayInReview());
    root.querySelector('#btn-quick-clear-tray')?.addEventListener('click', () => {
      this.quickTray = [];
      this.quickMealName = '';
      this.renderQuickTray();
    });
  }

  renderQuickFoodResults() {
    const listEl = this.container.querySelector('#quick-food-results');
    if (!listEl) return;

    const allFoods = this.getAvailableQuickFoods();
    const matches = searchFoods(allFoods, this.quickQuery, this.quickCategory);

    if (matches.length === 0) {
      const qTrim = this.quickQuery.trim();
      listEl.innerHTML = `
        <div class="card-muted">
          <div class="small muted">
            ${this.quickCategory === 'saved' && !qTrim
              ? 'No custom foods saved yet. Tap "+ Custom Food" above or save an item from Review & Edit.'
              : `No matching foods found${qTrim ? ` for "${escapeHtml(qTrim)}"` : ''}.`}
          </div>
          ${qTrim ? `
            <div class="btn-row" style="margin-top: 10px;">
              <button type="button" id="btn-quick-create-from-query" class="btn btn-sm btn-primary">+ Create "${escapeHtml(qTrim)}" as Custom Food</button>
            </div>
          ` : ''}
        </div>
      `;
      listEl.querySelector('#btn-quick-create-from-query')?.addEventListener('click', () => {
        this.openCustomFoodModal(qTrim);
      });
      return;
    }

    listEl.innerHTML = matches.map((food) => `
      <div class="quick-food-row">
        <span class="quick-food-icon" aria-hidden="true">${escapeHtml(food.icon || getCategoryDefaultIcon(food.category))}</span>
        <div class="quick-food-info">
          <div class="alert-title-group">
            <strong>${escapeHtml(food.name)}</strong>
            ${food.custom ? '<span class="badge badge-info">Saved</span>' : ''}
            ${food.isOverride ? '<span class="badge badge-warning">Edited</span>' : ''}
          </div>
          <div class="small muted num">
            ${escapeHtml(food.portionDescription)}${food.estimatedGrams ? ` (${food.estimatedGrams}g)` : ''} • <strong>${food.nutrients.calories} kcal</strong> • P ${food.nutrients.protein}g • C ${food.nutrients.carbs}g • F ${food.nutrients.fat}g
          </div>
        </div>
        <div class="quick-food-actions">
          <button type="button" class="btn btn-xs btn-ghost" data-quick-edit="${escapeHtml(food.id)}">Edit</button>
          <button type="button" class="btn btn-xs btn-secondary" data-quick-add="${escapeHtml(food.id)}">+ Add</button>
          <button type="button" class="btn btn-xs btn-primary" data-quick-log="${escapeHtml(food.id)}">Log</button>
        </div>
      </div>
    `).join('');

    const foodById = new Map(matches.map((f) => [f.id, f]));

    listEl.querySelectorAll('[data-quick-edit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const food = foodById.get(btn.getAttribute('data-quick-edit'));
        if (food) this.openQuickFoodModal({ food });
      });
    });

    listEl.querySelectorAll('[data-quick-add]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const food = foodById.get(btn.getAttribute('data-quick-add'));
        if (food) this.addFoodToTray(food);
      });
    });

    listEl.querySelectorAll('[data-quick-log]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const food = foodById.get(btn.getAttribute('data-quick-log'));
        if (food) await this.quickLogSingleFood(food);
      });
    });
  }

  bindQuickFoodEvents() {
    this.container.querySelector('#quick-meal-type')?.addEventListener('change', (e) => {
      this.mealTypeHint = e.target.value;
    });

    this.container.querySelector('#btn-new-custom-food')?.addEventListener('click', () => {
      this.openCustomFoodModal(this.quickQuery.trim());
    });

    const searchInput = this.container.querySelector('#quick-food-search');
    searchInput?.addEventListener('input', (e) => {
      this.quickQuery = e.target.value;
      const clearBtn = this.container.querySelector('#btn-clear-quick-search');
      if (this.quickQuery && !clearBtn) {
        const wrap = this.container.querySelector('.quick-search-wrap');
        if (wrap) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.id = 'btn-clear-quick-search';
          btn.className = 'btn btn-xs btn-ghost';
          btn.textContent = 'Clear';
          btn.addEventListener('click', () => {
            this.quickQuery = '';
            searchInput.value = '';
            btn.remove();
            this.renderQuickFoodResults();
            searchInput.focus();
          });
          wrap.appendChild(btn);
        }
      } else if (!this.quickQuery && clearBtn) {
        clearBtn.remove();
      }
      this.renderQuickFoodResults();
    });

    searchInput?.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const topMatch = searchFoods(this.getAvailableQuickFoods(), this.quickQuery, this.quickCategory)[0];
      if (topMatch) {
        this.addFoodToTray(topMatch);
        this.quickQuery = '';
        searchInput.value = '';
        this.container.querySelector('#btn-clear-quick-search')?.remove();
        this.renderQuickFoodResults();
      }
    });

    this.container.querySelector('#btn-clear-quick-search')?.addEventListener('click', () => {
      this.quickQuery = '';
      if (searchInput) {
        searchInput.value = '';
        searchInput.focus();
      }
      this.container.querySelector('#btn-clear-quick-search')?.remove();
      this.renderQuickFoodResults();
    });

    this.container.querySelectorAll('[data-quick-cat]').forEach((chip) => {
      chip.addEventListener('click', () => {
        this.quickCategory = chip.getAttribute('data-quick-cat') || 'all';
        this.container.querySelectorAll('[data-quick-cat]').forEach((c) => {
          c.classList.toggle('active', c.getAttribute('data-quick-cat') === this.quickCategory);
        });
        this.renderQuickFoodResults();
      });
    });
  }

  addFoodToTray(food) {
    const existing = this.quickTray.find((e) => e.food.id === food.id);
    if (existing) {
      existing.qty = roundTo(existing.qty + 1, 2);
    } else {
      this.quickTray.push({ food, qty: 1 });
    }
    this.renderQuickTray();
    this.ctx.toast(`Added "${food.name}" to meal.`, 'success');
  }

  async quickLogSingleFood(food) {
    const now = Date.now();
    const item = scaleFoodToMealItem(food, 1);
    const meal = {
      id: generateId('meal'),
      timestamp: now,
      dateKey: toLocalDateKey(now),
      mealType: this.mealTypeHint || suggestMealTypeByHour(),
      mealName: food.name,
      icon: item.icon,
      portionPercent: 100,
      thumbnailDataUrl: '',
      transcript: '',
      confidence: 'high',
      confidenceReason: 'Logged from Quick Foods (offline)',
      assumptions: [],
      items: [item]
    };
    await this.ctx.saveMeal(meal);
    this.ctx.navigate('today');
  }

  async logQuickTray() {
    if (this.quickTray.length === 0) return;
    const now = Date.now();
    const items = this.quickTray.map((entry) => scaleFoodToMealItem(entry.food, entry.qty));
    const fallbackName =
      this.quickTray.map((e) => e.food.name).slice(0, 3).join(' + ') +
      (this.quickTray.length > 3 ? '…' : '');
    const meal = {
      id: generateId('meal'),
      timestamp: now,
      dateKey: toLocalDateKey(now),
      mealType: this.mealTypeHint || suggestMealTypeByHour(),
      mealName: this.quickMealName.trim() || fallbackName || 'Quick Meal',
      icon: items[0]?.icon || '',
      portionPercent: 100,
      thumbnailDataUrl: '',
      transcript: '',
      confidence: 'high',
      confidenceReason: 'Logged from Quick Foods (offline)',
      assumptions: [],
      items
    };
    await this.ctx.saveMeal(meal);
    this.quickTray = [];
    this.quickMealName = '';
    this.ctx.navigate('today');
  }

  openQuickTrayInReview() {
    if (this.quickTray.length === 0) return;
    const items = this.quickTray.map((entry) => scaleFoodToMealItem(entry.food, entry.qty));
    const fallbackName =
      this.quickTray.map((e) => e.food.name).slice(0, 3).join(' + ') +
      (this.quickTray.length > 3 ? '…' : '');
    this.editingMealId = null;
    this.reviewDraft = {
      mealName: this.quickMealName.trim() || fallbackName || 'Quick Meal',
      mealType: this.mealTypeHint || suggestMealTypeByHour(),
      icon: items[0]?.icon || '',
      timestamp: Date.now(),
      portionPercent: 100,
      confidence: 'high',
      confidenceReason: 'Built from Quick Foods (offline)',
      assumptions: [],
      thumbnailDataUrl: '',
      items
    };
    this.quickTray = [];
    this.quickMealName = '';
    this.render();
  }

  openCustomFoodModal(prefillName = '') {
    this.openQuickFoodModal({ prefillName });
  }

  openQuickFoodModal({ food = null, prefillName = '' } = {}) {
    const isEditing = Boolean(food);
    const isBuiltIn = Boolean(food && isBuiltInFoodId(food.id));
    const isOverride = Boolean(food?.isOverride);
    const isPureCustom = Boolean(food && !isBuiltIn);

    const editableCategories = FOOD_CATEGORIES.filter((c) => c.id !== 'all' && c.id !== 'saved');
    const initialCategory = food?.category || 'snacks';
    const baseGrams = food ? (Number(food.estimatedGrams) || 0) : 100;
    const baseNutrients = food ? normalizeNutrients(food.nutrients) : createEmptyNutrients();

    let selectedIcon = food
      ? (food.icon || getCategoryDefaultIcon(initialCategory))
      : getCategoryDefaultIcon(initialCategory);
    let userPickedIcon = isEditing;

    this.ctx.openModal(`
      <div class="card-header">
        <div>
          <h3 class="card-title">${isEditing ? 'Edit Quick Food' : 'Add Custom Quick Food'}</h3>
          ${isEditing ? `<p class="card-subtitle">Log a one-off adjustment below, or save changes permanently to update this Quick Food.</p>` : ''}
        </div>
        <button type="button" class="btn btn-xs btn-ghost" data-close-modal>Close</button>
      </div>
      <div class="form-grid">
        <div class="field">
          <label class="field-label" for="cf-name">Food Name</label>
          <input id="cf-name" type="text" class="input" placeholder="e.g., Large Banana" value="${escapeHtml(food ? food.name : prefillName)}">
        </div>
        <div class="field">
          <label class="field-label">Icon</label>
          <div class="icon-picker-row">
            ${CUSTOM_FOOD_ICON_CHOICES.map((ic) => `
              <button type="button" class="icon-choice-btn ${ic === selectedIcon ? 'active' : ''}" data-cf-icon="${ic}">${ic}</button>
            `).join('')}
          </div>
        </div>
        <div class="form-grid form-grid-3">
          <div class="field">
            <label class="field-label" for="cf-portion">Serving Size</label>
            <input id="cf-portion" type="text" class="input" value="${escapeHtml(food ? (food.portionDescription || '1 serving') : '1 serving')}">
          </div>
          <div class="field">
            <label class="field-label" for="cf-grams">Est. Grams (g)</label>
            <input id="cf-grams" type="number" min="0" step="1" class="input num" value="${baseGrams}">
          </div>
          <div class="field">
            <label class="field-label" for="cf-category">Category</label>
            <select id="cf-category" class="select">
              ${editableCategories.map((c) => `<option value="${c.id}" ${c.id === initialCategory ? 'selected' : ''}>${escapeHtml(c.label)}</option>`).join('')}
            </select>
          </div>
        </div>

        ${isEditing && baseGrams > 0 ? `
          <label class="switch-row" style="padding: 6px 10px; background: var(--surface-alt); border-radius: var(--radius-sm);">
            <span class="small">Auto-scale all nutrients when weight (g) changes</span>
            <input id="cf-scale-by-weight" type="checkbox" class="switch-input" checked>
          </label>
        ` : ''}

        ${isEditing ? `
          <div class="field">
            <label class="field-label">Quick Portion Scale (scales grams &amp; all nutrients)</label>
            <div class="chip-row">
              ${[0.5, 0.75, 1, 1.25, 1.5, 2].map((f) => `
                <button type="button" class="chip ${f === 1 ? 'active' : ''}" data-cf-scale="${f}">${f}×</button>
              `).join('')}
            </div>
          </div>
        ` : ''}

        <div class="review-item-nutrients">
          ${['calories', 'protein', 'carbs', 'fat', 'saturatedFat', 'fiber', 'sugars', 'sodium'].map((nk) => {
            const nMeta = NUTRIENTS.find((n) => n.key === nk);
            return `
              <div class="field">
                <label class="field-label" for="cf-${nk}">${nMeta.label} (${nMeta.unit})</label>
                <input id="cf-${nk}" type="number" min="0" step="${nMeta.decimals ? '0.1' : '1'}" class="input input-sm num" data-cf-nutrient="${nk}" value="${baseNutrients[nk] ?? 0}">
              </div>
            `;
          }).join('')}
        </div>
        <details>
          <summary>Optional micronutrients (Potassium, Calcium, Iron, Vitamins C/D/B12)</summary>
          <div class="review-item-nutrients" style="margin-top: 8px;">
            ${['potassium', 'calcium', 'iron', 'vitaminC', 'vitaminD', 'vitaminB12'].map((nk) => {
              const nMeta = NUTRIENTS.find((n) => n.key === nk);
              return `
                <div class="field">
                  <label class="field-label" for="cf-${nk}">${nMeta.label} (${nMeta.unit})</label>
                  <input id="cf-${nk}" type="number" min="0" step="${nMeta.decimals ? '0.1' : '1'}" class="input input-sm num" data-cf-nutrient="${nk}" value="${baseNutrients[nk] ?? 0}">
                </div>
              `;
            }).join('')}
          </div>
        </details>

        ${isEditing ? `
          <div class="btn-row">
            <button type="button" id="btn-cf-log-once" class="btn btn-sm btn-primary" style="flex: 1;">Log Once (This Time Only)</button>
            <button type="button" id="btn-cf-add-once" class="btn btn-sm btn-secondary">+ Add Once to Tray</button>
          </div>
          <div class="btn-row">
            <button type="button" id="btn-cf-save-permanent" class="btn btn-sm btn-secondary" style="flex: 1;">Save Permanently</button>
            ${isOverride ? `<button type="button" id="btn-cf-reset-default" class="btn btn-sm btn-ghost">Reset to Default</button>` : ''}
            ${isPureCustom ? `<button type="button" id="btn-cf-delete-custom" class="btn btn-sm btn-danger">Delete Food</button>` : ''}
          </div>
        ` : `
          <div class="switch-row">
            <label class="small" for="cf-add-tray">Also add 1 serving to current Quick Meal tray</label>
            <input id="cf-add-tray" type="checkbox" class="switch-input" checked>
          </div>
          <button type="button" id="btn-save-custom-food" class="btn btn-primary">Save Food</button>
        `}
      </div>
    `);

    const updateIconSelection = (nextIcon) => {
      selectedIcon = nextIcon;
      document.querySelectorAll('[data-cf-icon]').forEach((btn) => {
        btn.classList.toggle('active', btn.getAttribute('data-cf-icon') === nextIcon);
      });
    };

    document.querySelectorAll('[data-cf-icon]').forEach((btn) => {
      btn.addEventListener('click', () => {
        userPickedIcon = true;
        updateIconSelection(btn.getAttribute('data-cf-icon'));
      });
    });

    document.getElementById('cf-category')?.addEventListener('change', (e) => {
      if (!userPickedIcon) {
        updateIconSelection(getCategoryDefaultIcon(e.target.value));
      }
    });

    if (isEditing) {
      let refGrams = baseGrams;
      let refNutrients = { ...baseNutrients };
      let nutrientsManuallyEdited = false;

      const applyNutrientsFromFactor = (factor, sourceNutrients) => {
        for (const n of NUTRIENTS) {
          const inp = document.getElementById(`cf-${n.key}`);
          if (inp) inp.value = String(roundTo((sourceNutrients[n.key] || 0) * factor, n.decimals));
        }
      };

      const snapshotCurrentAsReference = () => {
        const g = Number(document.getElementById('cf-grams')?.value);
        if (!Number.isFinite(g) || g <= 0) return;
        refGrams = g;
        const next = {};
        for (const n of NUTRIENTS) {
          const v = Number(document.getElementById(`cf-${n.key}`)?.value);
          next[n.key] = Number.isFinite(v) && v >= 0 ? v : 0;
        }
        refNutrients = next;
      };

      const syncScaleChips = (gramsVal) => {
        document.querySelectorAll('[data-cf-scale]').forEach((c) => {
          if (nutrientsManuallyEdited || !Number.isFinite(gramsVal) || baseGrams <= 0) {
            c.classList.remove('active');
            return;
          }
          const chipFactor = Number(c.getAttribute('data-cf-scale'));
          c.classList.toggle('active', Math.round(gramsVal) === Math.round(baseGrams * chipFactor));
        });
      };

      document.querySelectorAll('[data-cf-scale]').forEach((chip) => {
        chip.addEventListener('click', () => {
          const factor = Number(chip.getAttribute('data-cf-scale')) || 1;
          nutrientsManuallyEdited = false;
          refGrams = baseGrams;
          refNutrients = { ...baseNutrients };
          const gramsInput = document.getElementById('cf-grams');
          if (gramsInput) gramsInput.value = String(Math.round(baseGrams * factor));
          applyNutrientsFromFactor(factor, baseNutrients);
          document.querySelectorAll('[data-cf-scale]').forEach((c) => {
            c.classList.toggle('active', Number(c.getAttribute('data-cf-scale')) === factor);
          });
        });
      });

      document.getElementById('cf-grams')?.addEventListener('input', (e) => {
        const autoScale = Boolean(document.getElementById('cf-scale-by-weight')?.checked);
        if (!autoScale || refGrams <= 0) {
          document.querySelectorAll('[data-cf-scale]').forEach((c) => c.classList.remove('active'));
          return;
        }
        const raw = e.target.value.trim();
        if (raw === '') {
          document.querySelectorAll('[data-cf-scale]').forEach((c) => c.classList.remove('active'));
          return;
        }
        const newGrams = Number(raw);
        if (!Number.isFinite(newGrams) || newGrams < 0) return;
        const factor = newGrams / refGrams;
        applyNutrientsFromFactor(factor, refNutrients);
        syncScaleChips(newGrams);
      });

      document.getElementById('cf-scale-by-weight')?.addEventListener('change', (e) => {
        if (e.target.checked) {
          snapshotCurrentAsReference();
        }
      });

      document.querySelectorAll('[data-cf-nutrient]').forEach((inp) => {
        inp.addEventListener('input', () => {
          nutrientsManuallyEdited = true;
          document.querySelectorAll('[data-cf-scale]').forEach((c) => c.classList.remove('active'));
          snapshotCurrentAsReference();
        });
      });
    }

    const readFormFood = () => {
      const name = document.getElementById('cf-name')?.value.trim();
      if (!name) {
        this.ctx.toast('Enter a food name first.', 'warning');
        return null;
      }
      const nutrients = {};
      for (const n of NUTRIENTS) {
        const val = Number(document.getElementById(`cf-${n.key}`)?.value);
        nutrients[n.key] = Number.isFinite(val) && val >= 0 ? val : 0;
      }
      const category = document.getElementById('cf-category')?.value || 'snacks';
      return {
        name,
        icon: selectedIcon || getCategoryDefaultIcon(category),
        portionDescription: document.getElementById('cf-portion')?.value.trim() || '1 serving',
        estimatedGrams: Number(document.getElementById('cf-grams')?.value) || 0,
        category,
        aliases: food?.aliases || [],
        nutrients
      };
    };

    document.getElementById('btn-cf-log-once')?.addEventListener('click', async () => {
      const parsed = readFormFood();
      if (!parsed) return;
      this.ctx.closeModal();
      await this.quickLogSingleFood(parsed);
    });

    document.getElementById('btn-cf-add-once')?.addEventListener('click', () => {
      const parsed = readFormFood();
      if (!parsed) return;
      this.quickTray.push({
        food: { ...parsed, id: generateId('once') },
        qty: 1
      });
      this.ctx.closeModal();
      this.renderQuickTray();
      this.ctx.toast(`Added "${parsed.name}" once to meal.`, 'success');
    });

    document.getElementById('btn-cf-save-permanent')?.addEventListener('click', async () => {
      const parsed = readFormFood();
      if (!parsed || !food) return;
      const saved = await this.ctx.saveCustomFood({
        ...parsed,
        id: food.id,
        isOverride: isBuiltIn
      });
      const resolved = this.getAvailableQuickFoods().find((f) => f.id === saved.id) || saved;
      this.quickTray.forEach((entry) => {
        if (entry.food.id === resolved.id) entry.food = resolved;
      });
      this.ctx.closeModal();
      this.render();
    });

    document.getElementById('btn-cf-reset-default')?.addEventListener('click', async () => {
      if (!food) return;
      if (!window.confirm(`Reset "${food.name}" back to NutriLens default values?`)) return;
      await this.ctx.removeCustomFood(food.id, { isReset: true });
      const resolved = this.getAvailableQuickFoods().find((f) => f.id === food.id);
      if (resolved) {
        this.quickTray.forEach((entry) => {
          if (entry.food.id === resolved.id) entry.food = resolved;
        });
      }
      this.ctx.closeModal();
      this.render();
    });

    document.getElementById('btn-cf-delete-custom')?.addEventListener('click', async () => {
      if (!food) return;
      if (!window.confirm(`Remove "${food.name}" from My Saved Quick Foods?`)) return;
      await this.ctx.removeCustomFood(food.id);
      this.quickTray = this.quickTray.filter((e) => e.food.id !== food.id);
      this.ctx.closeModal();
      this.render();
    });

    document.getElementById('btn-save-custom-food')?.addEventListener('click', async () => {
      const parsed = readFormFood();
      if (!parsed) return;
      const saved = await this.ctx.saveCustomFood(parsed);
      const addToTray = Boolean(document.getElementById('cf-add-tray')?.checked);
      this.ctx.closeModal();
      if (addToTray && saved) {
        this.addFoodToTray(saved);
      }
      this.render();
    });
  }

  renderReviewEditor() {
    const draft = this.reviewDraft;
    for (const item of draft.items || []) {
      if (!item.id) item.id = generateId('item');
      if (!this.reviewItemScaleRefs.has(item.id)) {
        this.reviewItemScaleRefs.set(item.id, {
          refGrams: Number(item.estimatedGrams) || 0,
          refNutrients: normalizeNutrients(item.nutrients)
        });
      }
    }
    const totals = computeMealTotals(draft);
    const pct = Number(draft.portionPercent ?? 100);
    const factor = pct / 100;
    const confClass =
      draft.confidence === 'high' ? 'badge-success' : draft.confidence === 'low' ? 'badge-danger' : 'badge-warning';

    this.container.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">${this.editingMealId ? 'Edit Meal' : 'Review & Edit Before Saving'}</h2>
            <p class="card-subtitle">Adjust portion consumed, edit items inline, or re-analyze with a note.</p>
          </div>
          <span class="badge ${confClass}">${escapeHtml(draft.confidence)} confidence</span>
        </div>

        <div class="btn-row" style="margin-bottom: 12px;">
          <button type="button" id="btn-save-meal-top" class="btn btn-primary" style="flex: 1;">
            ${this.editingMealId ? 'Update Meal' : 'Save Meal'}
          </button>
          <button type="button" id="btn-cancel-review-top" class="btn btn-ghost">
            ${this.editingMealId ? 'Cancel' : '← Log Meal'}
          </button>
        </div>

        <div class="form-grid form-grid-2">
          <div class="field">
            <label class="field-label" for="rev-meal-name">Meal Name</label>
            <input id="rev-meal-name" type="text" class="input" value="${escapeHtml(draft.mealName)}">
          </div>
          <div class="field">
            <label class="field-label" for="rev-meal-type">Meal Slot</label>
            <select id="rev-meal-type" class="select">
              ${MEAL_TYPES.map((t) => `<option value="${t.id}" ${draft.mealType === t.id ? 'selected' : ''}>${t.label}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label class="field-label" for="rev-meal-time">Date &amp; Time</label>
            <input id="rev-meal-time" type="datetime-local" class="input" value="${toLocalDateTimeInputValue(draft.timestamp)}">
          </div>
          <div class="field">
            <label class="field-label" for="rev-transcript">Transcript / Notes</label>
            <input id="rev-transcript" type="text" class="input" value="${escapeHtml(this.transcript)}" placeholder="Optional meal note">
          </div>
        </div>

        ${draft.confidenceReason || draft.assumptions.length ? `
          <div class="card-muted" style="margin-top: 12px;">
            <div class="section-label">AI Portion &amp; Ingredient Assumptions</div>
            ${draft.confidenceReason ? `<div class="small" style="margin-bottom: 6px;">${escapeHtml(draft.confidenceReason)}</div>` : ''}
            ${draft.assumptions.length ? `
              <ul class="small" style="margin: 0; padding-left: 18px;">
                ${draft.assumptions.map((a) => `<li>${escapeHtml(a)}</li>`).join('')}
              </ul>
            ` : ''}
          </div>
        ` : ''}

        <!-- Portion Consumed Slider (25% to 150%) -->
        <div class="portion-box" style="margin-top: 12px;">
          <div class="date-bar">
            <label class="field-label" for="rev-portion-slider" style="color: var(--text);">Portion Consumed</label>
            <strong id="rev-portion-val" class="num" style="color: var(--primary); font-size: 1.05rem;">${pct}%</strong>
          </div>
          <input id="rev-portion-slider" class="portion-slider" type="range" min="25" max="150" step="5" value="${pct}">
          <div class="chip-row">
            ${[50, 75, 100, 125, 150].map((v) => `
              <button type="button" class="chip ${pct === v ? 'active' : ''}" data-portion-chip="${v}">${v}%</button>
            `).join('')}
          </div>
        </div>

        <!-- Live Adjusted Totals -->
        <div class="card-muted" style="margin-top: 12px;">
          <div class="date-bar">
            <strong>Adjusted Meal Totals (${pct}%)</strong>
            <strong id="rev-total-kcal" class="num" style="color: var(--primary); font-size: 1.1rem;">${totals.calories} kcal</strong>
          </div>
          <div id="rev-macro-pills" class="macro-pills">
            <span class="macro-pill num">Protein ${totals.protein}g</span>
            <span class="macro-pill num">Carbs ${totals.carbs}g</span>
            <span class="macro-pill num">Fat ${totals.fat}g</span>
            <span class="macro-pill num">Fiber ${totals.fiber}g</span>
            <span class="macro-pill num">Sodium ${totals.sodium}mg</span>
          </div>
          <button type="button" id="btn-toggle-all-micros" class="btn btn-xs btn-ghost" style="margin-top: 8px;">
            ${this.showAllNutrients ? 'Hide Micronutrients' : 'Show All 14 Nutrients'}
          </button>
          <div id="rev-all-micros" class="micro-grid ${this.showAllNutrients ? '' : 'hidden'}">
            ${NUTRIENTS.map((n) => `
              <div class="date-bar small">
                <span class="muted">${n.label}</span>
                <strong class="num">${totals[n.key]} ${n.unit}</strong>
              </div>
            `).join('')}
          </div>
        </div>

        ${Array.isArray(draft.learnedNotes) && draft.learnedNotes.length > 0 ? `
          <div class="card-muted" style="margin-top: 12px; border-color: rgba(15, 118, 110, 0.35);">
            <div class="section-label">Remember for Future AI Scans</div>
            <div class="small muted" style="margin-bottom: 6px;">Checked notes are saved to AI Food &amp; Label Memory (synced via GitHub) so Gemini reuses them automatically next time.</div>
            <div style="display: flex; flex-direction: column; gap: 6px;">
              ${draft.learnedNotes.map((ln, idx) => `
                <label class="switch-row" style="align-items: flex-start; gap: 10px; padding: 6px 8px; background: var(--surface); border-radius: var(--radius-sm); border: 1px solid var(--border);">
                  <span class="small" style="flex: 1;">
                    <strong>${escapeHtml(ln.foodName)}</strong> <span class="muted">(per ${escapeHtml(ln.referencePortion || '1 serving')})</span>:
                    ${escapeHtml(ln.note)}
                  </span>
                  <input type="checkbox" class="switch-input" data-learned-note-idx="${idx}" ${ln.selected !== false ? 'checked' : ''}>
                </label>
              `).join('')}
            </div>
          </div>
        ` : ''}
      </div>

      <!-- Itemized Breakdown with Inline Edit -->
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">Itemized Breakdown (${draft.items.length})</h3>
          <button type="button" id="btn-add-review-item" class="btn btn-xs btn-secondary">+ Add Item</button>
        </div>
        <label class="switch-row" style="margin-bottom: 10px; padding: 6px 10px; background: var(--surface-alt); border-radius: var(--radius-sm);">
          <span class="small">Auto-scale item nutrients when weight (g) changes</span>
          <input id="rev-scale-by-weight" type="checkbox" class="switch-input" ${this.reviewScaleByWeight ? 'checked' : ''}>
        </label>
        <div class="meal-list">
          ${draft.items.map((item, idx) => `
            <div class="review-item" data-item-idx="${idx}">
              <div class="date-bar">
                <strong class="small">Item #${idx + 1} (at 100% base • scaled: <span data-item-scaled-kcal="${idx}">${Math.round((item.nutrients.calories || 0) * factor)}</span> kcal)</strong>
                <div class="btn-row">
                  <button type="button" class="btn btn-xs btn-secondary" data-save-quick-item="${idx}">Save Food</button>
                  <button type="button" class="btn btn-xs btn-danger" data-del-item="${idx}">Delete</button>
                </div>
              </div>
              <div class="form-grid form-grid-3">
                <div class="field">
                  <label class="field-label">Food Name</label>
                  <input type="text" class="input input-sm" data-item-field="name" data-idx="${idx}" value="${escapeHtml(item.name)}">
                </div>
                <div class="field">
                  <label class="field-label">Portion</label>
                  <input type="text" class="input input-sm" data-item-field="portionDescription" data-idx="${idx}" value="${escapeHtml(item.portionDescription)}">
                </div>
                <div class="field">
                  <label class="field-label">Est. Grams (g)</label>
                  <input type="number" step="1" min="0" class="input input-sm num" data-item-field="estimatedGrams" data-idx="${idx}" value="${item.estimatedGrams}">
                </div>
              </div>
              <div class="review-item-nutrients">
                ${['calories', 'protein', 'carbs', 'fat', 'saturatedFat', 'fiber', 'sugars', 'sodium'].map((nk) => {
                  const nMeta = NUTRIENTS.find((n) => n.key === nk);
                  return `
                    <div class="field">
                      <label class="field-label">${nMeta.label} (${nMeta.unit})</label>
                      <input type="number" step="${nMeta.decimals ? '0.1' : '1'}" min="0" class="input input-sm num" data-item-nutrient="${nk}" data-idx="${idx}" value="${item.nutrients[nk]}">
                    </div>
                  `;
                }).join('')}
              </div>
              <details>
                <summary>Edit micronutrients (Potassium, Calcium, Iron, Vitamins C/D/B12)</summary>
                <div class="review-item-nutrients" style="margin-top: 8px;">
                  ${['potassium', 'calcium', 'iron', 'vitaminC', 'vitaminD', 'vitaminB12'].map((nk) => {
                    const nMeta = NUTRIENTS.find((n) => n.key === nk);
                    return `
                      <div class="field">
                        <label class="field-label">${nMeta.label} (${nMeta.unit})</label>
                        <input type="number" step="${nMeta.decimals ? '0.1' : '1'}" min="0" class="input input-sm num" data-item-nutrient="${nk}" data-idx="${idx}" value="${item.nutrients[nk]}">
                      </div>
                    `;
                  }).join('')}
                </div>
              </details>
            </div>
          `).join('')}
        </div>
      </div>

      <!-- Corrective-Note Re-Analysis -->
      <div class="card">
        <div class="section-label">Corrective Re-Analysis</div>
        <div class="input-with-btn">
          <input id="input-corrective-note" type="text" class="input" placeholder="e.g., Only ate half the pasta, dressing was on the side" value="${escapeHtml(this.correctiveNote)}">
          <button type="button" id="btn-reanalyze" class="btn btn-secondary" ${this.analyzing ? 'disabled' : ''}>
            ${this.analyzing ? '<span class="spinner"></span>' : 'Re-Analyze'}
          </button>
        </div>
      </div>

      <div class="btn-row">
        <button type="button" id="btn-save-meal" class="btn btn-primary" style="flex: 1;">
          ${this.editingMealId ? 'Update Meal' : 'Save Meal'}
        </button>
        <button type="button" id="btn-discard-review" class="btn btn-ghost">Cancel</button>
      </div>
    `;

    this.bindReviewEvents();
  }

  updateLiveTotalsUI() {
    const totals = computeMealTotals(this.reviewDraft);
    const pct = this.reviewDraft.portionPercent;
    const valEl = this.container.querySelector('#rev-portion-val');
    const kcalEl = this.container.querySelector('#rev-total-kcal');
    const pillsEl = this.container.querySelector('#rev-macro-pills');
    const microsEl = this.container.querySelector('#rev-all-micros');

    if (valEl) valEl.textContent = `${pct}%`;
    if (kcalEl) kcalEl.textContent = `${totals.calories} kcal`;
    if (pillsEl) {
      pillsEl.innerHTML = `
        <span class="macro-pill num">Protein ${totals.protein}g</span>
        <span class="macro-pill num">Carbs ${totals.carbs}g</span>
        <span class="macro-pill num">Fat ${totals.fat}g</span>
        <span class="macro-pill num">Fiber ${totals.fiber}g</span>
        <span class="macro-pill num">Sodium ${totals.sodium}mg</span>
      `;
    }
    if (microsEl) {
      microsEl.innerHTML = NUTRIENTS.map((n) => `
        <div class="date-bar small">
          <span class="muted">${n.label}</span>
          <strong class="num">${totals[n.key]} ${n.unit}</strong>
        </div>
      `).join('');
    }
    const factor = Number(this.reviewDraft.portionPercent ?? 100) / 100;
    (this.reviewDraft.items || []).forEach((it, idx) => {
      const el = this.container.querySelector(`[data-item-scaled-kcal="${idx}"]`);
      if (el) el.textContent = String(Math.round((it.nutrients?.calories || 0) * factor));
    });
  }

  bindReviewEvents() {
    this.container.querySelector('#rev-meal-name')?.addEventListener('input', (e) => {
      this.reviewDraft.mealName = e.target.value;
    });
    this.container.querySelector('#rev-meal-type')?.addEventListener('change', (e) => {
      this.reviewDraft.mealType = e.target.value;
    });
    this.container.querySelector('#rev-meal-time')?.addEventListener('change', (e) => {
      const parsed = new Date(e.target.value).getTime();
      if (Number.isFinite(parsed)) this.reviewDraft.timestamp = parsed;
    });
    this.container.querySelector('#rev-transcript')?.addEventListener('input', (e) => {
      this.transcript = e.target.value;
    });

    this.container.querySelector('#rev-portion-slider')?.addEventListener('input', (e) => {
      this.reviewDraft.portionPercent = Number(e.target.value);
      this.container.querySelectorAll('[data-portion-chip]').forEach((c) => {
        c.classList.toggle('active', Number(c.getAttribute('data-portion-chip')) === this.reviewDraft.portionPercent);
      });
      this.updateLiveTotalsUI();
    });

    this.container.querySelectorAll('[data-portion-chip]').forEach((chip) => {
      chip.addEventListener('click', () => {
        const val = Number(chip.getAttribute('data-portion-chip'));
        this.reviewDraft.portionPercent = val;
        const slider = this.container.querySelector('#rev-portion-slider');
        if (slider) slider.value = String(val);
        this.container.querySelectorAll('[data-portion-chip]').forEach((c) => {
          c.classList.toggle('active', Number(c.getAttribute('data-portion-chip')) === val);
        });
        this.updateLiveTotalsUI();
      });
    });

    this.container.querySelector('#btn-toggle-all-micros')?.addEventListener('click', () => {
      this.showAllNutrients = !this.showAllNutrients;
      this.renderReviewEditor();
    });

    this.container.querySelector('#btn-add-review-item')?.addEventListener('click', () => {
      this.reviewDraft.items.push({
        id: generateId('item'),
        name: 'New food item',
        portionDescription: '1 serving',
        estimatedGrams: 100,
        nutrients: createEmptyNutrients()
      });
      this.renderReviewEditor();
    });

    this.container.querySelectorAll('[data-save-quick-item]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const idx = Number(btn.getAttribute('data-save-quick-item'));
        const item = this.reviewDraft.items[idx];
        if (!item) return;
        await this.ctx.saveCustomFood({
          name: item.name,
          icon: item.icon || resolveFoodIcon(item.name, this.ctx.getState().customFoods) || '🍽️',
          category: 'snacks',
          portionDescription: item.portionDescription || '1 serving',
          estimatedGrams: item.estimatedGrams || 0,
          nutrients: item.nutrients
        });
      });
    });

    this.container.querySelectorAll('[data-del-item]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-del-item'));
        this.reviewDraft.items.splice(idx, 1);
        this.renderReviewEditor();
      });
    });

    this.container.querySelector('#rev-scale-by-weight')?.addEventListener('change', (e) => {
      this.reviewScaleByWeight = e.target.checked;
      if (this.reviewScaleByWeight) {
        for (const it of this.reviewDraft.items || []) {
          if (Number(it.estimatedGrams) > 0) {
            this.reviewItemScaleRefs.set(it.id, {
              refGrams: Number(it.estimatedGrams),
              refNutrients: normalizeNutrients(it.nutrients)
            });
          }
        }
      }
    });

    this.container.querySelectorAll('[data-item-field]').forEach((inp) => {
      inp.addEventListener('input', (e) => {
        const idx = Number(inp.getAttribute('data-idx'));
        const field = inp.getAttribute('data-item-field');
        const item = this.reviewDraft.items[idx];
        if (!item) return;
        if (field !== 'estimatedGrams') {
          item[field] = e.target.value;
          return;
        }
        const raw = String(e.target.value ?? '').trim();
        if (raw === '') return;
        const newGrams = Number(raw);
        if (!Number.isFinite(newGrams) || newGrams < 0) return;
        item.estimatedGrams = newGrams;

        if (this.reviewScaleByWeight) {
          const ref = this.reviewItemScaleRefs.get(item.id);
          if (ref && ref.refGrams > 0) {
            const factor = newGrams / ref.refGrams;
            for (const n of NUTRIENTS) {
              const scaled = roundTo((ref.refNutrients[n.key] || 0) * factor, n.decimals);
              item.nutrients[n.key] = scaled;
              const nutInp = this.container.querySelector(`[data-item-nutrient="${n.key}"][data-idx="${idx}"]`);
              if (nutInp) nutInp.value = String(scaled);
            }
            this.updateLiveTotalsUI();
          }
        }
      });
    });

    this.container.querySelectorAll('[data-item-nutrient]').forEach((inp) => {
      inp.addEventListener('input', (e) => {
        const idx = Number(inp.getAttribute('data-idx'));
        const nk = inp.getAttribute('data-item-nutrient');
        const item = this.reviewDraft.items[idx];
        if (!item) return;
        const decimals = NUTRIENTS.find((n) => n.key === nk)?.decimals ?? 1;
        const val = Number(e.target.value);
        item.nutrients[nk] = Number.isFinite(val) && val >= 0 ? roundTo(val, decimals) : 0;
        if (Number(item.estimatedGrams) > 0) {
          this.reviewItemScaleRefs.set(item.id, {
            refGrams: Number(item.estimatedGrams),
            refNutrients: normalizeNutrients(item.nutrients)
          });
        }
        this.updateLiveTotalsUI();
      });
    });

    this.container.querySelector('#input-corrective-note')?.addEventListener('input', (e) => {
      this.correctiveNote = e.target.value;
    });

    this.container.querySelectorAll('[data-learned-note-idx]').forEach((chk) => {
      chk.addEventListener('change', () => {
        const idx = Number(chk.getAttribute('data-learned-note-idx'));
        if (this.reviewDraft?.learnedNotes?.[idx]) {
          this.reviewDraft.learnedNotes[idx].selected = chk.checked;
        }
      });
    });

    this.container.querySelector('#btn-reanalyze')?.addEventListener('click', () => this.runReanalysis());
    this.container.querySelector('#btn-save-meal-top')?.addEventListener('click', () => this.saveReviewedMeal());
    this.container.querySelector('#btn-save-meal')?.addEventListener('click', () => this.saveReviewedMeal());
    this.container.querySelector('#btn-discard-review')?.addEventListener('click', () => this.cancelReview());
    this.container.querySelector('#btn-cancel-review-top')?.addEventListener('click', () => this.cancelReview());
  }
}
