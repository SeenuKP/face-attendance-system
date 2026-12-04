# Cloud-Based Attendance System (AWS Rekognition)

Node.js/Express backend + HTML/JS frontend. Attendance is marked from the live browser camera.

## Features
- **Student registration** – capture a face photo from the camera; face is indexed in an AWS Rekognition collection.
- **Face recognition attendance** – camera snapshot → `SearchFacesByImage` → attendance saved (one entry per student per day).
- **Admin panel** – login, view attendance by date, export CSV, view/delete students (also removes the face from Rekognition).

## Setup
1. Install Node.js 18+.
2. `npm install`
3. `cp .env.example .env` and set your AWS keys/region and admin password.
4. IAM user needs: `rekognition:CreateCollection, DescribeCollection, IndexFaces, SearchFacesByImage, DeleteFaces`.
5. `npm start` → open http://localhost:3000

Pages: `/` (mark attendance), `/register.html`, `/admin.html` (default login admin / admin123 — change it).

