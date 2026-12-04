require('dotenv').config();
const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {
  RekognitionClient, CreateCollectionCommand, DescribeCollectionCommand,
  IndexFacesCommand, SearchFacesByImageCommand, DeleteFacesCommand
} = require('@aws-sdk/client-rekognition');

const app = express();
app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const MOCK = process.env.MOCK_MODE === 'true';
const COLLECTION = process.env.COLLECTION_ID || 'attendance-students';
const THRESHOLD = Number(process.env.MATCH_THRESHOLD || 90);
const ADMIN_USER = process.env.ADMIN_USER || 'admin';
const ADMIN_PASS = process.env.ADMIN_PASS || 'admin123';
const rek = new RekognitionClient({ region: process.env.AWS_REGION || 'ap-south-1' });

// ---- tiny JSON database ----
const DB_FILE = path.join(__dirname, 'data', 'db.json');
const load = () => fs.existsSync(DB_FILE) ? JSON.parse(fs.readFileSync(DB_FILE)) : { students: [], attendance: [] };
const save = (db) => fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));

// ---- helpers ----
const toBytes = (dataUrl) => Buffer.from(String(dataUrl).replace(/^data:image\/\w+;base64,/, ''), 'base64');
const sessions = new Set();
const auth = (req, res, next) => {
  const t = (req.headers.authorization || '').replace('Bearer ', '') || req.query.token;
  if (!sessions.has(t)) return res.status(401).json({ error: 'Unauthorized' });
  next();
};
const today = () => new Date().toISOString().slice(0, 10);

async function ensureCollection() {
  if (MOCK) return console.log('MOCK_MODE on: AWS Rekognition is NOT used.');
  try { await rek.send(new DescribeCollectionCommand({ CollectionId: COLLECTION })); }
  catch { await rek.send(new CreateCollectionCommand({ CollectionId: COLLECTION })); console.log('Created collection', COLLECTION); }
}

// ---- admin ----
app.post('/api/admin/login', (req, res) => {
  const { username, password } = req.body;
  if (username !== ADMIN_USER || password !== ADMIN_PASS) return res.status(401).json({ error: 'Invalid credentials' });
  const token = crypto.randomBytes(24).toString('hex');
  sessions.add(token);
  res.json({ token });
});

// ---- students ----
app.post('/api/students', async (req, res) => {
  try {
    const { studentId, name, email, department, image } = req.body;
    if (!studentId || !name || !image) return res.status(400).json({ error: 'studentId, name and photo are required' });
    const db = load();
    if (db.students.find(s => s.studentId === studentId)) return res.status(409).json({ error: 'Student ID already registered' });
    let faceId = 'mock-' + studentId;
    if (!MOCK) {
      const r = await rek.send(new IndexFacesCommand({
        CollectionId: COLLECTION, Image: { Bytes: toBytes(image) },
        ExternalImageId: studentId.replace(/[^a-zA-Z0-9_.\-:]/g, '_'),
        MaxFaces: 1, QualityFilter: 'AUTO', DetectionAttributes: []
      }));
      if (!r.FaceRecords.length) return res.status(422).json({ error: 'No clear face detected. Face the camera in good light.' });
      faceId = r.FaceRecords[0].Face.FaceId;
    }
    db.students.push({ studentId, name, email: email || '', department: department || '', faceId, registeredAt: new Date().toISOString() });
    save(db);
    res.json({ message: 'Student registered successfully' });
  } catch (e) { console.error(e); res.status(500).json({ error: e.message }); }
});

app.get('/api/students', auth, (req, res) => res.json(load().students));

app.delete('/api/students/:id', auth, async (req, res) => {
  try {
    const db = load();
    const s = db.students.find(x => x.studentId === req.params.id);
    if (!s) return res.status(404).json({ error: 'Not found' });
    if (!MOCK) await rek.send(new DeleteFacesCommand({ CollectionId: COLLECTION, FaceIds: [s.faceId] }));
    db.students = db.students.filter(x => x.studentId !== s.studentId);
    save(db);
    res.json({ message: 'Deleted' });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ---- attendance via face recognition ----
app.post('/api/attendance/mark', async (req, res) => {
  try {
    const db = load();
    let student, confidence;
    if (MOCK) {
      student = db.students[db.students.length - 1];
      confidence = 99.9;
    } else {
      let r;
      try {
        r = await rek.send(new SearchFacesByImageCommand({
          CollectionId: COLLECTION, Image: { Bytes: toBytes(req.body.image) },
          FaceMatchThreshold: THRESHOLD, MaxFaces: 1
        }));
      } catch (e) {
        if (e.name === 'InvalidParameterException') return res.status(422).json({ error: 'No face detected' });
        throw e;
      }
      if (!r.FaceMatches.length) return res.status(404).json({ error: 'Face not recognised' });
      const m = r.FaceMatches[0];
      student = db.students.find(s => s.faceId === m.Face.FaceId);
      confidence = m.Similarity;
    }
    if (!student) return res.status(404).json({ error: 'Face not recognised' });
    const date = today();
    if (db.attendance.find(a => a.studentId === student.studentId && a.date === date))
      return res.json({ status: 'already', student, message: `${student.name} is already marked present today` });
    db.attendance.push({ studentId: student.studentId, name: student.name, department: student.department,
      date, time: new Date().toLocaleTimeString('en-GB'), confidence: Number(confidence.toFixed(2)) });
    save(db);
    res.json({ status: 'marked', student, confidence, message: `Attendance marked for ${student.name}` });
  } catch (e) { console.error(e); res.status(500).json({ error: e.message }); }
});

app.get('/api/attendance', auth, (req, res) => {
  const { date } = req.query;
  const rows = load().attendance.filter(a => !date || a.date === date);
  res.json(rows.reverse());
});

app.get('/api/attendance/export.csv', auth, (req, res) => {
  const rows = load().attendance.filter(a => !req.query.date || a.date === req.query.date);
  const csv = ['StudentID,Name,Department,Date,Time,Confidence']
    .concat(rows.map(a => [a.studentId, a.name, a.department, a.date, a.time, a.confidence].map(v => `"${v}"`).join(','))).join('\n');
  res.set({ 'Content-Type': 'text/csv', 'Content-Disposition': 'attachment; filename=attendance.csv' }).send(csv);
});

const PORT = process.env.PORT || 3000;
ensureCollection()
  .then(() => app.listen(PORT, () => console.log(`Attendance system running at http://localhost:${PORT}`)))
  .catch(e => { console.error('AWS Rekognition setup failed:', e.message, '\nCheck .env credentials/region, or set MOCK_MODE=true to test.'); process.exit(1); });
