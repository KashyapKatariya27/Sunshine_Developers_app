# Sunshine Developers — PRD

A mobile-first worker attendance and wage management app for construction business owner.

## Brand
Orange #E8892B, Cream #FFF3E3, Dark brown #3B2A1A, Grey #7A7068. Light theme only. 16px rounded white cards + soft shadows.

## Features
- **Splash** (3s): 3D-style Y-axis logo spin, orange glow, floating sparkles, "Sunshine Developers" fade-in.
- **Owner Login** (username + password, JWT, AsyncStorage).
- **Home**: 3 large nav cards (Attendance, Worker Details, Create PDF) + today's summary + JSON/Excel export.
- **Worker CRUD**: name, 10-digit mobile, photo (camera/gallery → Emergent Object Storage), daily/half/overtime rates, notes. Delete asks confirmation.
- **Attendance**: date picker, search, 4 status buttons per worker (P green / A red / H yellow / O blue). Past dates editable. Daily counts.
- **Create PDF**: worker + from/to dates → ReportLab-style HTML via `expo-print`. Preview, Share, Print. Auto-incrementing ref (SD-YYYYMMDD-001). History list.
- **PDF layout** (A4): logo top-left, title top-right, thick orange line, Ref/Prepared On row, rounded WORKER DETAILS box, 5 cream ATTENDANCE SUMMARY boxes, WAGE CALCULATION table (orange header + alternating cream/white rows), dark brown TOTAL WAGES PAYABLE bar, Calculation + Amount in words (Indian numbering), two signature lines, orange footer with Ref + Generated IST timestamp.
- **Export**: JSON (frontend file + share) and Excel (backend pandas/openpyxl, 3 sheets).

## Stack
FastAPI + MongoDB (motor) + bcrypt JWT auth, Expo Router 58, @tanstack/react-query, expo-print/sharing/image-picker, react-native-reanimated, Emergent Managed Object Storage for photos.

## Seeded data
- 1 owner: `admin` / `sunshine123`
- 2 demo workers: Ramesh Kumar, Suresh Patel.
