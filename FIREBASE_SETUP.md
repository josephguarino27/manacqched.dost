# Firebase setup

This app uses Firebase Authentication, Cloud Firestore, Cloud Storage, and
Cloud Functions. Vercel hosts the frontend; Firebase remains the backend. The
Firebase CLI project alias in `.firebaserc` is set to
`online-admission-system-99f8f`.

Firebase Web configuration is used in the browser and is not an Admin
credential. Never put a Firebase service-account key in Vercel `VITE_*`
variables, frontend code, or the repository.

## Configure the Firebase project

In Firebase Console for `online-admission-system-99f8f`:

1. Register a **Web app** under Project Overview → Add app → Web. Copy its
   Firebase SDK configuration.
2. Enable **Authentication → Sign-in method → Email/Password**.
3. Create a **Cloud Firestore** database.
4. Set up **Storage** and create its default bucket.
5. Add your deployed Vercel domain under **Authentication → Settings →
   Authorized domains**.

The project is currently on the Spark plan shown in Firebase Console.
Deploying this project's Cloud Functions requires the Blaze (pay-as-you-go)
plan and a billing account. Review Firebase pricing and enable billing before
deploying functions.

## Connect the app and Vercel

In Vercel → Project → Settings → Environment Variables, add the six values
from the Firebase Web app configuration below. Apply them to Production, and
to Preview only if preview deployments should use this Firebase project:

```text
VITE_FIREBASE_API_KEY
VITE_FIREBASE_AUTH_DOMAIN
VITE_FIREBASE_PROJECT_ID
VITE_FIREBASE_STORAGE_BUCKET
VITE_FIREBASE_MESSAGING_SENDER_ID
VITE_FIREBASE_APP_ID
```

Set `VITE_FIREBASE_PROJECT_ID` to `online-admission-system-99f8f`. Redeploy
after adding or changing variables. Locally, put the same values in an
untracked `.env.local` file in the project root.

## Deploy Firebase rules and functions

The Firebase CLI account must have access to `online-admission-system-99f8f`.
If `firebase projects:list` does not show that ID, run `firebase login` using
the Google account that owns the project or ask its owner to grant your
account access. Verify the project before deploying:

```powershell
firebase projects:list
firebase use
```

Both should identify `online-admission-system-99f8f`. Then, from the project
root, deploy to the explicit project ID:

```powershell
firebase deploy --project online-admission-system-99f8f --only firestore:rules,storage,functions
```

Set up Firestore and Storage in the Firebase Console before deploying their
rules. Cloud Functions deployment requires the Blaze plan.

For the first administrator, create the account in Firebase Authentication,
then use the included role bootstrap script with Google Cloud Application
Default Credentials:

```powershell
$env:GCLOUD_PROJECT = "online-admission-system-99f8f"
gcloud auth application-default login
node functions\scripts\set-user-role.cjs admin@example.edu administrator
```

Applicants can then create accounts in the app. Staff and administrator
accounts must first exist in Firebase Authentication; an administrator can
assign their role in **Account management**. Role claims are issued by trusted
Cloud Functions, and the rules also check the active role profile.

## Admission cycle

An administrator configures the shared academic year, deadline, and active
requirement rules in **Requirements setup**. Until a deadline is configured,
the applicant dashboard explicitly says that it has not been published.

## Document storage

Documents are uploaded to private paths under
`applications/{applicantUid}/{requirementId}/current`. Storage rules enforce
ownership, supported file types, and the 5 MB limit. Browsing uploaded files
uses authenticated Storage reads. If browser previews are blocked by bucket
CORS, configure the bucket to allow the production app origin and the local
development origin before testing document previews.

## Validation and release checks

The Firebase project is not connected until the web config is supplied and the
rules/functions are deployed. Test with Firebase Emulator Suite or a dedicated
non-production project before using real applicant information. Configure
Firebase App Check, backups, retention/deletion policy, monitoring, and malware
scanning before production use.
