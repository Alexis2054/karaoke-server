const express = require('express');
const multer  = require('multer');
const { execFile } = require('child_process');
const fs   = require('fs');
const path = require('path');
const os   = require('os');
const { v4: uuidv4 } = require('uuid');

const app = express();
const upload = multer({ dest: os.tmpdir(), limits: { fileSize: 150 * 1024 * 1024 } });

// ── CORS: allow your Netlify domain + local dev ──────────────────────────────
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Karaoke-Token');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// ── Token auth (optional but recommended) ───────────────────────────────────
const SECRET = process.env.KARAOKE_SECRET || '';
function checkToken(req, res, next) {
  if (!SECRET) return next(); // no token configured → open
  if (req.headers['x-karaoke-token'] !== SECRET) return res.status(401).json({ error: 'Unauthorized' });
  next();
}

// ── Health check ─────────────────────────────────────────────────────────────
app.get('/', (_, res) => res.json({ status: 'ok', service: 'Karaoke Server - Alex Rumbero' }));

// ── Helper: hex color → ASS BGR format &H00BBGGRR ───────────────────────────
function hexToASS(hex) {
  const h = hex.replace('#', '').padEnd(6, '0');
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `&H00${b.toString(16).padStart(2,'0').toUpperCase()}${g.toString(16).padStart(2,'0').toUpperCase()}${r.toString(16).padStart(2,'0').toUpperCase()}`;
}

// ── Helper: seconds → ASS time "H:MM:SS.cc" ─────────────────────────────────
function toASSTime(s) {
  const h  = Math.floor(s / 3600);
  const m  = Math.floor((s % 3600) / 60);
  const sc = (s % 60).toFixed(2).padStart(5, '0');
  return `${h}:${String(m).padStart(2,'0')}:${sc}`;
}

// ── Helper: estimate how long a line takes to sing (salsa tempo) ─────────────
function estimateDuration(text) {
  return Math.max(0.8, text.length * 0.063);
}

// ── Build ASS subtitle file with karaoke word sweep ─────────────────────────
function buildASS(lines, cfg) {
  const {
    textColor      = '#ffffff',
    highlightColor = '#e8a33d',
    bgColor        = '#1c1410',   // used for FFmpeg background, not in ASS
    fontName       = 'Arial',
    fontSize       = 72,
    aspect         = '16:9',
    watermark      = ''
  } = cfg;

  const W = aspect === '9:16' ? 720  : 1280;
  const H = aspect === '9:16' ? 1280 : 720;

  // In ASS karaoke \k:
  //   PrimaryColour   = color AFTER the sweep (sung) → highlightColor
  //   SecondaryColour = color BEFORE the sweep (unsung) → textColor
  const primary   = hexToASS(highlightColor);
  const secondary = hexToASS(textColor);
  const outline   = hexToASS('#000000');

  const scaledSize  = Math.max(20, Math.round(fontSize * H / 720));
  const outlineSize = Math.max(2,  Math.round(scaledSize * 0.07));
  const shadowSize  = Math.max(1,  Math.round(scaledSize * 0.04));
  const marginV     = Math.round(H * 0.12); // distance from center (alignment 2 = bottom-center)

  let ass = `[Script Info]
Title: Karaoke - Alex Rumbero
ScriptType: v4.00+
PlayResX: ${W}
PlayResY: ${H}
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: K,${fontName},${scaledSize},${primary},${secondary},${outline},&H80000000,-1,0,0,0,100,100,0,0,1,${outlineSize},${shadowSize},2,40,40,${marginV},1\n`;

  if (watermark) {
    const wSize = Math.max(16, Math.round(scaledSize * 0.32));
    ass += `Style: WM,${fontName},${wSize},${primary},${secondary},${outline},&HA0000000,0,0,0,0,100,100,0,0,1,1,0,3,20,20,20,1\n`;
  }

  ass += `\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n`;

  // Watermark event (shows whole video)
  if (watermark) {
    ass += `Dialogue: 0,0:00:00.00,9:59:59.99,WM,,0,0,0,,${watermark}\n`;
  }

  // Lyric events
  lines.forEach((line, i) => {
    const next = lines[i + 1];
    const endT = next ? next.t : line.t + estimateDuration(line.text) + 0.5;
    const startStr = toASSTime(line.t);
    const endStr   = toASSTime(endT);

    let kText = '';

    if (line.words && line.words.length &&
        line.words.map(w => w.text).join(' ').trim() === line.text.trim()) {
      // Accurate word timestamps from AssemblyAI
      line.words.forEach((wd, wi) => {
        const dur = Math.max(1, Math.round((wd.end - wd.t) * 100)); // centiseconds
        const space = wi < line.words.length - 1 ? ' ' : '';
        kText += `{\\k${dur}}${wd.text}${space}`;
      });
    } else {
      // Proportional by character count
      const words      = line.text.split(' ');
      const totalChars = line.text.replace(/\s/g, '').length || 1;
      const totalCS    = Math.round((endT - line.t) * 100); // total centiseconds
      words.forEach((word, wi) => {
        const dur   = Math.max(1, Math.round((word.replace(/\s/g,'').length / totalChars) * totalCS));
        const space = wi < words.length - 1 ? ' ' : '';
        kText += `{\\k${dur}}${word}${space}`;
      });
    }

    ass += `Dialogue: 0,${startStr},${endStr},K,,0,0,0,,${kText}\n`;
  });

  return ass;
}

// ── /render  POST ────────────────────────────────────────────────────────────
// Form fields:  audio (file), config (JSON string)
// config: { lines, textColor, highlightColor, bgColor, fontName, fontSize, aspect, watermark }
app.post('/render', checkToken, upload.single('audio'), async (req, res) => {
  const tmpDir = os.tmpdir();
  const id     = uuidv4();
  const audioIn  = req.file ? req.file.path : null;
  const assFile  = path.join(tmpDir, `${id}.ass`);
  const videoOut = path.join(tmpDir, `${id}.mp4`);

  try {
    if (!audioIn) return res.status(400).json({ error: 'Falta archivo de audio.' });

    let cfg = {};
    try { cfg = JSON.parse(req.body.config || '{}'); } catch (_) {}

    const lines = Array.isArray(cfg.lines) ? cfg.lines : [];
    if (!lines.length) return res.status(400).json({ error: 'No hay líneas de letra.' });

    // Write ASS file
    const assContent = buildASS(lines, cfg);
    fs.writeFileSync(assFile, assContent, 'utf8');

    const aspect = cfg.aspect || '16:9';
    const W = aspect === '9:16' ? 720  : 1280;
    const H = aspect === '9:16' ? 1280 : 720;
    const bg = (cfg.bgColor || '#1c1410').replace('#', '');

    // FFmpeg args
    const ffArgs = [
      '-y',
      '-i', audioIn,
      '-f', 'lavfi', '-i', `color=c=#${bg}:s=${W}x${H}:r=30`,
      '-vf', `ass=${assFile}`,
      '-c:v', 'libx264', '-preset', 'fast', '-crf', '22',
      '-c:a', 'aac', '-b:a', '192k',
      '-pix_fmt', 'yuv420p',
      '-shortest',
      videoOut
    ];

    await new Promise((resolve, reject) => {
      execFile('ffmpeg', ffArgs, { timeout: 300_000 }, (err, stdout, stderr) => {
        if (err) return reject(new Error(stderr || err.message));
        resolve();
      });
    });

    // Stream MP4 back
    const stat = fs.statSync(videoOut);
    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Content-Disposition', 'attachment; filename="karaoke.mp4"');
    res.setHeader('Content-Length', stat.size);
    const stream = fs.createReadStream(videoOut);
    stream.pipe(res);
    stream.on('close', () => {
      fs.unlink(audioIn,  () => {});
      fs.unlink(assFile,  () => {});
      fs.unlink(videoOut, () => {});
    });

  } catch (err) {
    console.error(err);
    if (audioIn)  fs.unlink(audioIn,  () => {});
    if (fs.existsSync(assFile))  fs.unlink(assFile,  () => {});
    if (fs.existsSync(videoOut)) fs.unlink(videoOut, () => {});
    if (!res.headersSent) res.status(500).json({ error: err.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Karaoke Server corriendo en puerto ${PORT}`));
