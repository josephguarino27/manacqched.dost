# Colegio de San Juan de Letran Calamba — Online Admission System

**Version 2 Prototype** — an end-to-end digital admission and applicant monitoring system for Colegio de San Juan de Letran Calamba.

The application provides separate experiences for applicants, admissions staff, and administrators. It supports account registration, admission requirement tracking, secure document uploads, application review, CSV exports, official form previews, audit logging, and role-based access.

---

## 📌 Project Overview

This repository contains the frontend prototype and Firebase integration for the Letran Calamba Online Admission System.

The system is designed to:

- Let applicants register and submit admission requirements.
- Display requirement status, progress, and staff remarks.
- Support secure PDF/JPG/PNG document uploads.
- Let admissions staff review, verify, or request resubmission.
- Allow administrators to manage accounts and admission settings.
- Preserve application activity in an audit trail.
- Export applicant and deficiency records as CSV files.
- Operate against Firebase Auth, Firestore, Storage, and Cloud Functions.

---

## ✨ Core Features

### Applicant Portal
- Email/password authentication and applicant registration
- Admission application overview
- Requirements checklist and progress tracking
- Document uploads
- Notifications and staff remarks
- Generated application form preview
- Data privacy consent

### Admissions Staff
- Applicant search and filtering
- Application status monitoring
- Document review and verification
- Resubmission requests
- Deficiency and applicant CSV exports
- Admission-year and requirement management

### Administrator
- Role and account status management
- Admission settings management
- Audit log review
- Protected administrative actions

---

## 💻 Tech Stack

- **Frontend:** React 19, TypeScript
- **Build Tool:** Vite 8
- **Styling:** Tailwind CSS 4
- **Backend:** Firebase Authentication
- **Database:** Cloud Firestore
- **File Storage:** Firebase Storage
- **Server-side Logic:** Firebase Cloud Functions (Node.js 22)
- **Security:** Firebase Authentication custom claims, Firestore rules, Storage rules, and server-side role checks
- **Hosting:** GitHub Pages or Firebase Hosting

---

## 📁 Project Structure

```text
.
├── .github/workflows/
│   └── deploy-pages.yml       # GitHub Pages build and deployment
├── public/
│   ├── favicon.svg
│   └── logoLetran.webp
├── src/
│   ├── App.tsx                # Application views and UI
│   ├── firebase.ts            # Firebase client initialization
│   ├── firebaseAdmissions.ts  # Firestore, Storage, Auth, and Functions services
│   ├── index.css              # Global and application styles
│   └── main.tsx               # React entry point
├── functions/
│   ├── index.cjs              # Cloud Functions
│   └── scripts/               # Account role utilities
├── firestore.rules            # Firestore authorization rules
├── storage.rules              # Storage authorization rules
├── firebase.json              # Firebase services and Hosting configuration
├── firebase.env.example       # Alternate Firebase environment template
├── .env.example               # Environment variable template
├── vite.config.ts
└── package.json
```

---

## ⚙️ Prerequisites

- Node.js 22 or later
- npm 10 or later
- A Firebase project
- Firebase Authentication enabled
- Cloud Firestore enabled
- Firebase Storage enabled
- Blaze billing plan if Cloud Functions are required

---

## 🔧 Local Setup

### 1. Install dependencies

```bash
npm install
```

For the Cloud Functions dependencies:

```bash
npm install --prefix functions
```

### 2. Configure Firebase

Copy the environment template:

**Windows PowerShell**

```powershell
Copy-Item .env.example .env
```

**Linux/macOS**

```bash
cp .env.example .env
```

Replace the placeholder values with the Web App configuration from:

**Firebase Console → Project Settings → General → Your apps → Web app**

```env
VITE_FIREBASE_API_KEY=...
VITE_FIREBASE_AUTH_DOMAIN=...
VITE_FIREBASE_PROJECT_ID=...
VITE_FIREBASE_STORAGE_BUCKET=...
VITE_FIREBASE_MESSAGING_SENDER_ID=...
VITE_FIREBASE_APP_ID=...
```

Firebase web configuration is intended to be public. Do not add private service-account credentials to this file or to frontend source code.

### 3. Start the application

```bash
npm run dev
```

Open the local URL reported by Vite. The default Figma Make development server uses port `8443`; the standard Vite command may show a different available port.

---

## 🏗️ Production Build

```bash
npm run build
```

The production files are written to `dist/`.

Preview the build locally:

```bash
npm run preview
```

Validate the Firebase Functions source:

```bash
npm run functions:lint
```

---

## 🚀 Deploy to GitHub Pages

### One-time repository setup

1. Push this project to a GitHub repository.
2. Open **Repository Settings → Pages**.
3. Under **Build and deployment**, select **GitHub Actions**.
4. Open **Repository Settings → Secrets and variables → Actions**.
5. Add the six `VITE_FIREBASE_*` values as repository secrets.
6. Merge or push the project to the `main` branch.

The workflow in `.github/workflows/deploy-pages.yml` will:

- Install Node.js 22 and dependencies.
- Read Firebase values from GitHub Actions secrets.
- Build the Vite application.
- Publish `dist/` to GitHub Pages.

The Vite configuration automatically uses `/<repository-name>/` as the base path on GitHub Pages. If Firebase Configuration secrets are not set, the interface builds but authentication and database features remain unavailable.

To trigger deployment manually, use **Actions → Build and deploy to GitHub Pages → Run workflow**.

---

## 🔥 Deploy with Firebase Hosting

```bash
npm install -g firebase-tools
firebase login
firebase use --add
npm run build
firebase deploy --only hosting
```

To deploy the complete backend:

```bash
firebase deploy --only firestore:rules,storage:rules,functions,hosting
```

Set `VITE_BASE_PATH=/` when building for Firebase Hosting or a custom domain:

**Windows PowerShell**

```powershell
$env:VITE_BASE_PATH="/"
npm run build
```

**Linux/macOS**

```bash
VITE_BASE_PATH=/ npm run build
```

---

## 🔐 Firebase Security and Roles

The application expects these Firebase Authentication custom claims and Firestore user records:

| Role | Intended access |
|---|---|
| `applicant` | View and update only the applicant's own application |
| `staff` | Review applications and admitted applicant records |
| `administrator` | Manage settings, accounts, roles, and audit records |

User profiles are stored in `users/{uid}` and must include:

- `role`: `applicant`, `staff`, or `administrator`
- `status`: `Active` or `Suspended`

Assign a role using the included administrator script after Firebase Admin credentials are configured:

```bash
GCLOUD_PROJECT=your-project-id node functions/scripts/set-user-role.cjs user@example.com staff
```

Supported values are `applicant`, `staff`, and `administrator`.

Firestore and Storage authorization is defined in `firestore.rules` and `storage.rules`. Cloud Functions perform additional server-side checks for applicant updates, account provisioning, role changes, and audit logging.

---

## 🧪 Data and Document Constraints

- Applicant document uploads accept PDF, JPG, or PNG.
- Maximum upload size: 5 MB per file.
- Applicant data is isolated by Firebase UID.
- Protected fields cannot be changed directly by an applicant.
- Administrative and staff actions should be reviewed through Firebase audit logging.

---

## 🛡️ Environment and Secrets

Never commit:

- `.env` or real environment files
- Firebase service-account JSON files
- Private API keys
- Admin credentials
- Firebase debug logs

Use `.env.example` for local setup and GitHub Actions secrets for Pages deployment.

The public Firebase Web configuration in `VITE_*` variables is not a secret. Private service privileges must remain in Firebase Admin SDK credentials or server-side environment configuration.

---

## 📜 License

Add an appropriate institutional or open-source license before making this repository public.
