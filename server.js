// ================================================================
//  YT Downloader + Education — server.js (GROQ VERSION - FREE)
//  Run: node server.js
//  Requires: yt-dlp.exe AND ffmpeg.exe in the SAME folder
//  Requires: .env file with GROQ_API_KEY
// ================================================================

const express  = require('express');
const cors     = require('cors');
const path     = require('path');
const fs       = require('fs');
const os       = require('os');
const { execFile } = require('child_process');

require('dotenv').config();

const app  = express();
const PORT = process.env.PORT || 3001;

const isWindows = process.platform === 'win32';
const YTDLP     = isWindows ? path.join(__dirname, 'yt-dlp.exe') : 'yt-dlp';
const FFMPEG    = isWindows ? path.join(__dirname, 'ffmpeg.exe') : 'ffmpeg';

app.use(cors());
app.use(express.json());
app.use(express.static(__dirname));

// ── Helper: format bytes ──────────────────────────────────────
function fmtSize(bytes) {
  if (!bytes || bytes <= 0) return 'Unknown size';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(0) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

// ── Helper: validate YouTube URL ─────────────────────────────
function isValidYouTubeUrl(url) {
  return url && (url.includes('youtube.com/watch') || url.includes('youtu.be/'));
}

// ── Quality tiers ─────────────────────────────────────────────
const QUALITY_TIERS = [
  { label: '8K',    height: 4320 },
  { label: '4K',    height: 2160 },
  { label: '1440p', height: 1440 },
  { label: '1080p', height: 1080 },
  { label: '720p',  height: 720  },
  { label: '480p',  height: 480  },
  { label: '360p',  height: 360  },
  { label: '240p',  height: 240  },
];

// ── 1. GET VIDEO INFO ─────────────────────────────────────────
app.post('/api/info', (req, res) => {
  const { url } = req.body;
  if (!isValidYouTubeUrl(url)) {
    return res.status(400).json({ error: 'Please paste a valid YouTube URL.' });
  }
  console.log(`\n[INFO] ${url}`);
  const args = ['--dump-json', '--no-playlist', url];
  execFile(YTDLP, args, { maxBuffer: 10 * 1024 * 1024 }, (err, stdout, stderr) => {
    if (err) {
      console.error('[ERROR]', stderr || err.message);
      return res.status(500).json({ error: 'Could not fetch video info.' });
    }
    try {
      const info    = JSON.parse(stdout);
      const formats = [];
      for (const tier of QUALITY_TIERS) {
        const exactMatch = info.formats.find(f =>
          f.height === tier.height && f.vcodec !== 'none' && f.acodec !== 'none' && f.ext === 'mp4'
        );
        const videoOnly = info.formats
          .filter(f => f.height === tier.height && f.vcodec !== 'none' && f.acodec === 'none')
          .sort((a, b) => (b.filesize || 0) - (a.filesize || 0))[0];
        const audioOnly = info.formats
          .filter(f => f.vcodec === 'none' && f.acodec !== 'none')
          .sort((a, b) => (b.abr || 0) - (a.abr || 0))[0];
        if (exactMatch) {
          formats.push({ itag: exactMatch.format_id, quality: tier.label, type: 'video', approxSize: fmtSize(exactMatch.filesize_approx || exactMatch.filesize) });
        } else if (videoOnly && audioOnly) {
          formats.push({ itag: `${videoOnly.format_id}+${audioOnly.format_id}`, quality: tier.label, type: 'video', approxSize: fmtSize((videoOnly.filesize_approx || videoOnly.filesize || 0) + (audioOnly.filesize_approx || audioOnly.filesize || 0)) });
        }
      }
      if (formats.length === 0) {
        formats.push({ itag: 'best', quality: 'Best Available', type: 'video', approxSize: 'Unknown' });
      }
      const bestAudio = info.formats
        .filter(f => f.vcodec === 'none' && f.acodec !== 'none')
        .sort((a, b) => (b.abr || 0) - (a.abr || 0))[0];
      if (bestAudio) {
        formats.push({ itag: bestAudio.format_id, quality: 'MP3 Audio', type: 'audio', approxSize: fmtSize(bestAudio.filesize_approx || bestAudio.filesize) });
      }
      res.json({ title: info.title, thumbnail: info.thumbnail, duration: info.duration, uploader: info.uploader || 'Unknown', formats });
    } catch (e) {
      res.status(500).json({ error: 'Failed to read video data.' });
    }
  });
});

// ── 2. DOWNLOAD ───────────────────────────────────────────────
app.get('/api/download', (req, res) => {
  const { url, itag, title, type } = req.query;
  if (!url || !itag || !isValidYouTubeUrl(url)) return res.status(400).send('Invalid request');
  const isAudio   = type === 'audio';
  const ext       = isAudio ? 'mp3' : 'mp4';
  const mime      = isAudio ? 'audio/mpeg' : 'video/mp4';
  const safeTitle = (title || 'video').replace(/[<>:"/\\|?*]/g, '').replace(/\s+/g, '_').substring(0, 80) || 'download';
  const tmpFile   = path.join(os.tmpdir(), `ytdl_${Date.now()}.${ext}`);
  console.log(`\n[DOWNLOAD] ${safeTitle}.${ext} | itag: ${itag}`);
  let args;
  if (isAudio) {
    args = ['-f', itag, '--extract-audio', '--audio-format', 'mp3', '--ffmpeg-location', FFMPEG, '--no-playlist', '-o', tmpFile, url];
  } else {
    args = ['-f', itag, '--ffmpeg-location', FFMPEG, '--merge-output-format', 'mp4', '--no-playlist', '-o', tmpFile, url];
  }
  execFile(YTDLP, args, { maxBuffer: 1024 * 1024 * 1024 }, (err) => {
    if (err) {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
      return res.status(500).send('Download failed.');
    }
    let finalFile = tmpFile;
    if (!fs.existsSync(finalFile)) {
      const base     = tmpFile.replace(`.${ext}`, '');
      const possible = [`${base}.mp4`, `${base}.mp3`, `${base}.webm`, `${base}.mkv`];
      for (const f of possible) { if (fs.existsSync(f)) { finalFile = f; break; } }
    }
    if (!fs.existsSync(finalFile)) return res.status(500).send('Output file not found.');
    const stat = fs.statSync(finalFile);
    res.setHeader('Content-Disposition', `attachment; filename="${safeTitle}.${ext}"`);
    res.setHeader('Content-Type', mime);
    res.setHeader('Content-Length', stat.size);
    const stream = fs.createReadStream(finalFile);
    stream.pipe(res);
    stream.on('close', () => fs.unlink(finalFile, () => {}));
  });
});

// ── 3. EDUCATION — Generate Notes using Groq (FREE & FAST) ───
app.post('/api/notes', async (req, res) => {
  const { url } = req.body;

  if (!isValidYouTubeUrl(url)) {
    return res.status(400).json({ error: 'Please paste a valid YouTube URL.' });
  }

  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'Groq API key not found. Add GROQ_API_KEY to your .env file.' });
  }

  console.log(`\n[NOTES] Getting subtitles for: ${url}`);

  // Step 1: Download subtitles using yt-dlp
  const tmpBase  = path.join(os.tmpdir(), `subs_${Date.now()}`);
  const subsFile = `${tmpBase}.en.vtt`;

  const args = [
    '--write-auto-sub',
    '--sub-lang', 'en',
    '--skip-download',
    '--sub-format', 'vtt',
    '-o', tmpBase,
    url
  ];

  execFile(YTDLP, args, { maxBuffer: 10 * 1024 * 1024 }, async (err) => {

    let subtitleText = '';

    // Try all possible subtitle file names
    const possibleFiles = [
      `${tmpBase}.en.vtt`,
      `${tmpBase}.en-orig.vtt`,
      `${tmpBase}.en-US.vtt`,
    ];

    for (const f of possibleFiles) {
      if (fs.existsSync(f)) {
        const raw = fs.readFileSync(f, 'utf8');
        subtitleText = raw
          .replace(/WEBVTT[\s\S]*?\n\n/, '')
          .replace(/\d{2}:\d{2}[\d:.]+ --> [\d:.]+[^\n]*/g, '')
          .replace(/<[^>]+>/g, '')
          .replace(/&amp;/g, '&')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .split('\n')
          .map(l => l.trim())
          .filter(l => l.length > 0)
          .filter((l, i, arr) => arr.indexOf(l) === i) // remove duplicates
          .join(' ')
          .trim();
        fs.unlink(f, () => {});
        break;
      }
    }

    if (!subtitleText || subtitleText.length < 50) {
      return res.status(400).json({
        error: '❌ No subtitles found for this video. Please try a video that has captions/subtitles enabled. Most educational videos, lectures and tutorials have them.'
      });
    }

    console.log(`[NOTES] ✅ Got ${subtitleText.length} chars of subtitles`);

    // Step 2: Send to Groq API (free & super fast)
    try {
      const prompt = `You are an expert student note-taker. Based on the video transcript below, generate comprehensive study notes in THREE clearly labeled sections:

## 📝 BULLET POINT SUMMARY
Create 10-12 clear bullet points covering all the main ideas. Start each with "- ".

## 📚 DETAILED NOTES
Write detailed notes with proper headings (use ### for subheadings) covering every important topic from the video. Make it thorough enough to study from.

## ❓ Q&A FORMAT
Create 10 questions and answers from the video content. Format strictly as:
Q: [question here]
A: [answer here]

TRANSCRIPT:
${subtitleText.substring(0, 6000)}

Generate all three sections now:`;

      const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method:  'POST',
        headers: {
          'Content-Type':  'application/json',
          'Authorization': `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model:       'llama-3.3-70b-versatile',   // free model on Groq
          max_tokens:  4000,
          temperature: 0.7,
          messages: [
            {
              role:    'system',
              content: 'You are an expert note-taker who creates clear, comprehensive study notes from video transcripts.'
            },
            {
              role:    'user',
              content: prompt
            }
          ]
        })
      });

      const data = await response.json();

      if (!response.ok || data.error) {
        console.error('[GROQ ERROR]', JSON.stringify(data.error));
        return res.status(500).json({
          error: 'Groq API error: ' + (data.error?.message || JSON.stringify(data.error) || 'Unknown error')
        });
      }

      const notes = data.choices?.[0]?.message?.content;

      if (!notes) {
        return res.status(500).json({ error: 'Groq returned empty response. Please try again.' });
      }

      console.log(`[NOTES] ✅ Generated ${notes.length} chars of notes`);
      res.json({ notes });

    } catch (apiErr) {
      console.error('[API ERROR]', apiErr.message);
      res.status(500).json({ error: 'Failed to connect to Groq. Check your internet and try again.' });
    }
  });
});

// ── Start ─────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log('\n========================================');
  console.log(`  ✅  Server running on port ${PORT}`);
  console.log(`  🌐  Open: http://localhost:${PORT}`);
  console.log('========================================\n');
});
